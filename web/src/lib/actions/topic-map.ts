'use server';

import { readAllRpcRowsParallel } from '@/lib/supabase/rpc-pages';
import { dbClient } from '@/lib/supabase/scoped';
import { readCitationList } from '@/lib/citations/aggregate-reads';
import { classifyDomain, normalizeDomain } from '@/lib/citations/classify';
import { utcDay } from '@/lib/citations/rollup-window';
import { competitorDomainRows } from '@/lib/competitor-merge';
import { getTopicsOverview } from '@/lib/actions/topic';
import { getPromptVisibilitySummaries } from '@/lib/actions/tracking';
import type { TopicsWindow } from '@/lib/topic-trend';
import {
  MAP_SITES_READ,
  topicMapFromParts,
  type TopicMapData,
  type TopicMapLink,
  type TopicMapSiteKind,
} from '@/lib/topics/map';

const EMPTY: TopicMapData = {
  topics: [],
  totalTopics: 0,
  prompts: [],
  links: [],
  siteKinds: {},
  siteTotals: {},
};

/**
 * The Topics tab's Map (#3476) for a brand over the tab's period: its topics'
 * figures (the leaderboard's own read), its active prompts with their brand
 * mentions, and each topic's most cited sites from the daily citation
 * rollups (topic_map_domains, 00657), with every site's citations over the
 * same days as Citations counts them. Reads only, with the person's own
 * client, so the row rules keep it to their organization; a brand they can't
 * see reads as empty. No model calls and nothing fetched from outside.
 */
export async function getTopicMap(brandId: string, window: TopicsWindow): Promise<TopicMapData> {
  const supabase = await dbClient();

  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('id')
    .eq('id', brandId)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand) return EMPTY;

  const days = {
    p_brand_id: brandId,
    p_day_from: utcDay(new Date(window.from)),
    p_day_to: utcDay(window.to ? new Date(window.to) : new Date()),
  };
  const [overview, summaries, promptRows, domainRes, totalRows, brandDomainRes, competitorRes] =
    await Promise.all([
      getTopicsOverview(brandId, window),
      getPromptVisibilitySummaries(brandId, { from: window.from, to: window.to }),
      readBrandPrompts(supabase, brandId),
      supabase.rpc('topic_map_domains', {
        ...days,
        p_per_topic: MAP_SITES_READ,
      }),
      readCitationList<{ domain: string; total_citations: number | string }>({
        jsonFunction: 'citations_domains_daily_json',
        json: () => supabase.rpc('citations_domains_daily_json', days),
        page: (from, to) =>
          supabase
            .rpc('citations_domains_daily', days)
            .order('total_citations', { ascending: false })
            .order('domain', { ascending: true })
            .range(from, to),
      }),
      supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
      competitorDomainRows(supabase, brandId),
    ]);
  if (domainRes.error) throw new Error(domainRes.error.message);
  if (brandDomainRes.error) throw new Error(brandDomainRes.error.message);

  const domainsOf = (rows: unknown) =>
    ((rows ?? []) as { domain: string | null }[])
      .map((r) => normalizeDomain(r.domain ?? ''))
      .filter(Boolean);
  const ctx = {
    brandDomains: domainsOf(brandDomainRes.data),
    competitorDomains: domainsOf(competitorRes.data),
  };
  const kindOf = (domain: string): TopicMapSiteKind => {
    const category = classifyDomain(domain, ctx);
    return category === 'you' || category === 'competitor' ? category : 'other';
  };

  const promptMentions: Record<string, number> = {};
  for (const [id, s] of Object.entries(summaries)) promptMentions[id] = s.totalMentions;

  const links: TopicMapLink[] = (
    (domainRes.data ?? []) as { topic_id: string; domain: string; citations: number | string }[]
  ).map((r) => ({ topicId: r.topic_id, domain: r.domain, citations: Number(r.citations) }));

  return topicMapFromParts({
    topics: overview.topics.map((t) => ({
      id: t.id,
      name: t.name,
      mentions: t.totalMentions,
      citations: t.totalCitations,
      visibility: t.visibilityRate,
      promptCount: t.promptCount,
    })),
    prompts: promptRows,
    promptMentions,
    links,
    totals: totalRows.map((r) => ({ domain: r.domain, citations: Number(r.total_citations) })),
    kindOf,
    ownDomains: ctx.brandDomains,
  });
}

/** The brand's active prompts that have a topic, page by page past PostgREST's 1000 rows. */
async function readBrandPrompts(
  supabase: Awaited<ReturnType<typeof dbClient>>,
  brandId: string,
): Promise<{ id: string; text: string; topicId: string | null }[]> {
  const { data: sets, error: setsError } = await supabase
    .from('prompt_sets')
    .select('id')
    .eq('brand_id', brandId);
  if (setsError) throw new Error(setsError.message);
  const setIds = ((sets ?? []) as { id: string }[]).map((s) => s.id);
  if (setIds.length === 0) return [];

  const rows = await readAllRpcRowsParallel<{ id: string; text: string; topic_id: string | null }>(
    (from, to) =>
      supabase
        .from('prompts')
        .select('id, text, topic_id')
        .in('prompt_set_id', setIds)
        .eq('is_active', true)
        .not('topic_id', 'is', null)
        .order('id', { ascending: true })
        .range(from, to),
  );
  return rows.map((p) => ({ id: p.id, text: p.text, topicId: p.topic_id }));
}
