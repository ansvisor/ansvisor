'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { getGettingStartedFacts } from '@/lib/actions/getting-started';
import { getPromptCapacity } from '@/lib/actions/prompt';
import {
  FIRST_WEEK_STEPS,
  PERSONAL_STEPS,
  canMarkStep,
  firstWeekRecordKey,
  type FirstWeekFacts,
} from '@/lib/onboarding/first-week';
import { firstPromptsGoal } from '@/lib/onboarding/first-prompts';
import { assertWritable } from '@/lib/subscription-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** A set of questions whose answers a person asked for, or that went further. */
const WRITTEN_FAQS = ['approved', 'ready', 'sending', 'sent', 'published', 'replaced'];

/** A count that couldn't be read is none, and never fails the list. */
async function count(
  read: PromiseLike<{ count: number | null; error: { message: string } | null }>,
  what: string,
): Promise<number> {
  const reply = await read;
  if (reply.error) console.error(`[first-week] could not read ${what}:`, reply.error.message);
  return reply.error ? 0 : (reply.count ?? 0);
}

/**
 * What of its first week the brand has done (lib/onboarding/first-week); null
 * for a brand the person can't see. The person's own client reads the brand
 * first (RLS): the service role only counts that brand's FAQs and that
 * workspace's people, which no session can read.
 */
export async function getFirstWeek(brandId: string): Promise<FirstWeekFacts | null> {
  // Untyped: some of these tables aren't in the generated types.
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const [facts, brand] = await Promise.all([
    getGettingStartedFacts(brandId).catch((error) => {
      console.error('[first-week] could not read the facts:', error);
      return null;
    }),
    supabase.from('brands').select('organization_id').eq('id', brandId).maybeSingle(),
  ]);
  if (!facts || !brand.data) return null;
  const org = brand.data.organization_id as string;
  const head = { count: 'exact', head: true } as const;
  const drafts = (method: 'optimize' | 'create') =>
    supabase.from('content_drafts').select('id', head).eq('brand_id', brandId).eq('method', method);
  const [tracked, room, keywords, explored, optimized, created, faqs, members, invited] =
    await Promise.all([
      count(
        supabase
          .from('prompts')
          .select('id, prompt_sets!inner(brand_id)', head)
          .eq('prompt_sets.brand_id', brandId)
          .eq('is_active', true),
        'the prompts',
      ),
      // What the plan leaves this brand; unread, as with no limit.
      getPromptCapacity(brandId)
        .then(({ maxPrompts, used }) => (maxPrompts < 0 ? null : Math.max(0, maxPrompts - used)))
        .catch(() => null),
      count(
        supabase
          .from('prompt_suggestions')
          .select('id', head)
          .eq('brand_id', brandId)
          .eq('source', 'keyword_import'),
        'the keyword prompts',
      ),
      count(
        supabase
          .from('prompt_suggestions')
          .select('id', head)
          .eq('brand_id', brandId)
          .eq('status', 'added')
          .in('source', ['fanout', 'chatgpt']),
        "ChatGPT's questions",
      ),
      count(drafts('optimize'), 'the improved pages'),
      count(drafts('create'), 'the new pages'),
      count(
        supabaseAdmin
          .from('faq_sets' as never)
          .select('id', head)
          .eq('brand_id', brandId)
          .in('status', WRITTEN_FAQS),
        'the FAQs',
      ),
      count(
        supabaseAdmin.from('profiles').select('id', head).eq('organization_id', org),
        'the team',
      ),
      count(
        supabaseAdmin
          .from('invitations')
          .select('id', head)
          .eq('organization_id', org)
          .eq('status', 'pending'),
        'the invitations',
      ),
    ]);
  return {
    tracked,
    goal: firstPromptsGoal(room),
    keywords: keywords > 0,
    explored: explored > 0,
    optimized: optimized > 0,
    created: created > 0,
    faq: faqs > 0,
    audited: facts.audits > 0,
    gsc: facts.gsc,
    ga: facts.ga,
    visits: facts.firstVisit,
    catalog: !facts.sellsOnline || facts.catalogSynced,
    team: members > 1 || invited > 0,
    marked: FIRST_WEEK_STEPS.filter((step) => facts.records[firstWeekRecordKey(step)]),
  };
}

/**
 * A step gone through (its data shows nothing) or skipped, for the whole
 * team: kept with the brand's Getting started records, whose policies decide
 * who may. Answers as a value and never throws for a failed write.
 */
export async function markFirstWeekStep(
  brandId: string,
  step: string,
  state: 'done' | 'skipped',
): Promise<{ ok: boolean }> {
  await assertWritable({ brandId });
  // A person's own steps tick nobody else's.
  if (!canMarkStep(step) || PERSONAL_STEPS.has(step)) return { ok: false };
  if (state !== 'done' && state !== 'skipped') return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.from('getting_started_steps').upsert(
    {
      brand_id: brandId,
      step: firstWeekRecordKey(step),
      state,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'brand_id,step' },
  );
  if (error) console.error('[first-week] could not keep a step:', error.message);
  return { ok: !error };
}
