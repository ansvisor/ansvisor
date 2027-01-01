'use server';

import { after } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { API_BASE_URL } from '@/config/api';
import { addressHeaders } from '@/lib/activity-log/client-address';
import { viaHeaders } from '@/lib/activity-log/via';
import { agentWriteRequest, describeRule } from '@/lib/content/agent-write';
import { brandSiteType } from '@/lib/content/draft-page-type';
import { MAX_QUEUED_DRAFTS } from '@/lib/content/draft-queue';
import { insertDraft } from '@/lib/content/draft-writes';
import { startingRules } from '@/lib/content/rules';
import { withContentDom } from '@/lib/content/server-dom';
import { writeThisNewPage } from '@/lib/content/write-this';
import { assertWritable } from '@/lib/subscription-guard';
import { createClient } from '@/lib/supabase/server';
import type { ContentOpportunity } from '@/types';

const queueInput = z.object({
  brandId: z.guid(),
  opportunityIds: z.array(z.guid()).min(1).max(MAX_QUEUED_DRAFTS),
});

const BRAND_COLUMNS = 'language, site_type, industry, shopping_mode_enabled';

/** Drafts made at the same time: each reads its sources. */
const MAKERS = 5;

type Queued = { id: string; opportunityId: string };

/**
 * Content › Plan's bulk Create: the picked rows' opportunities put in the
 * queue, in order, which the API writes one after another (00763). Answers
 * how many were taken as soon as they are, those not in it yet and with no
 * draft: pressing twice makes nothing twice. Their drafts, with what the
 * Content Agent is given (Write this's), are made after the answer, so the
 * page may be closed.
 */
export async function queuePlanDrafts(
  brandId: string,
  opportunityIds: string[],
): Promise<{ queued: number } | { error: 'failed' | 'forbidden' }> {
  await assertWritable({ brandId });
  const parsed = queueInput.safeParse({ brandId, opportunityIds });
  if (!parsed.success) return { error: 'failed' };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!user || !session) return { error: 'failed' };

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${session.access_token}`,
    ...viaHeaders(),
    ...(await addressHeaders()),
  };
  const post = (path: string, body: object) =>
    fetch(`${API_BASE_URL}/api/content-drafts/queue${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ brandId, ...body }),
    });

  let items: Queued[];
  try {
    const res = await post('', { opportunityIds: parsed.data.opportunityIds });
    if (res.status === 403) return { error: 'forbidden' };
    if (!res.ok) throw new Error(`The draft queue answered ${res.status}`);
    ({ items } = (await res.json()) as { items: Queued[] });
  } catch (err) {
    console.error('Failed to queue the Plan’s drafts:', err);
    return { error: 'failed' };
  }
  if (items.length === 0) return { queued: 0 };

  // In the person's language, as the editor sends the rules.
  const t = await getTranslations('contentEditor.editor.rules');

  /** One item's draft and request, handed to the queue; its own draft goes when it was cancelled. */
  const make = async (item: Queued, brand: BrandRow, rows: Map<string, OpportunityRow>) => {
    let draftId: string | null = null;
    const drop = async () => {
      if (!draftId) return;
      const { error } = await supabase.from('content_drafts').delete().eq('id', draftId);
      if (error) console.error('Failed to delete a draft that left the queue:', error.message);
    };
    try {
      const row = rows.get(item.opportunityId);
      if (!row) throw new Error('The opportunity is gone');
      const start = writeThisNewPage(
        {
          title: row.title,
          brief: row.brief as ContentOpportunity['brief'],
          sourceData: row.source_data as ContentOpportunity['sourceData'],
        },
        brandSiteType(brand),
      );
      draftId = await insertDraft(supabase, brandId, user.id, {
        method: 'create',
        title: start.title,
        pageType: start.pageType,
        typePicked: false,
        source: { kind: 'opportunity', id: item.opportunityId },
      });
      const request = await agentWriteRequest(
        {
          id: draftId,
          brandId,
          title: start.title,
          pageType: start.pageType,
          method: 'create',
          sourceUrl: null,
          bodyHtml: '',
          rules: startingRules('create', undefined),
          language: brand.language ?? undefined,
        },
        (rule, status) => describeRule(t as unknown as (key: string) => string, rule, status),
      );
      const res = await post('/ready', {
        items: [{ id: item.id, draftId, input: { ...request, buildBrief: true } }],
      });
      if (!res.ok) throw new Error(`The draft queue answered ${res.status}`);
      const { taken } = (await res.json()) as { taken: string[] };
      if (!taken.includes(item.id)) await drop();
    } catch (err) {
      console.error('Failed to make a queued draft:', err);
      const res = await post('/ready', { items: [{ id: item.id, failed: true }] }).catch(
        () => null,
      );
      const taken = res?.ok ? ((await res.json()) as { taken: string[] }).taken : [];
      // Only while the queue doesn't hold it: an answer that was lost may have handed it over.
      if (taken.includes(item.id)) await drop();
    }
  };

  after(async () => {
    try {
      await withContentDom();
      const [brand, opportunities] = await Promise.all([
        supabase.from('brands').select(BRAND_COLUMNS).eq('id', brandId).single(),
        supabase
          .from('content_opportunities')
          .select('id, title, brief, source_data')
          .eq('brand_id', brandId)
          .in(
            'id',
            items.map((item) => item.opportunityId),
          ),
      ]);
      if (brand.error) throw new Error(brand.error.message);
      if (opportunities.error) throw new Error(opportunities.error.message);
      const rows = new Map((opportunities.data as OpportunityRow[]).map((row) => [row.id, row]));
      // In order: the first ones are ready first.
      const left = [...items];
      await Promise.all(
        Array.from({ length: MAKERS }, async () => {
          for (let item = left.shift(); item; item = left.shift()) {
            await make(item, brand.data as BrandRow, rows);
          }
        }),
      );
    } catch (err) {
      console.error('Failed to make the queued drafts:', err);
      await post('/ready', { items: items.map(({ id }) => ({ id, failed: true })) }).catch(
        () => null,
      );
    }
  });
  return { queued: items.length };
}

type BrandRow = NonNullable<Parameters<typeof brandSiteType>[0]> & { language: string | null };
type OpportunityRow = { id: string; title: string; brief: unknown; source_data: unknown };
