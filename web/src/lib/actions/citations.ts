'use server';

import { createClient } from '@/lib/supabase/server';
import { timed } from '@/lib/perf/read-timing';
import { dbClient } from '@/lib/supabase/scoped';
import { expandDateToEndOfDay } from '@/lib/dates';
import {
  classifyDomain,
  extractHostname,
  normalizeDomain,
  type SourceCategory,
  SOURCE_CATEGORIES,
} from '@/lib/citations/classify';
import { readCitationList } from '@/lib/citations/aggregate-reads';
import { classifyArticleType } from '@/lib/citations/article-type';
import { readSiteRoles } from '@/lib/citations/site-roles';
import { isStoreSite } from '@/lib/citations/stores';
import { scopeDomainArgs, type CitationsSourceScope } from '@/lib/citations/scope';
import { citationUrlMatchKey, citedTitle, normalizeCitationUrl } from '@/lib/citations/normalize';
import { mergePageAddresses } from '@/lib/citations/page-addresses';
import { rollupDayWindow, runDayWindow, type DayWindow } from '@/lib/citations/rollup-window';
import { competitorDomainRows, mergedCompetitorDomains } from '@/lib/competitor-merge';
import { readAllRpcRows } from '@/lib/supabase/rpc-pages';
import { summarizeCitationPositions, type CitationPositionSummary } from '@/lib/citation-position';
import { readCitationPositions } from '@/lib/citation-position-read';
import { previousWindow } from '@/lib/prompt-position-summary';
import { readOwnCitedPages, type OwnCitedPages } from '@/lib/citations/own-pages';
import {
  groupYoutubeUrls,
  youtubeVideoId,
  youtubeWatchUrl,
  YOUTUBE_DOMAINS,
  type YoutubePage,
  type YoutubeVideo,
} from '@/lib/citations/youtube';
import {
  groupSocialUrls,
  SOCIAL_CHANNEL_IDS,
  type SocialChannelId,
  type SocialPage,
  type SocialPost,
} from '@/lib/citations/social-channels';
import {
  compareDecay,
  dailySeries,
  DECAY_MIN_PEAK_CITATIONS,
  DECAY_WINDOW_DAYS,
  decayDayWindow,
  fillDays,
  hasEnoughTrackingDays,
  pageDecay,
  type DecayDay,
  type DecayResult,
  type DecayWindow,
} from '@/lib/citations/decay';
import { pageRise, type RiseResult } from '@/lib/citations/rise';
import {
  compareGoogleVsAi,
  googleVsAiTotals,
  mergeGoogleVsAi,
  type GoogleVsAiCitedRow,
  type GoogleVsAiGoogleRow,
  type GoogleVsAiPage,
  type GoogleVsAiTotals,
} from '@/lib/citations/google-vs-ai';

// ─── Types ────────────────────────────────────────────────────────────────────

export type CitationsDatePreset = '24h' | '7d' | '30d' | '90d' | 'all' | 'custom';

// Do NOT re-export types from this file with `export type { ... }`. This is a
// 'use server' module, and Turbopack's production transform lists every export
// clause in ensureServerEntryExports as a runtime value — a re-exported type
// becomes a bare undefined identifier there, and the whole module (every
// citation server action with it) dies at evaluation with a ReferenceError.
// Import CitationsSourceScope from '@/lib/citations/scope' instead.
// Declarations (`export type X = ...`, `export interface`) are erased fine.

export interface CitationsFilters {
  datePreset: CitationsDatePreset;
  dateFrom?: string;
  dateTo?: string;
  platforms?: string[];
  topicIds?: string[];
  promptIds?: string[];
  regions?: string[];
  /**
   * Which sources the URL list covers (#745).
   *
   * Only the URL list needs it. The domain list is returned uncapped, so
   * filtering that after the fact is exact and stays on the client; the URL
   * list is capped at the top 2,000, and a scope applied to what arrived
   * reports a slice of the global top N as though it were the whole scope.
   */
  sourceScope?: CitationsSourceScope;
}

export interface CitationArticleTypeCount {
  type: string;
  count: number;
}

export interface CitationDomainRow {
  domain: string;
  category: SourceCategory;
  models: string[];
  totalCitations: number;
  avgCitationsPerResult: number;
  resultsCiting: number;
  usagePct: number;
  articleTypes: CitationArticleTypeCount[];
}

export interface CitationUrlRow {
  url: string;
  domain: string;
  category: SourceCategory;
  title: string;
  models: string[];
  totalCitations: number;
  resultsCiting: number;
  usagePct: number;
  articleType: string | null;
}

export interface CitationsSourceBreakdown {
  category: SourceCategory;
  /** The type's sites (domains). */
  count: number;
  /** The citations of those sites. */
  citations: number;
  /**
   * The type's share of the period's citations, as Source classes reads it,
   * so "You" here is "Yours" there (owner, 12 Dec 2026). It was a share of
   * the sites: one site of a thousand read as 0.1% beside Yours' 3%.
   */
  pct: number;
}

export interface CitationsOverview {
  rows: CitationDomainRow[];
  urlRows: CitationUrlRow[];
  totals: {
    domains: number;
    urls: number;
    citations: number;
    results: number;
    avgCitationsPerResult: number;
  };
  sourceTypeBreakdown: CitationsSourceBreakdown[];
  /** Distinct regions observed on results in the scanned (filtered) window (#598). */
  availableRegions: string[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function resolveDateRange(filters: CitationsFilters): { from?: string; to?: string } {
  if (filters.datePreset === 'custom') {
    return { from: filters.dateFrom, to: filters.dateTo };
  }
  if (filters.datePreset === 'all') {
    return {};
  }
  const to = new Date();
  const from = new Date();
  switch (filters.datePreset) {
    case '24h':
      from.setHours(from.getHours() - 24);
      break;
    case '7d':
      from.setDate(from.getDate() - 7);
      break;
    case '30d':
      from.setDate(from.getDate() - 30);
      break;
    case '90d':
      from.setDate(from.getDate() - 90);
      break;
  }
  return { from: from.toISOString(), to: to.toISOString() };
}

// ─── Daily rollups (00118) ────────────────────────────────────────────────────

/**
 * The UTC day window the daily rollups answer these filters with, or null when
 * the raw functions must (see rollupDayWindow). The 24h view is the latest
 * completed run's day(s); before a brand's first run it stays on the raw path.
 */
async function rollupWindow(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  filters: CitationsFilters,
): Promise<DayWindow | null> {
  const window = rollupDayWindow(filters);
  if (window !== 'latest-run') return window;

  const { data } = await supabase
    .from('tracking_runs')
    .select('started_at, completed_at')
    .eq('brand_id', brandId)
    .not('completed_at', 'is', null)
    .order('completed_at', { ascending: false })
    .limit(1);
  const run = data?.[0] as { started_at: string; completed_at: string } | undefined;
  return run ? runDayWindow(run) : null;
}

/** Arguments shared by the three daily functions. */
function dailyArgs(brandId: string, filters: CitationsFilters, window: DayWindow) {
  return {
    p_brand_id: brandId,
    p_day_from: window.dayFrom,
    p_day_to: window.dayTo,
    p_models: modelFilterList(filters.platforms) ?? undefined,
    p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
    p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
  };
}

// ─── Source classes over time ─────────────────────────────────────────────────

/** Days the Source classes trend covers (owner's mockup, 21 Dec 2026). */
const CLASS_TREND_DAYS = 30;

export interface CitationClassDay {
  /** 'YYYY-MM-DD', UTC. */
  day: string;
  yours: number;
  earned: number;
  social: number;
  competitor: number;
  gap: number;
}

/**
 * Citations › Source classes over time (00651): each day's citations by
 * class over the 30 days ending with the selected range, under its platform,
 * country and topic filters. The page sends the domains of Yours,
 * Competitor, Gap and Social as it classified them for the card; every
 * other domain is Earned, with the window's last day. Days without citations
 * are left out. Null before 00651 is applied (PGRST202).
 */
export async function getCitationClassTrend(
  brandId: string,
  filters: CitationsFilters,
  classes: { yours: string[]; competitor: string[]; gap: string[]; social: string[] },
): Promise<{ dayTo: string; days: CitationClassDay[] } | null> {
  const supabase = await dbClient();
  const window = await rollupWindow(supabase, brandId, filters);
  const dayTo = window?.dayTo ?? new Date().toISOString().slice(0, 10);
  const from = new Date(`${dayTo}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - (CLASS_TREND_DAYS - 1));
  const dayFrom = from.toISOString().slice(0, 10);
  const { data, error } = await supabase.rpc('citation_classes_by_day_daily', {
    ...dailyArgs(brandId, filters, { dayFrom, dayTo }),
    p_day_from: dayFrom,
    p_day_to: dayTo,
    p_yours: classes.yours,
    p_competitor: classes.competitor,
    p_gap: classes.gap,
    p_social: classes.social,
  });
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  const num = (v: unknown) => Number(v) || 0;
  const days = (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).map((d) => ({
    day: String(d.day ?? ''),
    yours: num(d.yours),
    earned: num(d.earned),
    social: num(d.social),
    competitor: num(d.competitor),
    gap: num(d.gap),
  }));
  return { dayTo, days };
}

// ─── Main action ──────────────────────────────────────────────────────────────

/** URL rows the overview asks for. The table paginates a hundred at a time. */
const CITATIONS_URL_LIMIT = 2000;

/**
 * Arguments shared by the three aggregate functions.
 *
 * Absent filters are `undefined`, which PostgREST omits from the request
 * entirely, so each function falls back to its own default — `null`, meaning
 * no filter. That is the same convention the insights RPCs already use.
 */
function overviewArgs(brandId: string, filters: CitationsFilters, topicPromptIds: string[] | null) {
  const { from, to } = resolveDateRange(filters);
  const promptIds =
    filters.promptIds && filters.promptIds.length > 0 ? filters.promptIds : undefined;

  return {
    p_brand_id: brandId,
    p_date_from: from ?? undefined,
    p_date_to: expandDateToEndOfDay(to) ?? undefined,
    p_models: modelFilterList(filters.platforms) ?? undefined,
    p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
    // Topics resolve to prompts before the call, so the functions never have
    // to know that a topic is a set of prompts.
    p_prompt_ids: topicPromptIds ?? promptIds ?? undefined,
  };
}

/**
 * Flatten the platform filter the way the picker sends it.
 *
 * One option can stand for a whole model family (`gpt-5-3-mini,gpt-5-5`), so a
 * single selection may mean several slugs.
 */
function modelFilterList(models: string[] | undefined): string[] | null {
  if (!models || models.length === 0) return null;
  const list = Array.from(
    new Set(
      models.flatMap((model) =>
        model
          .split(',')
          .map((slug) => slug.trim())
          .filter(Boolean),
      ),
    ),
  );
  return list.length > 0 ? list : null;
}

interface DomainAggRow {
  domain: string;
  total_citations: number;
  results_citing: number;
  models: string[] | null;
}

interface UrlAggRow {
  url: string;
  domain: string;
  title: string | null;
  total_citations: number;
  results_citing: number;
  models: string[] | null;
  total_urls: number;
}

/**
 * The Citations overview, aggregated in Postgres (#732).
 *
 * Until phase 2 this paged every answer in the window out to the app tier and
 * expanded `prompt_results.citations` here: 50 sequential requests carrying
 * 65 MB of jsonb on the largest brand, and a hard 50,000-row ceiling that
 * silently truncated it at its 51,679. The citation rows written in phase 1
 * make that an ordinary indexed aggregation.
 *
 * What stays in JavaScript is what the database cannot know: which domains
 * belong to this brand and which to a competitor. That classification depends
 * on the brand's own domain list, and it applies to the ~20,000 aggregated
 * domains rather than to two million citations.
 */
export async function getCitationsOverview(
  brandId: string,
  filters: CitationsFilters,
): Promise<CitationsOverview> {
  // dbClient: the person's own client; the Visibility result cache runs it
  // with the service role, after its own brand check (lib/visibility-cache).
  const supabase = await dbClient();

  // The brand's and its competitors' sites are only needed once the figures
  // are here, so they are read beside them rather than before.
  const ownSites = timed('ownSites', () =>
    Promise.all([
      supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
      // With the merged ones' (00543): the kept competitor's sites too.
      competitorDomainRows(supabase, brandId),
    ]),
  );
  // Awaited below; an earlier error of another read must not leave it unhandled.
  ownSites.catch(() => {});
  const window = await rollupWindow(supabase, brandId, filters);

  // Daily rollups unless the filters need the raw rows (see rollupWindow).
  // The raw path resolves a topic to its prompts; the rollups carry topic.
  const rawArgs = window
    ? null
    : overviewArgs(brandId, filters, await resolveTopicPromptIds(supabase, filters));
  const daily = window ? dailyArgs(brandId, filters, window) : null;
  // Every domain: PostgREST answers at most 1000 rows, and a page past the
  // largest brands' top 1000 used to vanish, capping Unique domains, the
  // citations total and Source types at that slice. The *_json functions
  // (00569) return the whole list as one value, so the aggregate runs once;
  // before 00569 is applied, the rows are read page by page, ordered to the
  // last key so a page never repeats or skips a domain.
  const readDomains = () =>
    readCitationList<DomainAggRow>({
      jsonFunction: daily ? 'citations_domains_daily_json' : 'citations_domains_json',
      json: () =>
        daily
          ? supabase.rpc('citations_domains_daily_json', daily)
          : supabase.rpc('citations_domains_json', rawArgs!),
      page: (from, to) =>
        (daily
          ? supabase.rpc('citations_domains_daily', daily)
          : supabase.rpc('citations_domains', rawArgs!)
        )
          .order('total_citations', { ascending: false })
          .order('domain', { ascending: true })
          .range(from, to),
    }).then(
      (data) => ({ data, error: null }),
      (err: Error) => ({ data: null, error: { message: err.message } }),
    );
  const readStats = () =>
    daily
      ? supabase.rpc('citations_window_stats_daily', daily)
      : supabase.rpc('citations_window_stats', rawArgs!);
  // The top CITATIONS_URL_LIMIT URLs, which PostgREST would cut to 1000.
  const readUrls = (extra: { p_domains?: string[]; p_exclude_domains?: string[] } = {}) => {
    const args = daily
      ? { ...daily, p_limit: CITATIONS_URL_LIMIT, ...extra }
      : { ...rawArgs!, p_limit: CITATIONS_URL_LIMIT, ...extra };
    return readCitationList<UrlAggRow>({
      jsonFunction: daily ? 'citations_urls_daily_json' : 'citations_urls_json',
      // Literal names in each branch: the subscription guard's scan reads the
      // function name to tell a read from a write.
      json: () =>
        daily
          ? supabase.rpc('citations_urls_daily_json', args)
          : supabase.rpc('citations_urls_json', args),
      page: (from, to) =>
        (daily ? supabase.rpc('citations_urls_daily', args) : supabase.rpc('citations_urls', args))
          .order('total_citations', { ascending: false })
          .order('url', { ascending: true })
          .range(from, to),
      maxRows: CITATIONS_URL_LIMIT,
    }).then(
      (data) => ({ data, error: null }),
      (err: Error) => ({ data: null, error: { message: err.message } }),
    );
  };
  const scoped = Boolean(filters.sourceScope && filters.sourceScope !== 'all');

  // A scope is resolved from the classified domain list, so a scoped URL query
  // has to wait for the domain query to land. The unscoped view — the one every
  // page open starts on — keeps all three in flight, because serializing it
  // would double the default load for a filter nobody selected.
  const [domainRes, statsRes, parallelUrlRes, sites] = await Promise.all([
    timed('domains', readDomains),
    timed('stats', readStats),
    scoped ? null : timed('urls', () => readUrls()),
    ownSites,
  ]);

  if (domainRes.error) throw new Error(domainRes.error.message);
  if (statsRes.error) throw new Error(statsRes.error.message);

  const stats = (statsRes.data as { results: number; regions: string[] | null }[] | null)?.[0];
  const totalResults = Number(stats?.results ?? 0);

  const [{ data: brandDomainRows }, { data: competitorRows }] = sites;
  const normalized = (rows: { domain: string }[] | null) =>
    (rows ?? []).map((r) => normalizeDomain(r.domain)).filter(Boolean);
  const classifyCtx = {
    brandDomains: normalized(brandDomainRows),
    competitorDomains: normalized(competitorRows),
  };
  const classifyCache = new Map<string, SourceCategory>();
  const categoryOf = (domain: string): SourceCategory => {
    let category = classifyCache.get(domain);
    if (category === undefined) {
      category = classifyDomain(domain, classifyCtx);
      classifyCache.set(domain, category);
    }
    return category;
  };

  const usagePct = (resultsCiting: number) =>
    totalResults > 0 ? Math.min(100, Math.round((resultsCiting / totalResults) * 1000) / 10) : 0;

  const rows: CitationDomainRow[] = ((domainRes.data as DomainAggRow[] | null) ?? [])
    .map((row) => ({ row, category: categoryOf(row.domain) }))
    .map(({ row, category }) => {
      const resultsCiting = Number(row.results_citing);
      const totalCitations = Number(row.total_citations);
      return {
        domain: row.domain,
        category,
        models: (row.models ?? []).slice().sort(),
        totalCitations,
        avgCitationsPerResult:
          resultsCiting > 0 ? Math.round((totalCitations / resultsCiting) * 10) / 10 : 0,
        resultsCiting,
        usagePct: usagePct(resultsCiting),
        // Computed but never rendered — see CitationDomainRow.
        articleTypes: [],
      };
    });

  const urlRes =
    parallelUrlRes ??
    (await timed('urls', () => readUrls(scopeDomainArgs(filters.sourceScope, rows))));
  if (urlRes.error) throw new Error(urlRes.error.message);

  const urlRowsRaw = (urlRes.data as UrlAggRow[] | null) ?? [];
  const pages = mergePageAddresses(urlRowsRaw);
  const urlRows: CitationUrlRow[] = pages
    .map((row) => ({ row, category: categoryOf(row.domain) }))
    .map(({ row, category }) => {
      const resultsCiting = Number(row.results_citing);
      return {
        url: row.url,
        domain: row.domain,
        category,
        title: citedTitle(row.url, row.title),
        models: (row.models ?? []).slice().sort(),
        totalCitations: Number(row.total_citations),
        resultsCiting,
        usagePct: usagePct(resultsCiting),
        articleType: classifyArticleType(row.url, citedTitle(row.url, row.title)),
      };
    });

  const citations = rows.reduce((sum, row) => sum + row.totalCitations, 0);

  const categoryCounts = new Map<SourceCategory, { sites: number; citations: number }>();
  for (const row of rows) {
    const entry = categoryCounts.get(row.category) ?? { sites: 0, citations: 0 };
    entry.sites += 1;
    entry.citations += row.totalCitations;
    categoryCounts.set(row.category, entry);
  }
  const sourceTypeBreakdown: CitationsSourceBreakdown[] = SOURCE_CATEGORIES.map((category) => {
    const entry = categoryCounts.get(category) ?? { sites: 0, citations: 0 };
    return {
      category,
      count: entry.sites,
      citations: entry.citations,
      pct: citations > 0 ? Math.round((entry.citations / citations) * 1000) / 10 : 0,
    };
  }).filter((b) => b.count > 0);

  return {
    rows,
    urlRows,
    totals: {
      domains: rows.length,
      // The uncapped count *within the selected scope*, so the page never
      // implies it has every URL and never reports a slice of the global top
      // 2,000 as the whole scope (#745). Falls back to what arrived when the
      // window produced nothing at all. Less the addresses merged into another
      // row of the same page.
      urls:
        Number(urlRowsRaw[0]?.total_urls ?? urlRowsRaw.length) - (urlRowsRaw.length - pages.length),
      citations,
      results: totalResults,
      avgCitationsPerResult:
        totalResults > 0 ? Math.round((citations / totalResults) * 10) / 10 : 0,
    },
    sourceTypeBreakdown,
    availableRegions: (stats?.regions ?? []).slice().sort(),
  };
}

/** Topic filter → the prompt ids it covers, or null when no topic is selected. */
async function resolveTopicPromptIds(
  supabase: Awaited<ReturnType<typeof createClient>>,
  filters: CitationsFilters,
): Promise<string[] | null> {
  if (!filters.topicIds || filters.topicIds.length === 0) return null;
  const { data } = await supabase.from('prompts').select('id').in('topic_id', filters.topicIds);
  const ids = ((data ?? []) as { id: string }[]).map((p) => p.id);
  // An empty result must exclude everything rather than filter nothing.
  return ids.length > 0 ? ids : ['00000000-0000-0000-0000-000000000000'];
}

// ─── Citation position (#3646) ──────────────────────────────────────────────

/**
 * Citations › Citation position: the average rank of the brand's first source
 * among its answers' sources over the page's window and filters, with the
 * change against the period of the same length before (none for All time),
 * and per platform. Through the member's session: the function checks brand
 * access. Answers stored before 00662 have no rank and don't count.
 */
export async function getCitationPositionSummary(
  brandId: string,
  filters: CitationsFilters,
): Promise<CitationPositionSummary> {
  const supabase = await dbClient();
  const { from, to } = resolveDateRange(filters);
  const end = expandDateToEndOfDay(to) ?? new Date().toISOString();
  const start = from ? new Date(Date.parse(from)).toISOString() : new Date(0).toISOString();
  const before = from ? previousWindow({ from: start, to: end }) : null;
  const promptIds =
    (await resolveTopicPromptIds(supabase, filters)) ??
    (filters.promptIds && filters.promptIds.length > 0 ? filters.promptIds : null);
  const rows = await readCitationPositions(supabase, {
    brandId,
    from: start,
    to: end,
    prevFrom: before?.from ?? null,
    models: modelFilterList(filters.platforms),
    regions: filters.regions ?? null,
    promptIds,
  });
  return summarizeCitationPositions(rows);
}

// ─── Your pages (#4264, #4265) ──────────────────────────────────────────────

/** The day after a 'YYYY-MM-DD', at 00:00 UTC. */
function dayAfter(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString();
}

/**
 * Citations › Summary › Your pages: over the page's window and filters, the
 * brand's own pages cited in most of the answers citing its site, and the
 * pairs of them that take turns on a prompt (own_cited_pages, 00808). The
 * window is the one the daily rollups answer the other cards with, so the
 * figures are of the same days. Through the caller's client: the function
 * checks brand access. Null before 00808 is applied.
 */
export async function getOwnCitedPages(
  brandId: string,
  filters: CitationsFilters,
): Promise<OwnCitedPages | null> {
  const supabase = await dbClient();
  const window = await rollupWindow(supabase, brandId, filters);
  const raw = resolveDateRange(filters);
  const { data, error } = await supabase.rpc('own_cited_pages', {
    p_brand_id: brandId,
    p_from: window ? window.dayFrom && `${window.dayFrom}T00:00:00.000Z` : raw.from,
    p_until: window ? window.dayTo && dayAfter(window.dayTo) : expandDateToEndOfDay(raw.to),
    p_models: modelFilterList(filters.platforms) ?? undefined,
    p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
    p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
    p_prompt_ids: filters.promptIds && filters.promptIds.length > 0 ? filters.promptIds : undefined,
  });
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  return readOwnCitedPages(data);
}

// ─── Competitor Gaps (#300) ─────────────────────────────────────────────────

/** A third-party domain that cites competitors but never cites/mentions us. */
export interface CitationGapDomain {
  domain: string;
  category: SourceCategory;
  /** Distinct answers where this domain co-occurs with a competitor and we're absent. */
  competitorAnswers: number;
  /** Competitor display names seen alongside this domain (top few). */
  competitors: string[];
  /** Weighted co-occurrence score (each answer split across its distinct sources). */
  strength: number;
}

/**
 * A third-party site cited where a competitor is named and the brand isn't in
 * the answer, whether or not other answers cite it with the brand in them.
 */
export interface CitationGapSite {
  domain: string;
  category: SourceCategory;
  /** Answers citing it with a competitor (the one picked) and without the brand. */
  gapAnswers: number;
  /** Answers citing it with the brand in them (and the competitor picked). */
  presentAnswers: number;
  /** The competitors those answers name (top few). */
  competitors: string[];
}

/** A domain that feeds a specific competitor's AI visibility. */
export interface CompetitorSourceDomain {
  domain: string;
  category: SourceCategory;
  /** Distinct answers where the competitor is mentioned and this domain is cited. */
  answersFeeding: number;
  /** Whether this domain also appears in any answer where our brand is present. */
  alsoCitesUs: boolean;
  strength: number;
}

export interface CitationGapCompetitor {
  id: string;
  name: string;
}

export interface CitationGaps {
  /** Competitor Gaps' lists: every such site, and each competitor's (100 at most). */
  sites: CitationGapSite[];
  sitesByCompetitor: Record<string, CitationGapSite[]>;
  /** Each competitor's sites in all. */
  siteTotals: Record<string, number>;
  /** The Gap source class: domains citing ≥1 competitor and never citing/mentioning us. */
  gapDomains: CitationGapDomain[];
  /** Per-competitor source map, keyed by competitor id. */
  byCompetitor: Record<string, CompetitorSourceDomain[]>;
  /** Competitors that have ≥1 feeding domain (for the selector). */
  competitors: CitationGapCompetitor[];
  /** Answers in the window where our brand was present. */
  ourAnswerCount: number;
  /** Total answers in the window. */
  totalAnswers: number;
  /** True when our presence is so low the gap list is likely too broad to act on. */
  lowVisibility: boolean;
}

const GAP_MIN_COMPETITOR_ANSWERS = 2;
const GAP_LOW_VISIBILITY_RATIO = 0.1;
const GAP_MAX_ROWS = 100;
const GAP_MAX_COMPETITOR_CHIPS = 6;

/**
 * Compute Competitor Gaps from the same `prompt_results` data the citations
 * overview reads — no LLM/scraper calls, no new writes.
 *
 * For each AI answer we look at response-level co-occurrence: the set of cited
 * domains, whether any competitor was mentioned, and whether we were present
 * (our brand mentioned or one of our domains cited). A "gap" domain cites a
 * competitor in an answer where we're absent and never appears in an answer
 * where we're present. Each co-occurrence is weighted by `1 / distinct sources
 * in the answer`, so a focused 2-source answer counts more than a 20-source one.
 *
 * Read from the daily rollups (00203) over whole UTC days, as the other tabs
 * are, unless a single prompt is selected (#1002).
 */
export async function getCitationGaps(
  brandId: string,
  filters: CitationsFilters,
): Promise<CitationGaps> {
  // dbClient: the person's own client; Chat's read runs it with the service role
  // (asService), which the gap functions let through since 00541.
  const supabase = await dbClient();

  const [{ data: brandDomainRows }, { data: competitorRows }, window] = await Promise.all([
    supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
    supabase.from('competitors').select('id, name, domain').eq('brand_id', brandId),
    rollupWindow(supabase, brandId, filters),
  ]);
  const brandDomains = (brandDomainRows ?? [])
    .map((r) => normalizeDomain((r as { domain: string }).domain))
    .filter(Boolean);
  const competitorList = (competitorRows ?? []) as Array<{
    id: string;
    name: string;
    domain: string;
  }>;
  // With the merged ones' (00543): the kept competitor's sites too.
  const competitorDomains = [
    ...competitorList.map((c) => c.domain),
    ...(await mergedCompetitorDomains(supabase, brandId)),
  ]
    .map((domain) => normalizeDomain(domain))
    .filter(Boolean);
  const competitorNameById = new Map(
    competitorList.map((c) => [c.id, (c.name || '').trim() || 'Competitor']),
  );

  const classifyCtx = { brandDomains, competitorDomains };

  // The co-occurrence counting lives in SQL (#777) over the citation rows —
  // the raw-answer scan it replaces moved 129 MB of jsonb for the largest
  // brand and silently stopped at 50,000 answers, oldest first. The brand and
  // competitor domain lists ride along because the you/competitor split
  // depends on their CURRENT state; category labels for display are still
  // computed here, with the same classifier as the rest of the page.
  interface GapDomainRow {
    domain: string | null;
    competitor_answers: number;
    appears_in_ours: boolean;
    strength: number;
    competitor_names: string[] | null;
    our_answer_count: number;
    total_answers: number;
    /** Since 00767. */
    present_answers?: number | null;
  }
  interface CompSourceRow {
    competitor_id: string;
    domain: string;
    answers_feeding: number;
    strength: number;
    /** Since 00767. */
    gap_answers?: number;
  }
  /** citation_gaps_daily_json (00723): both lists, strongest first. */
  interface GapsJson {
    total_answers: number;
    our_answer_count: number;
    gaps: {
      domain: string;
      competitor_answers: number;
      strength: number;
      competitor_names: string[];
    }[];
    sources: (CompSourceRow & { appears_in_ours: boolean })[];
    /** Since 00767: the sites cited where the brand is too, beside the rest. */
    wide?: {
      domain: string;
      competitor_answers: number;
      present_answers: number;
      competitor_names: string[];
    }[];
    missing?: {
      competitor_id: string;
      domain: string;
      gap_answers: number;
      present_answers: number;
      total_sites: number;
    }[];
  }

  // Daily rollups (00203) unless the filters need the raw rows, as on the
  // other tabs (see rollupWindow). The raw path resolves a topic to its
  // prompts; the rollups carry topic.
  const domainArgs = { p_brand_domains: brandDomains, p_competitor_domains: competitorDomains };
  const daily = window ? { ...dailyArgs(brandId, filters, window), ...domainArgs } : null;
  const rawArgs = window
    ? null
    : {
        ...overviewArgs(brandId, filters, await resolveTopicPromptIds(supabase, filters)),
        ...domainArgs,
      };
  const lowVisibilityOf = (ours: number, total: number) =>
    total > 0 && ours / total < GAP_LOW_VISIBILITY_RATIO;
  // The competitor with the most sites to win first.
  const competitorsWith = (
    byCompetitor: Record<string, CompetitorSourceDomain[]>,
    siteTotals: Record<string, number>,
  ) =>
    competitorList
      .filter((c) => byCompetitor[c.id]?.length)
      .map((c) => ({ id: c.id, name: competitorNameById.get(c.id) ?? c.name }))
      .sort(
        (a, b) => (siteTotals[b.id] ?? 0) - (siteTotals[a.id] ?? 0) || a.name.localeCompare(b.name),
      );

  // Both lists in one read (00723), ranked and cut in the database. The row
  // functions below send every site, which PostgREST cuts at 1000: they stay
  // for a single prompt, and until 00723 is applied.
  if (daily) {
    const { data, error } = await supabase.rpc('citation_gaps_daily_json', {
      ...daily,
      p_min_answers: GAP_MIN_COMPETITOR_ANSWERS,
      p_limit: GAP_MAX_ROWS,
      p_names: GAP_MAX_COMPETITOR_CHIPS,
    });
    if (error && error.code !== 'PGRST202') throw new Error(error.message);
    if (!error) {
      const read = data as GapsJson | null;
      const byCompetitor: Record<string, CompetitorSourceDomain[]> = {};
      for (const row of read?.sources ?? []) {
        (byCompetitor[row.competitor_id] ??= []).push({
          domain: row.domain,
          category: classifyDomain(row.domain, classifyCtx),
          answersFeeding: Number(row.answers_feeding),
          alsoCitesUs: row.appears_in_ours,
          strength: Number(row.strength),
        });
      }
      const sitesByCompetitor: Record<string, CitationGapSite[]> = {};
      const siteTotals: Record<string, number> = {};
      for (const row of read?.missing ?? []) {
        (sitesByCompetitor[row.competitor_id] ??= []).push({
          domain: row.domain,
          category: classifyDomain(row.domain, classifyCtx),
          gapAnswers: Number(row.gap_answers),
          presentAnswers: Number(row.present_answers),
          competitors: [competitorNameById.get(row.competitor_id) ?? 'Competitor'],
        });
        siteTotals[row.competitor_id] = Number(row.total_sites);
      }
      const totalAnswers = Number(read?.total_answers ?? 0);
      const ourAnswerCount = Number(read?.our_answer_count ?? 0);
      return {
        sites: (read?.wide ?? []).map((row) => ({
          domain: row.domain,
          category: classifyDomain(row.domain, classifyCtx),
          gapAnswers: Number(row.competitor_answers),
          presentAnswers: Number(row.present_answers),
          competitors: row.competitor_names,
        })),
        sitesByCompetitor,
        siteTotals,
        gapDomains: (read?.gaps ?? []).map((row) => ({
          domain: row.domain,
          category: classifyDomain(row.domain, classifyCtx),
          competitorAnswers: Number(row.competitor_answers),
          competitors: row.competitor_names,
          strength: Number(row.strength),
        })),
        byCompetitor,
        competitors: competitorsWith(byCompetitor, siteTotals),
        ourAnswerCount,
        totalAnswers,
        lowVisibility: lowVisibilityOf(ourAnswerCount, totalAnswers),
      };
    }
  }

  const [gapRes, compRes] = await Promise.all([
    daily
      ? supabase.rpc('citation_gap_domains_daily', daily)
      : supabase.rpc('citation_gap_domains', rawArgs!),
    daily
      ? supabase.rpc('citation_competitor_sources_daily', daily)
      : supabase.rpc('citation_competitor_sources', rawArgs!),
  ]);
  if (gapRes.error) throw new Error(gapRes.error.message);
  if (compRes.error) throw new Error(compRes.error.message);

  const gapRows = (gapRes.data as GapDomainRow[] | null) ?? [];
  // The null-domain summary row is always present, so the totals survive
  // windows where no third-party domain qualifies.
  const summary = gapRows.find((r) => r.domain === null);
  const totalAnswers = Number(summary?.total_answers ?? 0);
  const ourAnswerCount = Number(summary?.our_answer_count ?? 0);
  const domainRows = gapRows.filter((r): r is GapDomainRow & { domain: string } => !!r.domain);

  const domainClassificationCache = new Map<string, SourceCategory>();
  const categoryOf = (domain: string): SourceCategory => {
    let category = domainClassificationCache.get(domain);
    if (category === undefined) {
      category = classifyDomain(domain, classifyCtx);
      domainClassificationCache.set(domain, category);
    }
    return category;
  };
  const appearsInOurs = new Map(domainRows.map((r) => [r.domain, r.appears_in_ours]));

  const gapDomains: CitationGapDomain[] = domainRows
    .filter((r) => !r.appears_in_ours && Number(r.competitor_answers) >= GAP_MIN_COMPETITOR_ANSWERS)
    .map((r) => ({
      domain: r.domain,
      category: categoryOf(r.domain),
      competitorAnswers: Number(r.competitor_answers),
      competitors: (r.competitor_names ?? []).slice(0, GAP_MAX_COMPETITOR_CHIPS),
      strength: Math.round(Number(r.strength) * 1000) / 1000,
    }))
    .sort((a, b) => b.strength - a.strength || b.competitorAnswers - a.competitorAnswers)
    .slice(0, GAP_MAX_ROWS);

  const byCompMap = new Map<string, CompetitorSourceDomain[]>();
  for (const row of (compRes.data as CompSourceRow[] | null) ?? []) {
    let list = byCompMap.get(row.competitor_id);
    if (!list) {
      list = [];
      byCompMap.set(row.competitor_id, list);
    }
    list.push({
      domain: row.domain,
      category: categoryOf(row.domain),
      answersFeeding: Number(row.answers_feeding),
      alsoCitesUs: appearsInOurs.get(row.domain) ?? false,
      strength: Math.round(Number(row.strength) * 1000) / 1000,
    });
  }
  const byCompetitor: Record<string, CompetitorSourceDomain[]> = {};
  for (const [competitorId, list] of byCompMap) {
    byCompetitor[competitorId] = list
      .sort((a, b) => b.strength - a.strength || b.answersFeeding - a.answersFeeding)
      .slice(0, GAP_MAX_ROWS);
  }

  // The wider lists. citation_*_daily has no such counts, and is read only
  // until 00723 is applied: the sites it can tell are those never beside us.
  const bySites = (a: CitationGapSite, b: CitationGapSite) =>
    b.gapAnswers - a.gapAnswers ||
    a.presentAnswers - b.presentAnswers ||
    a.domain.localeCompare(b.domain);
  const sites = domainRows
    .filter((r) => Number(r.competitor_answers) >= GAP_MIN_COMPETITOR_ANSWERS)
    .filter((r) => !r.appears_in_ours || r.present_answers != null)
    .map((r) => ({
      domain: r.domain,
      category: categoryOf(r.domain),
      gapAnswers: Number(r.competitor_answers),
      presentAnswers: Number(r.present_answers ?? 0),
      competitors: (r.competitor_names ?? []).slice(0, GAP_MAX_COMPETITOR_CHIPS),
    }))
    .sort(bySites)
    .slice(0, GAP_MAX_ROWS);
  const sitesByCompetitor: Record<string, CitationGapSite[]> = {};
  for (const row of (compRes.data as CompSourceRow[] | null) ?? []) {
    const gapAnswers =
      row.gap_answers ?? (appearsInOurs.get(row.domain) ? 0 : Number(row.answers_feeding));
    if (gapAnswers < GAP_MIN_COMPETITOR_ANSWERS) continue;
    (sitesByCompetitor[row.competitor_id] ??= []).push({
      domain: row.domain,
      category: categoryOf(row.domain),
      gapAnswers: Number(gapAnswers),
      presentAnswers: Number(row.answers_feeding) - Number(gapAnswers),
      competitors: [competitorNameById.get(row.competitor_id) ?? 'Competitor'],
    });
  }
  const siteTotals: Record<string, number> = {};
  for (const [competitorId, list] of Object.entries(sitesByCompetitor)) {
    siteTotals[competitorId] = list.length;
    sitesByCompetitor[competitorId] = list.sort(bySites).slice(0, GAP_MAX_ROWS);
  }

  return {
    sites,
    sitesByCompetitor,
    siteTotals,
    gapDomains,
    byCompetitor,
    competitors: competitorsWith(byCompetitor, siteTotals),
    ourAnswerCount,
    totalAnswers,
    lowVisibility: lowVisibilityOf(ourAnswerCount, totalAnswers),
  };
}

// ─── Competitor Gaps' pages ──────────────────────────────────────────────────

/** A prompt behind a page, with the page's answers to it. */
export interface CitationGapPagePrompt {
  id: string;
  text: string;
  gapAnswers: number;
  presentAnswers: number;
}

/** A page (or video) of a Competitor Gaps site. */
export interface CitationGapPage {
  domain: string;
  category: SourceCategory;
  url: string;
  title: string;
  /** Answers citing it with a competitor (the one picked) and without the brand. */
  gapAnswers: number;
  /** Answers citing it with the brand in them (and the competitor picked). */
  presentAnswers: number;
  /** The prompts it was cited on most, and how many in all. */
  prompts: CitationGapPagePrompt[];
  promptCount: number;
}

export interface CitationGapPages {
  pages: CitationGapPage[];
  /** Every page of each kind; the list holds GAP_MAX_ROWS of each at most. */
  totals: { missing: number; sometimes: number; present: number };
}

interface GapPagesJson {
  missing: number;
  sometimes: number;
  present: number;
  pages: {
    domain: string;
    url: string;
    title: string | null;
    gap: number;
    present: number;
    prompts: { id: string; text: string; gap: number; present: number }[];
    prompt_count: number;
  }[];
}

/**
 * The pages behind Competitor Gaps' sites (citation_gap_pages, 00776): which
 * address AI answers cite where a competitor is named and the brand isn't,
 * and which where it is. `domains` are the sites on screen; the competitor is
 * the one picked, or null for any. Same window and rule as getCitationGaps,
 * from the stored citations; the function checks the brand is the member's.
 */
export async function getCitationGapPages(
  brandId: string,
  filters: CitationsFilters,
  domains: string[],
  competitorId: string | null,
): Promise<CitationGapPages> {
  const sites = [...new Set(domains.map(normalizeDomain).filter(Boolean))].slice(0, GAP_MAX_ROWS);
  if (sites.length === 0) {
    return { pages: [], totals: { missing: 0, sometimes: 0, present: 0 } };
  }
  const supabase = await dbClient();

  const [{ data: brandDomainRows }, { data: competitorRows }, window] = await Promise.all([
    supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
    competitorDomainRows(supabase, brandId),
    rollupWindow(supabase, brandId, filters),
  ]);
  const brandDomains = (brandDomainRows ?? [])
    .map((r) => normalizeDomain((r as { domain: string }).domain))
    .filter(Boolean);
  const competitorDomains = (competitorRows ?? [])
    .map((r) => normalizeDomain(r.domain))
    .filter(Boolean);

  // The sites' own window: whole UTC days, or the filters' range as it is.
  const range = window
    ? {
        from: window.dayFrom && `${window.dayFrom}T00:00:00.000Z`,
        to: window.dayTo && `${window.dayTo}T23:59:59.999Z`,
      }
    : resolveDateRange(filters);

  const { data, error } = await supabase.rpc('citation_gap_pages', {
    p_brand_id: brandId,
    p_domains: sites,
    p_brand_domains: brandDomains,
    p_competitor_id: competitorId ?? undefined,
    p_date_from: range.from ?? undefined,
    p_date_to: (window ? range.to : expandDateToEndOfDay(range.to)) ?? undefined,
    p_models: modelFilterList(filters.platforms) ?? undefined,
    p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
    p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
    p_prompt_ids: filters.promptIds && filters.promptIds.length > 0 ? filters.promptIds : undefined,
    p_limit: GAP_MAX_ROWS,
  });
  if (error) throw new Error(error.message);

  const read = data as unknown as GapPagesJson | null;
  const classifyCtx = { brandDomains, competitorDomains };
  return {
    pages: (read?.pages ?? []).map((page) => {
      const videoId = youtubeVideoId(page.url);
      return {
        domain: page.domain,
        category: classifyDomain(page.domain, classifyCtx),
        url: videoId ? youtubeWatchUrl(videoId) : page.url,
        title: citedTitle(page.url, page.title),
        gapAnswers: Number(page.gap),
        presentAnswers: Number(page.present),
        prompts: page.prompts.map((prompt) => ({
          id: prompt.id,
          text: prompt.text,
          gapAnswers: Number(prompt.gap),
          presentAnswers: Number(prompt.present),
        })),
        promptCount: Number(page.prompt_count),
      };
    }),
    totals: {
      missing: Number(read?.missing ?? 0),
      sometimes: Number(read?.sometimes ?? 0),
      present: Number(read?.present ?? 0),
    },
  };
}

// ─── Outreach list (growth plan items 13–14) ─────────────────────────────────

/** A page of an outreach site, cited in that many of the site's answers. */
export interface CitationOutreachPage {
  url: string;
  title: string;
  answers: number;
}

/** A prompt an outreach site was cited on, in that many of its answers. */
export interface CitationOutreachPrompt {
  id: string;
  text: string;
  answers: number;
}

/**
 * A third-party site AI answers cite when they name a competitor and leave
 * the brand out (Competitor Gaps' rule).
 */
export interface CitationOutreachRow {
  domain: string;
  category: SourceCategory;
  /** Answers citing it that name a competitor and not the brand. */
  answers: number;
  /** Answers citing it with the brand in them; 0 for a site never beside it. */
  presentAnswers: number;
  /** When one of those answers was last given; null when none is left to read. */
  lastSeen: string | null;
  /** The competitors those answers name. */
  competitors: string[];
  /** Its pages cited most (20 at most), and how many it has in all. */
  pages: CitationOutreachPage[];
  pageCount: number;
  /** The prompts it was cited on most (20 at most), and how many in all. */
  prompts: CitationOutreachPrompt[];
  promptCount: number;
}

export interface CitationOutreach {
  rows: CitationOutreachRow[];
  /** Sites that qualify in all, stores left out; the list stops at OUTREACH_MAX_ROWS. */
  total: number;
  /** Those of them in no answer the brand is in. */
  neverTotal: number;
  /** Stores, marketplaces and companies' own sites left out of the list (stores.ts). */
  stores: number;
}

/** Of each list: every site, and those never cited where the brand is. */
const OUTREACH_MAX_ROWS = 100;

interface OutreachDbRow {
  domain: string;
  answers: number;
  last_seen: string | null;
  competitors: string[] | null;
  pages: unknown;
  page_count: number;
  prompts: unknown;
  prompt_count: number;
  total_domains: number;
  /** Since 00767; before it, every site listed was in no answer with the brand. */
  present_answers?: number;
  never_domains?: number;
}

/** The function's jsonb lists, read defensively: an entry without its key is dropped. */
function outreachPages(value: unknown): CitationOutreachPage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const page = entry as { url?: unknown; title?: unknown; answers?: unknown };
    if (typeof page?.url !== 'string' || !page.url) return [];
    return [
      {
        url: page.url,
        title: citedTitle(page.url, typeof page.title === 'string' ? page.title : ''),
        answers: Number(page.answers ?? 0),
      },
    ];
  });
}

function outreachPrompts(value: unknown): CitationOutreachPrompt[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const prompt = entry as { id?: unknown; text?: unknown; answers?: unknown };
    if (typeof prompt?.id !== 'string' || typeof prompt.text !== 'string') return [];
    return [{ id: prompt.id, text: prompt.text, answers: Number(prompt.answers ?? 0) }];
  });
}

/**
 * The Citations Outreach list: the third-party sites AI answers cite next to
 * a competitor and without the brand, with their pages, the prompts
 * they were cited on, the competitors named, the answers and when last seen
 * (citation_outreach, 00767). Only what the answers cite: no contact details.
 *
 * The sites are Competitor Gaps' (the same rule and daily rollups), over the
 * same whole UTC days as the other tabs; a single-prompt filter, or 24h before
 * the brand's first completed run, reads the days the filters cover. Read as
 * the member: the function checks the brand is theirs.
 */
export async function getCitationOutreach(
  brandId: string,
  filters: CitationsFilters,
): Promise<CitationOutreach> {
  const supabase = await dbClient();

  const [{ data: brandDomainRows }, { data: competitorRows }, window] = await Promise.all([
    supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
    // With the merged ones' (00543): the kept competitor's sites too.
    competitorDomainRows(supabase, brandId),
    rollupWindow(supabase, brandId, filters),
  ]);
  const brandDomains = (brandDomainRows ?? [])
    .map((r) => normalizeDomain((r as { domain: string }).domain))
    .filter(Boolean);
  const competitorDomains = (competitorRows ?? [])
    .map((r) => normalizeDomain(r.domain))
    .filter(Boolean);

  // Days, as the rollups read them; without a rollup window, the days the
  // filters' own range covers.
  let days: DayWindow;
  if (window) {
    days = window;
  } else {
    const { from, to } = resolveDateRange(filters);
    days = { dayFrom: from?.slice(0, 10), dayTo: to?.slice(0, 10) };
  }

  const { data, error } = await supabase.rpc('citation_outreach', {
    p_brand_id: brandId,
    p_day_from: days.dayFrom,
    p_day_to: days.dayTo,
    p_models: modelFilterList(filters.platforms) ?? undefined,
    p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
    p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
    p_prompt_ids: filters.promptIds && filters.promptIds.length > 0 ? filters.promptIds : undefined,
    p_brand_domains: brandDomains,
    p_competitor_domains: competitorDomains,
    p_min_answers: GAP_MIN_COMPETITOR_ANSWERS,
    p_limit: OUTREACH_MAX_ROWS,
  });
  if (error) throw new Error(error.message);

  const dbRows = (data as OutreachDbRow[] | null) ?? [];
  const classifyCtx = { brandDomains, competitorDomains };
  const listed: CitationOutreachRow[] = dbRows.map((row) => ({
    domain: row.domain,
    category: classifyDomain(row.domain, classifyCtx),
    answers: Number(row.answers),
    presentAnswers: Number(row.present_answers ?? 0),
    lastSeen: row.last_seen ?? null,
    competitors: row.competitors ?? [],
    pages: outreachPages(row.pages),
    pageCount: Number(row.page_count),
    prompts: outreachPrompts(row.prompts),
    promptCount: Number(row.prompt_count),
  }));

  // Stores, marketplaces and companies' own sites won't list the brand: not
  // sites to reach out to (stores.ts). Known from the roles the source
  // signals already read, or the pages cited: nothing new is read or paid for.
  const roles = await readSiteRoles(
    listed.filter((row) => row.category === 'other').map((row) => row.domain),
  );
  const rows = listed.filter(
    (row) =>
      !isStoreSite({ category: row.category, role: roles.get(row.domain), pages: row.pages }),
  );
  const stores = listed.length - rows.length;
  // Only the sites read can be checked: the total leaves out the stores among them.
  const total = Math.max(rows.length, Number(dbRows[0]?.total_domains ?? 0) - stores);

  const never = (list: CitationOutreachRow[]) => list.filter((row) => row.presentAnswers === 0);
  const neverRows = never(rows).length;
  const neverTotal = Math.max(
    neverRows,
    Number(dbRows[0]?.never_domains ?? dbRows[0]?.total_domains ?? 0) -
      (never(listed).length - neverRows),
  );

  return { rows, total, neverTotal, stores };
}

// ─── YouTube (#3535) ──────────────────────────────────────────────────────────

/** The YouTube addresses read for the view: past them the long tail is a cited-once video. */
const YOUTUBE_URL_LIMIT = 2000;

export interface CitationYoutube {
  /** Cited videos, folded across their addresses, most cited first. */
  videos: YoutubeVideo[];
  /** Cited YouTube pages that show no video: channels, playlists, searches. */
  pages: YoutubePage[];
  totals: {
    /** Citations of every YouTube address read. */
    citations: number;
    /** Answers in the window, for each video's share. */
    results: number;
  };
}

/**
 * Citations › YouTube (#3535): the YouTube videos AI answers cite under the
 * tab's filters, each folded from its `watch?v=`, `youtu.be/`, `shorts/` and
 * `embed/` addresses to its video id. Read from the stored citations only,
 * through the same URL list the URLs tab reads (citations_urls(_daily),
 * narrowed to YouTube's hosts), as the member: the function checks the brand
 * is theirs. No call to YouTube and no model.
 */
export async function getCitationYoutube(
  brandId: string,
  filters: CitationsFilters,
): Promise<CitationYoutube> {
  const supabase = await dbClient();
  const window = await rollupWindow(supabase, brandId, filters);
  const rawArgs = window
    ? null
    : overviewArgs(brandId, filters, await resolveTopicPromptIds(supabase, filters));
  const daily = window ? dailyArgs(brandId, filters, window) : null;
  const args = {
    ...(daily ?? rawArgs!),
    p_limit: YOUTUBE_URL_LIMIT,
    p_domains: [...YOUTUBE_DOMAINS],
  };

  const [urlRows, statsRes] = await Promise.all([
    readCitationList<UrlAggRow>({
      jsonFunction: daily ? 'citations_urls_daily_json' : 'citations_urls_json',
      // Literal names in each branch: the subscription guard's scan reads the
      // function name to tell a read from a write.
      json: () =>
        daily
          ? supabase.rpc('citations_urls_daily_json', args)
          : supabase.rpc('citations_urls_json', args),
      page: (from, to) =>
        (daily ? supabase.rpc('citations_urls_daily', args) : supabase.rpc('citations_urls', args))
          .order('total_citations', { ascending: false })
          .order('url', { ascending: true })
          .range(from, to),
      maxRows: YOUTUBE_URL_LIMIT,
    }),
    daily
      ? supabase.rpc('citations_window_stats_daily', daily)
      : supabase.rpc('citations_window_stats', rawArgs!),
  ]);
  if (statsRes.error) throw new Error(statsRes.error.message);
  const stats = (statsRes.data as { results: number }[] | null)?.[0];

  const { videos, pages } = groupYoutubeUrls(
    urlRows.map((row) => ({
      url: row.url,
      title: citedTitle(row.url, row.title),
      totalCitations: Number(row.total_citations),
      resultsCiting: Number(row.results_citing),
      models: row.models ?? [],
    })),
  );
  const citations =
    videos.reduce((sum, v) => sum + v.citations, 0) +
    pages.reduce((sum, p) => sum + p.citations, 0);
  return { videos, pages, totals: { citations, results: Number(stats?.results ?? 0) } };
}

/** The prompts a video is cited on, under the tab's filters. */
export interface CitationYoutubePrompt {
  promptId: string;
  promptText: string;
  /** Answers to it citing the video. */
  answers: number;
}

/** The prompts listed under a video. */
const YOUTUBE_PROMPT_LIMIT = 10;

/**
 * Citations › YouTube: the prompts one video is cited on most (#3535), read
 * when its row is opened. The brand's stored YouTube addresses
 * (citation_url_candidates) are folded to their video id here, with the same
 * function the list uses, and the ones that show this video go to
 * citation_url_occurrences under the tab's filters. Both functions check the
 * brand is the member's; an id that matches nothing reads as no prompts.
 */
export async function getCitationYoutubePrompts(
  brandId: string,
  videoId: string,
  filters: CitationsFilters,
): Promise<CitationYoutubePrompt[]> {
  const supabase = await dbClient();

  interface CandidateRow {
    id: number;
    url: string;
  }
  const candidates = await Promise.all(
    YOUTUBE_DOMAINS.map((domain) =>
      readAllRpcRows<CandidateRow>((from, to) =>
        supabase
          .rpc('citation_url_candidates', { p_brand_id: brandId, p_domain: domain })
          .order('id', { ascending: true })
          .range(from, to),
      ),
    ),
  );
  const urlIds = candidates
    .flat()
    .filter((row) => youtubeVideoId(row.url) === videoId)
    .map((row) => row.id);
  if (urlIds.length === 0) return [];

  const args = {
    ...overviewArgs(brandId, filters, await resolveTopicPromptIds(supabase, filters)),
    p_url_ids: urlIds,
  };
  const occurrences = await readAllRpcRows<{
    result_id: string;
    prompt_id: string;
    prompt_text: string | null;
  }>((from, to) =>
    supabase
      .rpc('citation_url_occurrences', args)
      .order('result_id', { ascending: true })
      .range(from, to),
  );

  const prompts = new Map<string, CitationYoutubePrompt>();
  for (const row of occurrences) {
    if (!row.prompt_id) continue;
    const entry = prompts.get(row.prompt_id) ?? {
      promptId: row.prompt_id,
      promptText: row.prompt_text ?? '',
      answers: 0,
    };
    entry.answers += 1;
    prompts.set(row.prompt_id, entry);
  }
  return [...prompts.values()]
    .sort((a, b) => b.answers - a.answers || a.promptText.localeCompare(b.promptText))
    .slice(0, YOUTUBE_PROMPT_LIMIT);
}

// ─── Social (#3647) ───────────────────────────────────────────────────────────

/** The social addresses read for the view: past them the long tail is a cited-once post. */
const SOCIAL_URL_LIMIT = 3000;
/** Domains a channel map may carry: the page sends the ones it saw cited. */
const SOCIAL_DOMAIN_LIMIT = 500;
/** Days of each channel's trend line, and as many before them for its change. */
const SOCIAL_TREND_DAYS = 30;

/** A channel's (or community's) citations over the trend window. */
export interface CitationSocialTrend {
  /** Citations per day, oldest first, SOCIAL_TREND_DAYS of them. */
  days: number[];
  /** Citations over those days. */
  last: number;
  /** Citations over as many days before them. */
  previous: number;
}

/** Of the answers citing a channel, those naming the brand and each competitor. */
export interface CitationSocialShare {
  answers: number;
  brand: number;
  /** By competitor id. */
  competitors: Record<string, number>;
}

export interface CitationSocial {
  /** Cited posts across the channels, folded across their addresses, most cited first. */
  posts: SocialPost[];
  /** Cited pages without a post: profiles, companies, communities. */
  pages: SocialPage[];
  /** Per channel id; null before 00664 is applied. */
  trends: Record<string, CitationSocialTrend> | null;
  /**
   * Per channel id, over the range; null before 00664, or when a filter needs
   * the raw answers (a single prompt, the latest run with none recorded).
   */
  shares: Record<string, CitationSocialShare> | null;
  /** Per Reddit community, lowercased; null before 00664. */
  communityTrends: Record<string, CitationSocialTrend> | null;
  /** The brand's competitors, for the shares' names. */
  competitors: Array<{ id: string; name: string }>;
}

/** The channel map the page sends, kept to known channels and domain-shaped strings. */
function socialChannelMap(raw: unknown): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  if (!raw || typeof raw !== 'object') return map;
  let count = 0;
  for (const id of SOCIAL_CHANNEL_IDS) {
    const list = (raw as Record<string, unknown>)[id];
    if (!Array.isArray(list)) continue;
    const domains = [
      ...new Set(
        list
          .filter((d): d is string => typeof d === 'string')
          .map((d) => normalizeDomain(d))
          .filter((d) => /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(d)),
      ),
    ].slice(0, Math.max(0, SOCIAL_DOMAIN_LIMIT - count));
    count += domains.length;
    if (domains.length > 0) map[id] = domains;
  }
  return map;
}

/** The days of a trend window, ending dayTo, oldest first. */
function trendDays(dayTo: string, count: number): string[] {
  const end = new Date(`${dayTo}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - (count - 1 - i));
    return d.toISOString().slice(0, 10);
  });
}

/** Rows of one key's citations per day, folded to trend lines. */
function foldTrends(
  rows: Array<{ key: string; day: string; citations: number }>,
  days: string[],
): Record<string, CitationSocialTrend> {
  const index = new Map(days.map((day, i) => [day, i]));
  const series = new Map<string, number[]>();
  for (const row of rows) {
    const i = index.get(String(row.day).slice(0, 10));
    if (i === undefined || !row.key) continue;
    let list = series.get(row.key);
    if (!list) {
      list = days.map(() => 0);
      series.set(row.key, list);
    }
    list[i] += Number(row.citations) || 0;
  }
  const split = days.length - SOCIAL_TREND_DAYS;
  const out: Record<string, CitationSocialTrend> = {};
  for (const [key, list] of series) {
    const recent = list.slice(split);
    out[key] = {
      days: recent,
      last: recent.reduce((a, b) => a + b, 0),
      previous: list.slice(0, split).reduce((a, b) => a + b, 0),
    };
  }
  return out;
}

/**
 * Citations › Social (#3647): the posts and pages AI answers cite on the
 * social and community channels, under the tab's filters, each post folded
 * across its addresses; each channel's 30-day trend; and, over the range,
 * its answers naming the brand and each competitor. The page sends each
 * channel's cited domains (it classifies "Other communities"), so the URL
 * list's own functions are narrowed to them, and citation_social_channels_daily
 * (00664) reads the trends and shares from the daily rollups. Read from the
 * stored citations only, as the member; the functions check the brand is
 * theirs. No call to any social site and no model.
 */
export async function getCitationSocial(
  brandId: string,
  filters: CitationsFilters,
  channels: Record<string, string[]>,
): Promise<CitationSocial> {
  const supabase = await dbClient();
  const map = socialChannelMap(channels);
  const domains = Object.values(map).flat();
  const [window, { data: competitorRows }] = await Promise.all([
    rollupWindow(supabase, brandId, filters),
    supabase.from('competitors').select('id, name').eq('brand_id', brandId),
  ]);
  const competitors = ((competitorRows ?? []) as Array<{ id: string; name: string | null }>).map(
    (c) => ({ id: c.id, name: (c.name || '').trim() || 'Competitor' }),
  );
  if (domains.length === 0) {
    return { posts: [], pages: [], trends: {}, shares: {}, communityTrends: {}, competitors };
  }

  const rawArgs = window
    ? null
    : overviewArgs(brandId, filters, await resolveTopicPromptIds(supabase, filters));
  const daily = window ? dailyArgs(brandId, filters, window) : null;
  const args = { ...(daily ?? rawArgs!), p_limit: SOCIAL_URL_LIMIT, p_domains: domains };

  // The trend: the 30 days ending with the range (today for all time), and
  // the 30 before them for its change, under the platform, country and topic
  // filters, as Source classes' trend.
  const dayTo = window?.dayTo ?? new Date().toISOString().slice(0, 10);
  const days = trendDays(dayTo, SOCIAL_TREND_DAYS * 2);
  const reddit = map.reddit ?? null;

  const [urlRows, channelRes] = await Promise.all([
    readCitationList<UrlAggRow>({
      jsonFunction: daily ? 'citations_urls_daily_json' : 'citations_urls_json',
      // Literal names in each branch: the subscription guard's scan reads the
      // function name to tell a read from a write.
      json: () =>
        daily
          ? supabase.rpc('citations_urls_daily_json', args)
          : supabase.rpc('citations_urls_json', args),
      page: (from, to) =>
        (daily ? supabase.rpc('citations_urls_daily', args) : supabase.rpc('citations_urls', args))
          .order('total_citations', { ascending: false })
          .order('url', { ascending: true })
          .range(from, to),
      maxRows: SOCIAL_URL_LIMIT,
    }),
    supabase.rpc('citation_social_channels_daily', {
      p_brand_id: brandId,
      // Null reads every day: the function takes it, the generated types don't say so.
      p_day_from: (window?.dayFrom ?? null) as string,
      p_day_to: (window?.dayTo ?? null) as string,
      p_trend_from: days[0],
      p_trend_to: dayTo,
      p_channels: map,
      p_models: modelFilterList(filters.platforms) ?? undefined,
      p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
      p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
      p_reddit_domains: reddit ?? undefined,
    }),
  ]);

  const channelOf = new Map<string, string>();
  for (const [id, list] of Object.entries(map)) for (const d of list) channelOf.set(d, id);
  const { posts, pages } = groupSocialUrls(
    urlRows.map((row) => ({
      url: row.url,
      domain: normalizeDomain(row.domain || row.url),
      title: citedTitle(row.url, row.title),
      totalCitations: Number(row.total_citations),
      resultsCiting: Number(row.results_citing),
      models: row.models ?? [],
    })),
    (domain) => (channelOf.get(domain) as SocialChannelId | undefined) ?? null,
  );

  // Before 00664 the list stands alone: no trend, no shares.
  if (channelRes.error?.code === 'PGRST202') {
    return { posts, pages, trends: null, shares: null, communityTrends: null, competitors };
  }
  if (channelRes.error) throw new Error(channelRes.error.message);
  const read = (channelRes.data ?? {}) as {
    days?: Array<{ channel: string; day: string; citations: number }>;
    answers?: Array<{ channel: string; answers: number }>;
    brand?: Array<{ channel: string; answers: number }>;
    competitors?: Array<{ channel: string; competitor_id: string; answers: number }>;
    community_days?: Array<{ community: string; day: string; citations: number }>;
  };

  const trends = foldTrends(
    (read.days ?? []).map((r) => ({ key: r.channel, day: r.day, citations: r.citations })),
    days,
  );
  const communityTrends = foldTrends(
    (read.community_days ?? []).map((r) => ({
      key: r.community,
      day: r.day,
      citations: r.citations,
    })),
    days,
  );
  // The rollups keep whole days: a range they can't answer (a single prompt)
  // has no shares rather than the wrong ones.
  let shares: Record<string, CitationSocialShare> | null = null;
  if (window) {
    shares = {};
    const share = (id: string) => (shares![id] ??= { answers: 0, brand: 0, competitors: {} });
    for (const r of read.answers ?? []) share(r.channel).answers += Number(r.answers) || 0;
    for (const r of read.brand ?? []) share(r.channel).brand += Number(r.answers) || 0;
    const known = new Set(competitors.map((c) => c.id));
    for (const r of read.competitors ?? []) {
      if (!known.has(r.competitor_id)) continue;
      const entry = share(r.channel);
      entry.competitors[r.competitor_id] =
        (entry.competitors[r.competitor_id] ?? 0) + (Number(r.answers) || 0);
    }
  }
  return { posts, pages, trends, shares, communityTrends, competitors };
}

/** The prompts a social post is cited on, under the tab's filters. */
export interface CitationSocialPrompt {
  promptId: string;
  promptText: string;
  /** Answers to it citing the post. */
  answers: number;
  /** Of those, the answers that name the brand. */
  named: number;
  /** The platforms (models) of those answers. */
  models: string[];
}

/** The prompts listed under a post, and the addresses a post may carry. */
const SOCIAL_PROMPT_LIMIT = 10;
const SOCIAL_POST_URL_LIMIT = 50;

/**
 * Citations › Social: the prompts one post is cited on most (#3647), read
 * when its row is opened. The page sends the post's stored addresses; the
 * brand's stored addresses on their domains (citation_url_candidates) are
 * matched against them, and the ones found go to citation_url_occurrences
 * under the tab's filters. Both functions check the brand is the member's;
 * an address the brand never cited reads as no prompts.
 */
export async function getCitationSocialPrompts(
  brandId: string,
  urls: string[],
  filters: CitationsFilters,
): Promise<CitationSocialPrompt[]> {
  const wanted = new Set(
    (Array.isArray(urls) ? urls : [])
      .filter((u): u is string => typeof u === 'string')
      .slice(0, SOCIAL_POST_URL_LIMIT),
  );
  const domains = [...new Set([...wanted].map((u) => normalizeDomain(u)).filter(Boolean))];
  if (domains.length === 0) return [];
  const supabase = await dbClient();

  const candidates = await Promise.all(
    domains.map((domain) =>
      readAllRpcRows<{ id: number; url: string }>((from, to) =>
        supabase
          .rpc('citation_url_candidates', { p_brand_id: brandId, p_domain: domain })
          .order('id', { ascending: true })
          .range(from, to),
      ),
    ),
  );
  const urlIds = candidates
    .flat()
    .filter((row) => wanted.has(row.url))
    .map((row) => row.id);
  if (urlIds.length === 0) return [];

  const args = {
    ...overviewArgs(brandId, filters, await resolveTopicPromptIds(supabase, filters)),
    p_url_ids: urlIds,
  };
  const occurrences = await readAllRpcRows<{
    result_id: string;
    prompt_id: string;
    prompt_text: string | null;
    platform: string | null;
    model_used: string | null;
    brand_mentioned: boolean | null;
  }>((from, to) =>
    supabase
      .rpc('citation_url_occurrences', args)
      .order('result_id', { ascending: true })
      .range(from, to),
  );

  const prompts = new Map<string, CitationSocialPrompt & { seen: Set<string> }>();
  for (const row of occurrences) {
    if (!row.prompt_id) continue;
    let entry = prompts.get(row.prompt_id);
    if (!entry) {
      entry = {
        promptId: row.prompt_id,
        promptText: row.prompt_text ?? '',
        answers: 0,
        named: 0,
        models: [],
        seen: new Set(),
      };
      prompts.set(row.prompt_id, entry);
    }
    // One answer citing two of the post's addresses is one answer.
    if (entry.seen.has(row.result_id)) continue;
    entry.seen.add(row.result_id);
    entry.answers += 1;
    if (row.brand_mentioned) entry.named += 1;
    const model = row.model_used || row.platform;
    if (model && !entry.models.includes(model)) entry.models.push(model);
  }
  return [...prompts.values()]
    .map((entry) => ({
      promptId: entry.promptId,
      promptText: entry.promptText,
      answers: entry.answers,
      named: entry.named,
      models: entry.models.sort(),
    }))
    .sort((a, b) => b.answers - a.answers || a.promptText.localeCompare(b.promptText))
    .slice(0, SOCIAL_PROMPT_LIMIT);
}

/** One Reddit community's answers naming the brand and each competitor. */
export interface CitationRedditCommunity {
  /** Lowercased, as `/r/<name>` writes it. */
  name: string;
  answers: number;
  brand: number;
  /** By competitor id. */
  competitors: Record<string, number>;
}

/**
 * Citations › Social › Reddit communities (#3647): per community, the
 * answers of the range citing it, and those naming the brand and each
 * competitor, read when the Communities view opens. The page sends Reddit's
 * cited domains; citation_reddit_communities (00664) reads the answers, as
 * the member (it checks the brand is theirs). Null before 00664 is applied.
 */
export async function getCitationRedditCommunities(
  brandId: string,
  filters: CitationsFilters,
  domains: string[],
): Promise<CitationRedditCommunity[] | null> {
  const list = socialChannelMap({ reddit: domains }).reddit ?? [];
  if (list.length === 0) return [];
  const supabase = await dbClient();
  const { data, error } = await supabase.rpc('citation_reddit_communities', {
    ...overviewArgs(brandId, filters, await resolveTopicPromptIds(supabase, filters)),
    p_domains: list,
  });
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  return (
    (data ?? []) as Array<{
      community: string;
      answers: number;
      brand: number;
      competitors: Record<string, number> | null;
    }>
  ).map((row) => ({
    name: row.community,
    answers: Number(row.answers) || 0,
    brand: Number(row.brand) || 0,
    competitors: Object.fromEntries(
      Object.entries(row.competitors ?? {}).map(([id, n]) => [id, Number(n) || 0]),
    ),
  }));
}

// ─── Citation decay (#3648) ───────────────────────────────────────────────────

/** Who a decaying page belongs to. */
export type CitationDecayOwner = 'you' | 'competitor' | 'other';

export interface CitationDecayPage extends DecayResult {
  url: string;
  /** The stored addresses counted as this page, for its details. */
  urlIds: number[];
  domain: string;
  title: string | null;
  owner: CitationDecayOwner;
  /** The competitor's name, for owner 'competitor'. */
  competitor: string | null;
  /** Daily citations over the last 30 days of the period; null where no run. */
  daily: (number | null)[];
  /** The peak day's index in `daily`, or -1 when it is older. */
  peakIndex: number;
}

export interface CitationDecay {
  /**
   * 'ok', or why the rule can't judge: a single-prompt filter (the daily
   * rollups carry no prompt) or too few tracking days.
   */
  status: 'ok' | 'promptFilter' | 'notEnoughDays';
  window: DecayWindow;
  pages: CitationDecayPage[];
  totals: {
    pages: number;
    yours: number;
    /** Citations a week fewer than at each page's peak, summed. */
    lostPerWeek: number;
  };
}

/** Pages read for the rule: past them a page never had 5 citations to lose. */
const DECAY_URL_LIMIT = 1000;

/**
 * Who a domain belongs to, for Decay's badges: the brand, a tracked (or
 * merged) competitor, with its name, or anyone else.
 */
async function decayOwnership(
  supabase: Awaited<ReturnType<typeof dbClient>>,
  brandId: string,
): Promise<(domain: string) => { owner: CitationDecayOwner; competitor: string | null }> {
  const [{ data: brandDomainRows }, { data: competitorRows }, merged] = await Promise.all([
    supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
    supabase.from('competitors').select('name, domain').eq('brand_id', brandId),
    mergedCompetitorDomains(supabase, brandId),
  ]);
  const brandDomains = (brandDomainRows ?? [])
    .map((r) => normalizeDomain((r as { domain: string }).domain))
    .filter(Boolean);
  const competitors = ((competitorRows ?? []) as { name: string | null; domain: string | null }[])
    .map((c) => ({ name: (c.name || '').trim() || null, domain: normalizeDomain(c.domain) }))
    .filter((c) => c.domain);
  const classifyCtx = {
    brandDomains,
    competitorDomains: [...competitors.map((c) => c.domain), ...merged.map(normalizeDomain)].filter(
      Boolean,
    ),
  };
  return (domain) => {
    const category = classifyDomain(domain, classifyCtx);
    const owner: CitationDecayOwner =
      category === 'you' ? 'you' : category === 'competitor' ? 'competitor' : 'other';
    const competitor =
      owner === 'competitor'
        ? (competitors.find((c) => domain === c.domain || domain.endsWith(`.${c.domain}`))?.name ??
          null)
        : null;
    return { owner, competitor };
  };
}

/**
 * Citations › Decay (#3648): the cited pages whose citations fell over the
 * period, with the day they peaked, the last day they were cited and how fast
 * they declined. The daily rollups are read through citation_url_decay
 * (00667), as the member: the function checks the brand is theirs. The rule
 * (lib/citations/decay.ts) runs here. No fetching and no model.
 */
export async function getCitationDecay(
  brandId: string,
  filters: CitationsFilters,
): Promise<CitationDecay> {
  const window = decayDayWindow(filters);
  const empty = (status: CitationDecay['status']): CitationDecay => ({
    status,
    window,
    pages: [],
    totals: { pages: 0, yours: 0, lostPerWeek: 0 },
  });
  if (filters.promptIds && filters.promptIds.length > 0) return empty('promptFilter');

  const supabase = await dbClient();
  const [ownerOf, decayRes] = await Promise.all([
    decayOwnership(supabase, brandId),
    supabase.rpc('citation_url_decay', {
      p_brand_id: brandId,
      p_day_from: window.dayFrom,
      p_day_to: window.dayTo,
      p_models: modelFilterList(filters.platforms) ?? undefined,
      p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
      p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
      p_limit: DECAY_URL_LIMIT,
    }),
  ]);
  if (decayRes.error) throw new Error(decayRes.error.message);
  const data = (decayRes.data ?? { days: [], urls: [] }) as unknown as {
    days: DecayDay[];
    urls: {
      url: string;
      url_ids?: number[];
      domain: string;
      title: string | null;
      days: string[];
      counts: number[];
      /** At each platform's level of the latest 7 tracking days (00784). */
      levels?: number[];
    }[];
  };

  const days = fillDays(window.dayFrom, window.dayTo, data.days ?? []);
  if (!hasEnoughTrackingDays(days)) return empty('notEnoughDays');

  const pages: CitationDecayPage[] = [];
  for (const row of data.urls ?? []) {
    const cited = new Map(row.days.map((day, i) => [day, Number(row.counts[i] ?? 0)]));
    const levels = row.levels
      ? new Map(row.days.map((day, i) => [day, Number(row.levels?.[i] ?? 0)]))
      : cited;
    const decay = pageDecay(days, cited, levels);
    if (!decay) continue;
    const domain = normalizeDomain(row.domain);
    pages.push({
      ...decay,
      url: row.url,
      urlIds: row.url_ids ?? [],
      domain,
      title: citedTitle(row.url, row.title),
      ...ownerOf(domain),
      daily: dailySeries(days, cited),
      peakIndex: days.slice(-30).findIndex((d) => d.day === decay.peakDay),
    });
  }
  pages.sort(compareDecay);

  return {
    status: 'ok',
    window,
    pages,
    totals: {
      pages: pages.length,
      yours: pages.filter((p) => p.owner === 'you').length,
      lostPerWeek: pages.reduce((sum, p) => sum + p.peakCitations - p.nowCitations, 0),
    },
  };
}

/** A page cited instead, in Decay's drawer. */
export interface CitationDecayInstead {
  url: string;
  domain: string;
  title: string | null;
  citations: number;
  owner: CitationDecayOwner;
  competitor: string | null;
}

/** One prompt on one platform in Decay's drawer. */
export interface CitationDecayPair {
  promptId: string;
  promptText: string;
  /** The model the answers were stored under (prompt_results.model_used). */
  model: string;
  /** The page's citations there before its latest 7 days, and in them. */
  before: number;
  now: number;
  lastCited: string;
  /** Where it is no longer cited: the answers since its last citation and the
   *  3 pages they cite most (empty: they cite nothing). Null while still cited. */
  answersSince: number | null;
  instead: CitationDecayInstead[];
}

export interface CitationDecayDetail {
  pairs: CitationDecayPair[];
  prompts: number;
  platforms: number;
  /** Pairs on which the page is still cited in its latest 7 days. */
  stillCited: number;
}

/**
 * Decay's drawer (#3648): for one page, on which prompts and platforms
 * answers stopped citing it, the last day each did and the pages those
 * answers cite now. Read through citation_url_decay_detail (00668) as the
 * member, over the window the list used; the function checks the brand is
 * theirs. `urlIds` are the page's addresses as the list named them; without
 * them the function looks them up, which is slow on a large brand. Only
 * stored citations: no fetching and no model.
 */
export async function getCitationDecayDetail(
  brandId: string,
  url: string,
  filters: CitationsFilters,
  urlIds: number[] = [],
): Promise<CitationDecayDetail> {
  if (typeof url !== 'string' || !url)
    return { pairs: [], prompts: 0, platforms: 0, stillCited: 0 };
  const window = decayDayWindow(filters);
  const ids = (Array.isArray(urlIds) ? urlIds : []).filter((id) => Number.isSafeInteger(id));
  const supabase = await dbClient();
  const [ownerOf, res] = await Promise.all([
    decayOwnership(supabase, brandId),
    supabase.rpc('citation_url_decay_detail', {
      p_brand_id: brandId,
      p_url: url,
      p_day_from: window.dayFrom,
      p_day_to: window.dayTo,
      p_models: modelFilterList(filters.platforms) ?? undefined,
      p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
      p_prompt_ids:
        filters.promptIds && filters.promptIds.length > 0 ? filters.promptIds : undefined,
      p_recent_days: DECAY_WINDOW_DAYS,
      p_url_ids: ids.length > 0 ? ids.slice(0, 500) : undefined,
    }),
  ]);
  if (res.error) throw new Error(res.error.message);
  const data = (res.data ?? { pairs: [], replacements: [] }) as unknown as {
    pairs: {
      prompt_id: string;
      prompt_text: string | null;
      model: string | null;
      citations: number;
      recent: number;
      last_cited: string;
    }[];
    replacements: {
      prompt_id: string;
      model: string | null;
      answers: number;
      urls: { url: string; domain: string | null; title: string | null; citations: number }[];
    }[];
  };

  const pairKey = (promptId: string, model: string | null) => `${promptId}|${model ?? ''}`;
  const replacements = new Map(
    (data.replacements ?? []).map((r) => [pairKey(r.prompt_id, r.model), r]),
  );
  const pairs: CitationDecayPair[] = (data.pairs ?? []).map((p) => {
    const replaced = p.recent > 0 ? undefined : replacements.get(pairKey(p.prompt_id, p.model));
    return {
      promptId: p.prompt_id,
      promptText: p.prompt_text ?? '',
      model: p.model ?? '',
      before: p.citations - p.recent,
      now: p.recent,
      lastCited: p.last_cited,
      answersSince: p.recent > 0 ? null : (replaced?.answers ?? 0),
      instead: (replaced?.urls ?? []).map((u) => {
        const domain = normalizeDomain(u.domain ?? extractHostname(u.url) ?? '');
        return {
          url: u.url,
          domain,
          title: citedTitle(u.url, u.title),
          citations: u.citations,
          ...ownerOf(domain),
        };
      }),
    };
  });

  return {
    pairs,
    prompts: new Set(pairs.map((p) => p.promptId)).size,
    platforms: new Set(pairs.map((p) => p.model)).size,
    stillCited: pairs.filter((p) => p.now > 0).length,
  };
}

// ─── Citation rise ────────────────────────────────────────────────────────────

export interface CitationRisePage extends RiseResult {
  url: string;
  /** The stored addresses counted as this page, for its details. */
  urlIds: number[];
  domain: string;
  title: string | null;
  owner: CitationDecayOwner;
  /** The competitor's name, for owner 'competitor'. */
  competitor: string | null;
  /** Daily citations over the last 30 days of the period; null where no run. */
  daily: (number | null)[];
  /** Where in `daily` the latest week starts. */
  nowIndex: number;
}

export interface CitationRise {
  /** As in CitationDecay. */
  status: CitationDecay['status'];
  window: DecayWindow;
  /** The two weeks compared; null without enough tracking days. */
  weeks: { prevFrom: string; nowFrom: string } | null;
  pages: CitationRisePage[];
  totals: { pages: number; yours: number };
}

/**
 * Citations › Change › Rising: the pages cited at least twice as much in the
 * latest 7 tracking days as in the 7 before, over the prompts asked in both.
 * Read through citation_url_rise (00783), as the member: the function checks
 * the brand is theirs. The rule (lib/citations/rise.ts) runs here. No fetching
 * and no model.
 */
export async function getCitationRise(
  brandId: string,
  filters: CitationsFilters,
): Promise<CitationRise> {
  const window = decayDayWindow(filters);
  const empty = (status: CitationRise['status']): CitationRise => ({
    status,
    window,
    weeks: null,
    pages: [],
    totals: { pages: 0, yours: 0 },
  });
  if (filters.promptIds && filters.promptIds.length > 0) return empty('promptFilter');

  const supabase = await dbClient();
  const [ownerOf, res] = await Promise.all([
    decayOwnership(supabase, brandId),
    supabase.rpc('citation_url_rise', {
      p_brand_id: brandId,
      p_day_from: window.dayFrom,
      p_day_to: window.dayTo,
      p_models: modelFilterList(filters.platforms) ?? undefined,
      p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
      p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
      p_min_citations: DECAY_MIN_PEAK_CITATIONS,
      p_limit: DECAY_URL_LIMIT,
    }),
  ]);
  if (res.error) throw new Error(res.error.message);
  const data = res.data as unknown as {
    days: DecayDay[];
    prev_from: string | null;
    now_from: string | null;
    urls: {
      url: string;
      url_ids: number[];
      domain: string;
      title: string | null;
      days: string[];
      counts: number[];
      level: number;
    }[];
  } | null;
  if (!data?.prev_from || !data.now_from) return empty('notEnoughDays');

  const weeks = { prevFrom: data.prev_from, nowFrom: data.now_from };
  const days = fillDays(window.dayFrom, window.dayTo, data.days ?? []);
  const tracked = days.filter((d) => d.answers > 0).map((d) => d.day);
  const nowIndex = days.slice(-30).findIndex((d) => d.day >= weeks.nowFrom);

  const pages: CitationRisePage[] = [];
  for (const row of data.urls ?? []) {
    const cited = new Map(row.days.map((day, i) => [day, Number(row.counts[i] ?? 0)]));
    const rise = pageRise(tracked, cited, weeks, Number(row.level));
    if (!rise) continue;
    const domain = normalizeDomain(row.domain);
    pages.push({
      ...rise,
      url: row.url,
      urlIds: row.url_ids ?? [],
      domain,
      title: citedTitle(row.url, row.title),
      ...ownerOf(domain),
      daily: dailySeries(days, cited),
      nowIndex,
    });
  }
  pages.sort((a, b) => b.now - b.prev - (a.now - a.prev));

  return {
    status: 'ok',
    window,
    weeks,
    pages,
    totals: { pages: pages.length, yours: pages.filter((p) => p.owner === 'you').length },
  };
}

/** One prompt on one platform in a rising page's drawer. */
export interface CitationRisePair {
  promptId: string;
  promptText: string;
  /** The model the answers were stored under (prompt_results.model_used). */
  model: string;
  prev: number;
  now: number;
}

export interface CitationRiseDetail {
  /** The most citations gained first. */
  pairs: CitationRisePair[];
  /** Prompts and platforms citing the page in the latest week. */
  prompts: number;
  platforms: number;
}

/**
 * A rising page's drawer: its citations per prompt and platform in the two
 * weeks the list compared (`weeks`), over the same prompts. Read through
 * citation_url_rise_detail (00782) as the member; the function checks the
 * brand is theirs.
 */
export async function getCitationRiseDetail(
  brandId: string,
  urlIds: number[],
  weeks: { prevFrom: string; nowFrom: string },
  filters: CitationsFilters,
): Promise<CitationRiseDetail> {
  const ids = (Array.isArray(urlIds) ? urlIds : []).filter((id) => Number.isSafeInteger(id));
  const isDay = (day: unknown) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);
  if (ids.length === 0 || !isDay(weeks?.prevFrom) || !isDay(weeks?.nowFrom)) {
    return { pairs: [], prompts: 0, platforms: 0 };
  }
  const supabase = await dbClient();
  const res = await supabase.rpc('citation_url_rise_detail', {
    p_brand_id: brandId,
    p_url_ids: ids.slice(0, 500),
    p_prev_from: weeks.prevFrom,
    p_now_from: weeks.nowFrom,
    p_day_to: decayDayWindow(filters).dayTo,
    p_models: modelFilterList(filters.platforms) ?? undefined,
    p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
    p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
  });
  if (res.error) throw new Error(res.error.message);
  const rows = (res.data ?? []) as unknown as {
    prompt_id: string;
    prompt_text: string | null;
    model: string | null;
    prev: number;
    now: number;
  }[];
  const pairs = rows.map((r) => ({
    promptId: r.prompt_id,
    promptText: r.prompt_text ?? '',
    model: r.model ?? '',
    prev: r.prev,
    now: r.now,
  }));
  const citing = pairs.filter((p) => p.now > 0);
  return {
    pairs,
    prompts: new Set(citing.map((p) => p.promptId)).size,
    platforms: new Set(citing.map((p) => p.model)).size,
  };
}

// ─── Google vs AI (#3481) ─────────────────────────────────────────────────────

export interface CitationGoogleVsAi {
  /**
   * 'ok', or why there is nothing to compare: no Search Console property
   * mapped to the brand, no page data from it yet, or a single-prompt filter
   * (the daily rollups carry no prompt).
   */
  status: 'ok' | 'notConnected' | 'notSynced' | 'promptFilter';
  /** The 28 days compared, ending on Search Console's latest day; null without data. */
  window: { dayFrom: string; dayTo: string } | null;
  /** The pages strong on at least one side, in the default order. */
  pages: GoogleVsAiPage[];
  totals: GoogleVsAiTotals;
}

/**
 * Citations › Google vs AI (#3481): each of the brand's pages with its Google
 * position and clicks from Search Console and its citations in tracked AI
 * answers over the same 28 days, labelled Strong on both, Google only or AI
 * only. Read through citation_google_vs_ai (00686) as the member: the
 * function checks the brand is theirs. The page's platform, country and topic
 * filters narrow the citations; its date range doesn't apply. No fetching and
 * no model.
 */
export async function getCitationGoogleVsAi(
  brandId: string,
  filters: CitationsFilters,
): Promise<CitationGoogleVsAi> {
  const empty = (
    status: CitationGoogleVsAi['status'],
    window: CitationGoogleVsAi['window'] = null,
  ): CitationGoogleVsAi => ({
    status,
    window,
    pages: [],
    totals: googleVsAiTotals([]),
  });

  const supabase = await dbClient();
  const { data, error } = await supabase.rpc('citation_google_vs_ai', {
    p_brand_id: brandId,
    p_models: modelFilterList(filters.platforms) ?? undefined,
    p_regions: filters.regions && filters.regions.length > 0 ? filters.regions : undefined,
    p_topic_ids: filters.topicIds && filters.topicIds.length > 0 ? filters.topicIds : undefined,
  });
  if (error) throw new Error(error.message);
  const read = (data ?? null) as {
    connected: boolean;
    dayFrom: string | null;
    dayTo: string | null;
    google: GoogleVsAiGoogleRow[];
    cited: GoogleVsAiCitedRow[];
  } | null;

  if (!read?.connected) return empty('notConnected');
  if (!read.dayFrom || !read.dayTo) return empty('notSynced');
  const window = { dayFrom: read.dayFrom, dayTo: read.dayTo };
  if (filters.promptIds && filters.promptIds.length > 0) return empty('promptFilter', window);

  const all = mergeGoogleVsAi(read.google ?? [], read.cited ?? []);
  return {
    status: 'ok',
    window,
    pages: all.filter((p) => p.label !== 'neither').sort(compareGoogleVsAi),
    totals: googleVsAiTotals(all),
  };
}

// ─── Existence check (#485) ───────────────────────────────────────────────────

/**
 * Unfiltered existence check — does this brand have any cited answer at all,
 * ignoring the page's date and filter selection? Lets the Citations page
 * distinguish "no data in this window" from "no data at all".
 *
 * Deliberately not a count (#706). `citations <> '[]'` can't use an index, so
 * an exact count made Postgres read and detoast every citation payload the
 * brand has ever produced — ~1.8s and 780 MB of buffers on a large brand with
 * a warm cache, and past the 8s statement timeout once the nightly run had
 * churned the cache, which failed the whole page load. Only the yes/no answer
 * was ever used. Stopping at the first match answers it in ~0.1ms.
 *
 * The ordering is load-bearing: without it the planner picks a sequential scan
 * over the entire table, which is unbounded for a brand whose answers never
 * cite anything. Ordering by created_at keeps the scan on this brand's rows
 * via idx_prompt_results_brand_created.
 *
 * Note that prompt_results.citation_count is NOT a substitute for the
 * `citations <> '[]'` predicate — it counts something narrower, and disagrees
 * on the overwhelming majority of rows.
 */
export async function brandHasCitations(brandId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('prompt_results')
    .select('id')
    .eq('brand_id', brandId)
    .neq('platform', 'chatgpt-shopping')
    .neq('citations', '[]')
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

// ─── Per-URL detail (#535) ────────────────────────────────────────────────────

/** One answer citing the URL, for the detail page's "Cited in" list. */
export interface CitationUrlOccurrence {
  resultId: string;
  promptId: string;
  promptText: string;
  platform: string | null;
  modelUsed: string | null;
  region: string | null;
  createdAt: string;
  sentiment: string | null;
  /** Whether the brand was mentioned in the same answer. */
  brandMentioned: boolean;
  /** How many times this URL was cited within this one answer. */
  citationsInAnswer: number;
  /** 1-based order of the URL's first citation in the answer (by start index). */
  rank: number;
  /** Total citations in the answer (the rank's denominator). */
  totalSources: number;
}

/** Prompts that trigger this citation, grouped with counts. */
export interface CitationUrlPromptGroup {
  promptId: string;
  promptText: string;
  answers: number;
  citations: number;
  lastSeen: string;
}

export interface CitationUrlTargetingPrompt {
  promptId: string;
  promptText: string;
  label: string | null;
  citedCount: number;
}

export interface CitationUrlDetail {
  /** The normalized URL the page is keyed by. */
  url: string;
  domain: string;
  category: SourceCategory;
  title: string;
  articleType: string | null;
  totals: {
    citations: number;
    answers: number;
    prompts: number;
    models: string[];
    firstSeen: string | null;
    lastSeen: string | null;
  };
  /** Newest first. */
  occurrences: CitationUrlOccurrence[];
  promptGroups: CitationUrlPromptGroup[];
  /** Present only when the URL is on one of the brand's own domains. */
  owned: {
    targetingPrompts: CitationUrlTargetingPrompt[];
    traffic: { totalVisits: number; byPlatform: { platform: string; visits: number }[] };
  } | null;
}

/** Escape `\`, `%` and `_` for a PostgREST ilike pattern (mirrors traffic.ts). */
function escapeIlike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const URL_DETAIL_TRAFFIC_MAX_ROWS = 5000;

/**
 * Everything the per-URL citation detail page needs (#535), read from the
 * citation rows (#732) plus, for brand-owned URLs, the targeting and traffic
 * bridges. Uses the same filters as getCitationsOverview so the counts here
 * agree with the overview tables for the same URL, window and filters.
 *
 * Two calls rather than one because the URL identity this page groups by is
 * `normalizeCitationUrl`, which lives in TypeScript: SQL narrows to the
 * target's domain, the match itself happens here with the same function that
 * renders the result, and only the ids it accepted go back for the
 * occurrences. Reimplementing those rules in SQL would be a second definition
 * of the same identity, free to drift from this one.
 */
export async function getCitationUrlDetail(
  brandId: string,
  rawUrl: string,
  filters: CitationsFilters,
): Promise<CitationUrlDetail> {
  const supabase = await createClient();
  const targetUrl = normalizeCitationUrl(rawUrl);
  const targetHost = extractHostname(targetUrl) ?? '';
  const targetMatchKey = citationUrlMatchKey(targetUrl);

  // Brand + competitor domains → category (same context as the overview).
  const [{ data: brandDomainRows }, { data: competitorRows }] = await Promise.all([
    supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
    // With the merged ones' (00543): the kept competitor's sites too.
    competitorDomainRows(supabase, brandId),
  ]);
  const brandDomains = (brandDomainRows ?? [])
    .map((r) => normalizeDomain((r as { domain: string }).domain))
    .filter(Boolean);
  const competitorDomains = (competitorRows ?? [])
    .map((r) => normalizeDomain((r as { domain: string }).domain))
    .filter(Boolean);
  const category = targetHost
    ? classifyDomain(targetHost, { brandDomains, competitorDomains })
    : 'other';

  interface CandidateRow {
    id: number;
    url: string;
    title: string | null;
  }

  interface OccurrenceRow {
    result_id: string;
    prompt_id: string;
    prompt_text: string | null;
    platform: string | null;
    model_used: string | null;
    region: string | null;
    created_at: string;
    sentiment: string | null;
    brand_mentioned: boolean;
    citations_in_answer: number;
    rank: number;
    total_sources: number;
  }

  // Every URL the brand has cited on this host, folded through the page's own
  // normalization. One target usually covers several stored URLs: query
  // strings and a trailing slash are not part of the identity here.
  const { data: candidateRows, error: candidateErr } = await supabase.rpc(
    'citation_url_candidates',
    { p_brand_id: brandId, p_domain: targetHost },
  );
  if (candidateErr) throw new Error(candidateErr.message);

  const urlIds: number[] = [];
  let title = '';
  // By id, so the title is the one recorded the first time the URL was seen
  // rather than whichever row the database happened to return first.
  for (const row of ((candidateRows ?? []) as CandidateRow[]).slice().sort((a, b) => a.id - b.id)) {
    if (normalizeCitationUrl(row.url) !== targetUrl) continue;
    urlIds.push(row.id);
    title ||= citedTitle(row.url, row.title);
  }

  const topicPromptIds = await resolveTopicPromptIds(supabase, filters);
  let occurrenceRows: OccurrenceRow[] = [];
  if (urlIds.length > 0) {
    const { data, error } = await supabase.rpc('citation_url_occurrences', {
      ...overviewArgs(brandId, filters, topicPromptIds),
      p_url_ids: urlIds,
    });
    if (error) throw new Error(error.message);
    occurrenceRows = (data ?? []) as OccurrenceRow[];
  }

  const models = new Set<string>();
  let totalCitations = 0;
  let firstSeen: string | null = null;
  let lastSeen: string | null = null;

  const withText: CitationUrlOccurrence[] = occurrenceRows.map((row) => {
    totalCitations += row.citations_in_answer;
    const modelKey = row.model_used || row.platform || '';
    if (modelKey) models.add(modelKey);
    if (!firstSeen || row.created_at < firstSeen) firstSeen = row.created_at;
    if (!lastSeen || row.created_at > lastSeen) lastSeen = row.created_at;

    return {
      resultId: row.result_id,
      promptId: row.prompt_id,
      promptText: row.prompt_text ?? '(deleted prompt)',
      platform: row.platform,
      modelUsed: row.model_used,
      region: row.region,
      createdAt: row.created_at,
      sentiment: row.sentiment,
      brandMentioned: row.brand_mentioned,
      citationsInAnswer: row.citations_in_answer,
      rank: row.rank,
      totalSources: row.total_sources,
    };
  });

  const promptIds = Array.from(new Set(withText.map((o) => o.promptId)));

  // Prompts breakdown — the queries this page is winning.
  const groupMap = new Map<string, CitationUrlPromptGroup>();
  for (const o of withText) {
    const existing = groupMap.get(o.promptId) ?? {
      promptId: o.promptId,
      promptText: o.promptText,
      answers: 0,
      citations: 0,
      lastSeen: o.createdAt,
    };
    existing.answers += 1;
    existing.citations += o.citationsInAnswer;
    if (o.createdAt > existing.lastSeen) existing.lastSeen = o.createdAt;
    groupMap.set(o.promptId, existing);
  }
  const promptGroups = Array.from(groupMap.values()).sort(
    (a, b) => b.citations - a.citations || b.answers - a.answers,
  );

  // Owned-URL bridges: targeting + AI-referred traffic, brand-domain URLs only.
  let owned: CitationUrlDetail['owned'] = null;
  if (category === 'you' && targetMatchKey) {
    const { from, to } = resolveDateRange(filters);
    const expandedTo = expandDateToEndOfDay(to);

    // (a) Prompts targeting this URL, via the workflow's prompt_target_urls.
    // Scoped to the brand through the prompts → prompt_sets join; matched with
    // the same loose key the cited-stats pipeline uses.
    const targetingPromise = supabase
      .from('prompt_target_urls')
      .select(
        'prompt_id, url, label, cited_count, prompts!inner(text, prompt_sets!inner(brand_id))',
      )
      .eq('prompts.prompt_sets.brand_id', brandId);

    // (b) AI-referred visits that landed on this page: the rows that start a
    // visit (00172), so a reload isn't another visit. The ilike narrows
    // server-side; the exact match happens on the loose key below.
    const pathForSearch = (() => {
      try {
        return new URL(targetUrl).pathname.replace(/\/+$/, '');
      } catch {
        return '';
      }
    })();
    let trafficQuery = supabase
      .from('ai_traffic_logs')
      .select('url, source_platform, created_at')
      .eq('brand_id', brandId)
      .is('visit_of', null)
      .order('created_at', { ascending: false })
      .range(0, URL_DETAIL_TRAFFIC_MAX_ROWS - 1);
    if (pathForSearch) trafficQuery = trafficQuery.ilike('url', `%${escapeIlike(pathForSearch)}%`);
    if (from) trafficQuery = trafficQuery.gte('created_at', from);
    if (expandedTo) trafficQuery = trafficQuery.lte('created_at', expandedTo);

    const [targetingRes, trafficRes] = await Promise.all([targetingPromise, trafficQuery]);
    if (targetingRes.error) throw new Error(targetingRes.error.message);
    if (trafficRes.error) throw new Error(trafficRes.error.message);

    interface TargetRow {
      prompt_id: string;
      url: string;
      label: string | null;
      cited_count: number;
      prompts: { text: string } | { text: string }[];
    }
    const targetingPrompts: CitationUrlTargetingPrompt[] = [];
    for (const row of (targetingRes.data ?? []) as unknown as TargetRow[]) {
      if (citationUrlMatchKey(row.url) !== targetMatchKey) continue;
      const prompt = Array.isArray(row.prompts) ? row.prompts[0] : row.prompts;
      targetingPrompts.push({
        promptId: row.prompt_id,
        promptText: prompt?.text ?? '(deleted prompt)',
        label: row.label,
        citedCount: row.cited_count,
      });
    }
    targetingPrompts.sort((a, b) => b.citedCount - a.citedCount);

    const visitsByPlatform = new Map<string, number>();
    let totalVisits = 0;
    for (const row of (trafficRes.data ?? []) as {
      url: string;
      source_platform: string | null;
    }[]) {
      if (citationUrlMatchKey(row.url) !== targetMatchKey) continue;
      totalVisits += 1;
      const platform = row.source_platform || 'unknown';
      visitsByPlatform.set(platform, (visitsByPlatform.get(platform) ?? 0) + 1);
    }
    const byPlatform = Array.from(visitsByPlatform.entries())
      .map(([platform, visits]) => ({ platform, visits }))
      .sort((a, b) => b.visits - a.visits);

    owned = { targetingPrompts, traffic: { totalVisits, byPlatform } };
  }

  return {
    url: targetUrl,
    domain: targetHost,
    category,
    title,
    articleType: classifyArticleType(targetUrl, title) ?? null,
    totals: {
      citations: totalCitations,
      answers: withText.length,
      prompts: promptIds.length,
      models: Array.from(models).sort(),
      firstSeen,
      lastSeen,
    },
    occurrences: withText,
    promptGroups,
    owned,
  };
}
