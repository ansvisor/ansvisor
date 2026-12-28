'use server';

import { createClient } from '@/lib/supabase/server';
import { dbClient } from '@/lib/supabase/scoped';
import { API_BASE_URL } from '@/config/api';
import { GOOGLE_PAGES_MIN_IMPRESSIONS, googlePagesWindow } from '@/lib/traffic-google-pages';
import { TRAFFIC_PAGE_SIZE, countTrafficLogs, scanTrafficLogs } from '@/lib/traffic-scan';
import { expandDateToEndOfDay, utcDay } from '@/lib/dates';
import { isHourlyWindow, listUtcHours, utcHourKey } from '@/lib/traffic-buckets';
import { CONVERSIONS_FALLBACK_DAYS, widensToLast30Days } from '@/lib/traffic-conversions';
import { getSuggestionSourceStates, type SourceState } from '@/lib/actions/integrations';
import { readSnippet } from '@/lib/traffic-snippet';
import { isPlatformSurface, type PlatformSurface } from '@/lib/traffic-platforms';
import { NO_TOPICS } from '@/lib/topics-required';
import {
  parseAiValue,
  wonDealsOf,
  type TrafficAiValue,
  type WonDeals,
} from '@/lib/traffic-ai-value';
import { readGaCurrency } from '@/lib/ga-currency';
import { orderNote, readLargestOrders } from '@/lib/one-order';
import { LEDGER_LIMIT, markThankYouPages, parseAiLedger, type AiLedger } from '@/lib/ai-ledger';
import {
  CHANGE_REVENUE_DAYS,
  CHANGE_REVENUE_LIMIT,
  parseChangeRevenue,
  type AiChangeRevenue,
} from '@/lib/ai-ledger-changes';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { hasFeature } from '@/config/plans';
import { coveringDayWindow, deltaDayWindows, type DayWindow } from '@/lib/insights-windows';
import { computeAiVisibilityScore } from '@/lib/visibility-score';

export interface TrafficDateWindow {
  dateFrom?: string;
  dateTo?: string;
}

export interface TrafficLog {
  id: string;
  brandId: string;
  url: string;
  referrer: string | null;
  sourcePlatform: string | null;
  country: string | null;
  language: string | null;
  screen: string | null;
  createdAt: string;
  /** Pageviews in this visit: 1, plus each reload or further link (AT-003). */
  pageviews: number;
}

/**
 * Every count here is of visits, one per session (AT-003): a row whose
 * `visit_of` is null starts a visit, and the rows pointing at it are its
 * further pageviews. Pageviews are counted on their own.
 */
export interface TrafficSummary {
  totalVisits: number;
  totalVisitsPrev: number;
  /**
   * The snippet's pageviews in the window, the visits' first ones included.
   * Google Analytics reports none, so on days it filled (AT-004) there are
   * visits without pageviews.
   */
  totalPageviews: number;
  /** The UTC days in the window whose visits came from Google Analytics (AT-004). */
  analyticsDays: string[];
  /** False for all time, which has no previous period to compare with. */
  hasPreviousPeriod: boolean;
  platformBreakdown: {
    platform: string;
    visits: number;
    visitsPrev: number;
    /** Google Analytics' engagement for the platform over the range's days; null without any (AT-005). */
    analytics: TrafficEngagement | null;
    /**
     * The visits that came through a surface of the platform, like ChatGPT
     * Shopping's product cards (#1283), most first: part of the platform's
     * visits above, never added to them.
     */
    surfaces: TrafficSurfaceVisits[];
  }[];
  topPages: {
    url: string;
    visits: number;
    visitsPrev: number;
    /** Times tracked AI answers cited the page in the range (AT-006). */
    citations: number;
  }[];
  hasAnyData: boolean;
}

/** A platform's visits through one of its surfaces, as its row counts them. */
export interface TrafficSurfaceVisits {
  surface: PlatformSurface;
  visits: number;
  visitsPrev: number;
  /** Google Analytics' engagement for the surface's sessions; null without any. */
  analytics: TrafficEngagement | null;
}

export interface TrafficTrendPoint {
  /** The bucket: a UTC day ("2026-10-17"), or an hour ("2026-10-17T13:00:00.000Z") in a 24-hour window. */
  date: string;
  [platform: string]: string | number;
}

/** What feeds the page, for the data sources strip (AT-001). */
export interface TrafficSources {
  /** The snippet's newest visit, or null when it has never sent one. */
  snippetLastVisitAt: string | null;
  /** When the home page check last found the snippet (00433); null when it didn't, or none ran. */
  snippetFoundAt: string | null;
  /** When the home page was last checked for the snippet; null when never. */
  snippetCheckedAt: string | null;
  ga: SourceState;
  gsc: SourceState;
}

/**
 * The tracking snippet, Google Analytics and Google Search Console as the
 * strip shows them, in one call: the snippet's last visit and its home
 * page check beside each Google source's connection, the brand's property
 * and its last sync.
 */
export async function getTrafficSources(brandId: string): Promise<TrafficSources> {
  const supabase = await createClient();
  const [states, snippet] = await Promise.all([
    getSuggestionSourceStates(brandId),
    readSnippet(supabase, brandId),
  ]);
  return {
    snippetLastVisitAt: snippet.lastVisitAt,
    snippetFoundAt: snippet.foundAt,
    snippetCheckedAt: snippet.checkedAt,
    ga: states.ga,
    gsc: states.gsc,
  };
}

function mapLogRow(row: Record<string, unknown>): TrafficLog {
  return {
    id: row.id as string,
    brandId: row.brand_id as string,
    url: row.url as string,
    referrer: row.referrer as string | null,
    sourcePlatform: row.source_platform as string | null,
    country: row.country as string | null,
    language: row.language as string | null,
    screen: row.screen as string | null,
    createdAt: row.created_at as string,
    pageviews: 1,
  };
}

/** Window of equal length immediately before [from, to]. */
function previousWindow(from: string, to: string): { from: string; to: string } {
  const fromMs = new Date(from).getTime();
  const toMs = new Date(to).getTime();
  return { from: new Date(fromMs - (toMs - fromMs)).toISOString(), to: from };
}

function resolveTrafficWindow(window?: TrafficDateWindow): {
  from?: string;
  to?: string;
  prevFrom?: string;
  prevTo?: string;
} {
  if (!window?.dateFrom && !window?.dateTo) {
    return {};
  }

  const from = window.dateFrom;
  const to = expandDateToEndOfDay(window.dateTo) ?? new Date().toISOString();

  if (!from) {
    return { to };
  }

  const prev = previousWindow(from, to);
  return { from, to, prevFrom: prev.from, prevTo: prev.to };
}

/** Cap daily trend buckets so an "all time" scan stays chart-friendly. */
const TRAFFIC_TREND_MAX_DAYS = 365;

function listUtcDays(from: string, to: string): string[] {
  const days: string[] = [];
  const start = new Date(from);
  const end = new Date(to);
  const cursor = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
  );
  const endDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));

  while (cursor <= endDay) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return days;
}

/**
 * AI-referred visits in a window from the snippet and Google Analytics, day
 * by day (AT-004, spec §5.2; 00176): a UTC day with a snippet visit is the
 * snippet's, any other whole day in the window is Analytics'. Never summed.
 */
interface MergedTraffic {
  visits: number;
  pageviews: number;
  analyticsDays: string[];
  platforms: { platform: string; visits: number }[];
  /** Part of their platform's visits (ChatGPT Shopping, #1283; 00251). */
  surfaces: { platform: string; surface: string; visits: number }[];
  pages: { page: string; visits: number }[];
  days: { day: string; platform: string; visits: number }[];
}

async function readMergedTraffic(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  window: { from?: string; to?: string; toInclusive?: boolean },
): Promise<MergedTraffic> {
  // The 24-hour range trends hour by hour, which Analytics can't fill: it
  // reads the snippet alone (AT-004).
  const hourly = Boolean(window.from && window.to && isHourlyWindow(window.from, window.to));
  const { data, error } = await supabase.rpc('ai_traffic_merged', {
    p_brand_id: brandId,
    p_from: window.from ?? null,
    p_to: window.to ?? null,
    p_to_inclusive: window.toInclusive ?? true,
    p_analytics: !hourly,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as {
    visits?: number;
    pageviews?: number;
    analytics_days?: string[];
    platforms?: { platform: string; visits: number }[];
    surfaces?: { platform: string; surface: string; visits: number }[];
    pages?: { page: string; visits: number }[];
    days?: { day: string; platform: string; visits: number }[];
  };
  return {
    visits: Number(raw.visits) || 0,
    pageviews: Number(raw.pageviews) || 0,
    analyticsDays: raw.analytics_days ?? [],
    platforms: (raw.platforms ?? []).map((p) => ({ ...p, visits: Number(p.visits) || 0 })),
    surfaces: (raw.surfaces ?? []).map((s) => ({ ...s, visits: Number(s.visits) || 0 })),
    pages: (raw.pages ?? []).map((p) => ({ ...p, visits: Number(p.visits) || 0 })),
    days: (raw.days ?? []).map((d) => ({ ...d, visits: Number(d.visits) || 0 })),
  };
}

/** Google Analytics' figures for one surface of a platform (ga_platform_value, 00251). */
interface GaSurfaceValue {
  surface: string;
  sessions: number;
  engaged_sessions: number;
  key_events: number;
  key_event_sessions: number;
}

/** A platform's or surface's Analytics figures, as the table shows them (AT-005). */
function engagementOf(row: Omit<GaSurfaceValue, 'surface'>): TrafficEngagement {
  return {
    sessions: Number(row.sessions) || 0,
    engagedSessions: Number(row.engaged_sessions) || 0,
    keyEvents: Number(row.key_events) || 0,
    keyEventSessions: Number(row.key_event_sessions) || 0,
  };
}

const surfaceKey = (platform: string, surface: string) => `${platform}|${surface}`;

export async function getTrafficSummary(
  brandId: string,
  window?: TrafficDateWindow,
  /** The page shows the top 10 landing pages; an export takes them all. */
  opts?: { topPages?: number },
): Promise<TrafficSummary> {
  const supabase = await dbClient();
  const { from, to, prevFrom, prevTo } = resolveTrafficWindow(window);
  const hasPrev = Boolean(prevFrom && prevTo);

  // Visits, platforms and pages from the snippet and Google Analytics, day
  // by day (AT-004), summed in the database: no row cap applies.
  const [current, previous, lifetime, value, cited] = await Promise.all([
    readMergedTraffic(supabase, brandId, { from, to, toInclusive: true }),
    hasPrev
      ? readMergedTraffic(supabase, brandId, { from: prevFrom, to: prevTo, toInclusive: false })
      : null,
    // Whether the brand has any AI traffic at all, from either origin.
    from || to
      ? Promise.all([
          countTrafficLogs(supabase, brandId, {}),
          supabase
            .from('ga_ai_traffic_stats')
            .select('id')
            .eq('brand_id', brandId)
            .gt('sessions', 0)
            .limit(1),
        ])
      : null,
    // What each platform's visitors did, from Analytics over the range's
    // days (AT-005): engagement and key events are rates of its sessions,
    // so they read Analytics alone, whichever origin counted the visits.
    supabase.rpc('ga_platform_value', {
      p_brand_id: brandId,
      p_since: utcDay(from) ?? null,
      p_until: utcDay(to) ?? new Date().toISOString().slice(0, 10),
    }),
    // How often tracked answers cite each page, for Top Landing Pages (AT-006).
    supabase.rpc('ai_traffic_page_citations', {
      p_brand_id: brandId,
      p_since: utcDay(from) ?? null,
      p_until: utcDay(to) ?? null,
    }),
  ]);
  if (cited.error) throw new Error(cited.error.message);
  const citationsByPage = new Map(
    (cited.data ?? []).map((row) => [row.page_key, Number(row.citations) || 0]),
  );
  if (lifetime?.[1].error) throw new Error(lifetime[1].error.message);
  if (value.error) throw new Error(value.error.message);
  const valueByPlatform = new Map(
    (value.data ?? []).map((row) => [row.platform, engagementOf(row)]),
  );
  // Each platform's surfaces' figures, within the platform's (00251).
  const valueBySurface = new Map(
    (value.data ?? []).flatMap((row) =>
      ((row.surfaces ?? []) as unknown as GaSurfaceValue[]).map((s) => [
        surfaceKey(row.platform, s.surface),
        engagementOf(s),
      ]),
    ),
  );
  const hasAnyData = lifetime
    ? lifetime[0] > 0 || (lifetime[1].data ?? []).length > 0
    : current.visits > 0;

  const previousByPlatform = new Map(previous?.platforms.map((p) => [p.platform, p.visits]));
  const previousBySurface = new Map(
    previous?.surfaces.map((s) => [surfaceKey(s.platform, s.surface), s.visits]),
  );
  const previousByPage = new Map(previous?.pages.map((p) => [p.page, p.visits]));

  return {
    totalVisits: current.visits,
    totalVisitsPrev: previous?.visits ?? 0,
    totalPageviews: current.pageviews,
    analyticsDays: current.analyticsDays,
    hasPreviousPeriod: hasPrev,
    platformBreakdown: current.platforms
      .filter((p) => p.visits > 0)
      .map((p) => ({
        ...p,
        visitsPrev: previousByPlatform.get(p.platform) ?? 0,
        analytics: valueByPlatform.get(p.platform) ?? null,
        surfaces: current.surfaces.flatMap(({ platform, surface, visits }) =>
          // A surface this page can't name yet stays in its platform's row alone.
          platform === p.platform && visits > 0 && isPlatformSurface(surface)
            ? [
                {
                  surface,
                  visits,
                  visitsPrev: previousBySurface.get(surfaceKey(platform, surface)) ?? 0,
                  analytics: valueBySurface.get(surfaceKey(platform, surface)) ?? null,
                },
              ]
            : [],
        ),
      })),
    topPages: current.pages.slice(0, opts?.topPages ?? 10).map((p) => ({
      url: p.page,
      visits: p.visits,
      visitsPrev: previousByPage.get(p.page) ?? 0,
      citations: citationsByPage.get(p.page.toLowerCase()) ?? 0,
    })),
    hasAnyData,
  };
}

export async function getTrafficTrend(
  brandId: string,
  window?: TrafficDateWindow,
): Promise<TrafficTrendPoint[]> {
  const supabase = await dbClient();
  const { from, to } = resolveTrafficWindow(window);
  // A day or less reads hour by hour (AT-017); longer windows by day.
  const hourly = Boolean(from && to && isHourlyWindow(from, to));

  // Group by day (or hour) + platform.
  const dayMap = new Map<string, Map<string, number>>();
  const allPlatforms = new Set<string>();
  const add = (day: string, platform: string, visits: number) => {
    allPlatforms.add(platform);
    if (!dayMap.has(day)) dayMap.set(day, new Map());
    const dm = dayMap.get(day)!;
    dm.set(platform, (dm.get(platform) ?? 0) + visits);
  };

  if (hourly) {
    // The snippet alone: Analytics has no hours (AT-004).
    await scanTrafficLogs(
      supabase,
      brandId,
      { columns: 'source_platform, created_at, id', from, to, toInclusive: true },
      (r) => add(utcHourKey(r.created_at as string), (r.source_platform as string) || 'unknown', 1),
    );
  } else {
    // Day by day from the snippet or Google Analytics (AT-004).
    const merged = await readMergedTraffic(supabase, brandId, { from, to, toInclusive: true });
    for (const d of merged.days) add(d.day, d.platform, d.visits);
  }

  let days: string[];
  if (from && to) {
    days = hourly ? listUtcHours(from, to) : listUtcDays(from, to);
  } else {
    days = [...dayMap.keys()].sort();
    if (days.length > TRAFFIC_TREND_MAX_DAYS) {
      days = days.slice(-TRAFFIC_TREND_MAX_DAYS);
    }
    if (days.length === 0) days = [new Date().toISOString().slice(0, 10)];
  }

  return days.map((day) => {
    const dm = dayMap.get(day);
    const point: TrafficTrendPoint = { date: day };
    for (const p of allPlatforms) {
      point[p] = dm?.get(p) ?? 0;
    }
    return point;
  });
}

/**
 * The visit list's filters over ai_traffic_logs: platform, a URL search and
 * the window. Shared by the list and its export, so the file holds the rows
 * the list shows.
 */
function visitListQuery(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  filters: { platform?: string; search?: string; from?: string; to?: string },
  columns: string,
  head: boolean,
) {
  let query = supabase
    .from('ai_traffic_logs')
    .select(columns, { count: 'exact', head })
    .eq('brand_id', brandId);
  if (filters.platform) query = query.eq('source_platform', filters.platform);
  if (filters.search) {
    // Escape \, % and _ for ILIKE to treat them as literals, not wildcards
    const escaped = filters.search.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
    query = query.ilike('url', `%${escaped}%`);
  }
  if (filters.from) query = query.gte('created_at', filters.from);
  if (filters.to) query = query.lte('created_at', filters.to);
  return query;
}

/**
 * The window's visits, newest first, one row per visit with its pageviews
 * (AT-003). `total` counts the visits that match; `pageviews` counts every
 * pageview that does, so the list can say "4 visits (7 pageviews)".
 */
export async function getTrafficLogs(
  brandId: string,
  opts?: {
    limit?: number;
    offset?: number;
    platform?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
  },
): Promise<{ logs: TrafficLog[]; total: number; pageviews: number }> {
  const supabase = await dbClient();
  const limit = opts?.limit ?? 20;
  const offset = opts?.offset ?? 0;
  const platform = opts?.platform;
  const search = opts?.search;
  const { from, to } = resolveTrafficWindow({
    dateFrom: opts?.dateFrom,
    dateTo: opts?.dateTo,
  });

  // One set of filters for the visits and for the pageview count.
  const filters = { platform, search, from, to };
  const matching = (columns: string, head: boolean) =>
    visitListQuery(supabase, brandId, filters, columns, head);

  const [visits, pageviews] = await Promise.all([
    matching('*', false)
      .is('visit_of', null)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1),
    matching('id', true),
  ]);
  if (visits.error) throw new Error(visits.error.message);
  if (pageviews.error) throw new Error(pageviews.error.message);

  const logs = ((visits.data ?? []) as unknown as Record<string, unknown>[]).map(mapLogRow);

  // Each listed visit's further pageviews, counted from the rows pointing
  // at it. The repeats of one page of visits are few, so one read does it.
  if (logs.length > 0) {
    const { data: repeats, error } = await supabase
      .from('ai_traffic_logs')
      .select('visit_of')
      .in(
        'visit_of',
        logs.map((log) => log.id),
      );
    if (error) throw new Error(error.message);
    const extra = new Map<string, number>();
    for (const row of repeats ?? []) {
      const id = row.visit_of as string;
      extra.set(id, (extra.get(id) ?? 0) + 1);
    }
    for (const log of logs) log.pageviews += extra.get(log.id) ?? 0;
  }

  return { logs, total: visits.count ?? 0, pageviews: pageviews.count ?? 0 };
}

/**
 * Every visit the list would show, for an export (AT-015): the list's
 * filters, all of its pages, each visit with its pageviews. Null when there
 * are more than `max`, which the export refuses rather than build slowly.
 *
 * The pageviews come from one scan of the window's repeat rows rather than
 * an id list per page of visits: a thousand ids don't fit in a request URL.
 * A visit's repeats follow it, so the scan starts with the window and has
 * no end, as the list counts them.
 */
export async function getTrafficVisitsForExport(
  brandId: string,
  opts: { platform?: string; search?: string; dateFrom?: string; dateTo?: string; max: number },
): Promise<TrafficLog[] | null> {
  const supabase = await createClient();
  const { from, to } = resolveTrafficWindow({ dateFrom: opts.dateFrom, dateTo: opts.dateTo });
  const filters = { platform: opts.platform, search: opts.search, from, to };

  const counted = await visitListQuery(supabase, brandId, filters, 'id', true).is('visit_of', null);
  if (counted.error) throw new Error(counted.error.message);
  const total = counted.count ?? 0;
  if (total > opts.max) return null;

  const visits: TrafficLog[] = [];
  for (let start = 0; start < total; start += TRAFFIC_PAGE_SIZE) {
    const { data, error } = await visitListQuery(supabase, brandId, filters, '*', false)
      .is('visit_of', null)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(start, start + TRAFFIC_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const batch = (data ?? []) as unknown as Record<string, unknown>[];
    visits.push(...batch.map(mapLogRow));
    if (batch.length < TRAFFIC_PAGE_SIZE) break;
  }
  if (visits.length === 0) return visits;

  const extra = new Map<string, number>();
  for (let start = 0; ; start += TRAFFIC_PAGE_SIZE) {
    let query = supabase
      .from('ai_traffic_logs')
      .select('id, visit_of')
      .eq('brand_id', brandId)
      .not('visit_of', 'is', null)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(start, start + TRAFFIC_PAGE_SIZE - 1);
    if (from) query = query.gte('created_at', from);
    if (opts.platform) query = query.eq('source_platform', opts.platform);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      const id = row.visit_of as string;
      extra.set(id, (extra.get(id) ?? 0) + 1);
    }
    if ((data ?? []).length < TRAFFIC_PAGE_SIZE) break;
  }
  for (const visit of visits) visit.pageviews += extra.get(visit.id) ?? 0;
  return visits;
}

/**
 * The Pages section (AT-006, spec §3.5; 00178): the brand's pages in the
 * page's range with their AI visits (the snippet or Analytics, day by day),
 * how often tracked answers cite them, the prompts pointing to them and
 * their traffic from every channel, sorted into three work lists; and
 * Broken AI links, the pages AI visitors landed on that don't exist
 * (AT-012, 00186).
 */
export type TrafficPagesTab =
  | 'noAiTraffic'
  | 'citedNotClicked'
  | 'trafficNoPrompt'
  | 'brokenAiLinks'
  | 'all';

const TAB_PARAM: Record<Exclude<TrafficPagesTab, 'brokenAiLinks'>, string> = {
  noAiTraffic: 'no_ai_traffic',
  citedNotClicked: 'cited_not_clicked',
  trafficNoPrompt: 'traffic_no_prompt',
  all: 'all',
};

export interface TrafficPageRow {
  /** The path, as normalize_page_path writes it. */
  page: string;
  aiVisits: number;
  /** Key events in AI sessions, from Analytics. */
  aiKeyEvents: number;
  /** The assistants that sent the most visits, most first (up to three). */
  aiPlatforms: string[];
  /** Times tracked AI answers cited the page in the range. */
  citations: number;
  /** Active prompts with the page as a target URL. */
  targetingPrompts: number;
  /** Every channel's traffic, from Analytics. */
  sessions: number;
  engagedSessions: number;
  keyEvents: number;
  transactions: number;
  revenue: number;
  engagementSeconds: number;
  inSitemap: boolean;
  /** AI visitors found the page missing: it is on Broken AI links (AT-012). */
  broken: boolean;
  /** The page's place on the site by value, among pages with traffic. */
  valueRank: number | null;
}

/**
 * A page AI visitors landed on that doesn't exist (AT-012): the browser said
 * 404 or 410, or, giving no status (Safari), the page's title said "not
 * found" and the nightly page read never found it working.
 */
export interface TrafficBrokenLink {
  /** The path, as normalize_page_path writes it. */
  page: string;
  /** AI-referred visits that landed on it in the range. */
  visits: number;
  /** The assistants that sent the most visits, most first (up to three). */
  platforms: string[];
  /** Times tracked AI answers cited it in the range. */
  citations: number;
  lastVisit: string;
  /**
   * The status the browser reported; 'soft404' when it answered 2xx with a
   * not-found title (a single-page app's route, 00200), 'title' when it
   * reported none and only the title said so.
   */
  status: '404' | '410' | 'soft404' | 'title';
  /** Where to redirect it: a working page; none for the home page itself or a route on a page. */
  target: string | null;
  /**
   * Why that page: the most path words in common, the nearest page above it,
   * or home; `query` when every missing address has a query (no redirect).
   */
  targetReason: 'similar' | 'parent' | 'home' | 'query' | null;
}

export interface TrafficBrokenLinks {
  count: number;
  rows: TrafficBrokenLink[];
}

const BROKEN_STATUSES = new Set(['404', '410', 'soft404', 'title']);
const TARGET_REASONS = new Set(['similar', 'parent', 'home', 'query']);

/** Broken AI links (AT-012, spec §3.5; 00186), from the snippet alone. */
export async function getTrafficBrokenLinks(
  brandId: string,
  window: TrafficDateWindow | undefined,
  opts: { limit?: number; offset?: number } = {},
): Promise<TrafficBrokenLinks> {
  const supabase = await createClient();
  const { from, to } = resolveTrafficWindow(window);
  const { data, error } = await supabase.rpc('ai_traffic_broken_links', {
    p_brand_id: brandId,
    p_from: from ?? null,
    p_to: to ?? null,
    p_limit: opts.limit ?? 10,
    p_offset: opts.offset ?? 0,
  });
  if (error) throw new Error(error.message);

  const raw = (data ?? {}) as { count?: number; rows?: Record<string, unknown>[] };
  return {
    count: Number(raw.count) || 0,
    rows: (raw.rows ?? []).map((row) => {
      const status = String(row.status);
      const reason = row.target_reason as string | null;
      return {
        page: row.page as string,
        visits: Number(row.visits) || 0,
        platforms: (row.platforms as string[] | null) ?? [],
        citations: Number(row.citations) || 0,
        lastVisit: row.last_visit as string,
        status: (BROKEN_STATUSES.has(status) ? status : '404') as TrafficBrokenLink['status'],
        target: (row.target as string | null) ?? null,
        targetReason:
          reason && TARGET_REASONS.has(reason)
            ? (reason as TrafficBrokenLink['targetReason'])
            : null,
      };
    }),
  };
}

export interface TrafficPages {
  counts: Record<TrafficPagesTab, number>;
  rows: TrafficPageRow[];
  /** The Broken AI links tab's rows, read when it is the tab asked for. */
  brokenLinks: TrafficBrokenLink[];
}

export async function getTrafficPages(
  brandId: string,
  window: TrafficDateWindow | undefined,
  opts: { tab: TrafficPagesTab; limit?: number; offset?: number },
): Promise<TrafficPages> {
  const supabase = await createClient();
  const { from, to } = resolveTrafficWindow(window);
  const broken = opts.tab === 'brokenAiLinks';
  // Every tab is counted here; only the asked tab's rows are read, Broken AI
  // links' from its own list, which is left empty when it can't be read.
  const [{ data, error }, brokenLinks] = await Promise.all([
    supabase.rpc('ai_traffic_pages', {
      p_brand_id: brandId,
      p_from: from ?? null,
      p_to: to ?? null,
      p_tab: broken ? 'all' : TAB_PARAM[opts.tab as keyof typeof TAB_PARAM],
      p_limit: broken ? 0 : (opts.limit ?? 10),
      p_offset: broken ? 0 : (opts.offset ?? 0),
    }),
    broken
      ? getTrafficBrokenLinks(brandId, window, {
          limit: opts.limit ?? 10,
          offset: opts.offset ?? 0,
        }).catch((err) => {
          console.error('Failed to load the broken AI links:', err);
          return null;
        })
      : null,
  ]);
  if (error) throw new Error(error.message);

  const raw = (data ?? {}) as { counts?: Record<string, number>; rows?: Record<string, unknown>[] };
  const counts = raw.counts ?? {};
  return {
    counts: {
      noAiTraffic: Number(counts.no_ai_traffic) || 0,
      citedNotClicked: Number(counts.cited_not_clicked) || 0,
      trafficNoPrompt: Number(counts.traffic_no_prompt) || 0,
      brokenAiLinks: Number(counts.broken_ai_links) || 0,
      all: Number(counts.all) || 0,
    },
    brokenLinks: brokenLinks?.rows ?? [],
    rows: (raw.rows ?? []).map((row) => ({
      page: row.page as string,
      aiVisits: Number(row.ai_visits) || 0,
      aiKeyEvents: Number(row.ai_key_events) || 0,
      aiPlatforms: (row.ai_platforms as string[] | null) ?? [],
      citations: Number(row.citations) || 0,
      targetingPrompts: Number(row.targeting_prompts) || 0,
      sessions: Number(row.sessions) || 0,
      engagedSessions: Number(row.engaged_sessions) || 0,
      keyEvents: Number(row.key_events) || 0,
      transactions: Number(row.transactions) || 0,
      revenue: Number(row.revenue) || 0,
      engagementSeconds: Number(row.engagement_seconds) || 0,
      inSitemap: Boolean(row.in_sitemap),
      broken: Boolean(row.broken),
      valueRank:
        row.value_rank === null || row.value_rank === undefined ? null : Number(row.value_rank),
    })),
  };
}

/** A list a page can be sent to the Action Center from (AT-006). */
export type TrafficPagesReason = 'cited_not_clicked' | 'no_ai_traffic';

/**
 * "Send to Action Center" on the Pages section (AT-006): pages from the
 * Cited, not clicked or No AI traffic list as one action. The server reads
 * the list again over the same range and keeps the pages still on it; the
 * same pages sent again return the open action.
 */
export async function sendTrafficPagesToActionCenter(
  brandId: string,
  window: TrafficDateWindow | undefined,
  pages: string[],
  reason: TrafficPagesReason,
): Promise<
  | { actionId: string; actionNo: number; brandNo?: number | null; created: boolean }
  | { error: string; code?: string; status?: number }
> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { error: 'Not authenticated' };

  const { from, to } = resolveTrafficWindow(window);
  const res = await fetch(`${API_BASE_URL}/api/action-center/pages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ brandId, pages, reason, from, to }),
  });

  // Returned, not thrown: a thrown error's message is masked in production.
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    return {
      error: body.details || body.error || `Server error: ${res.status}`,
      // The stable code too, for the browser to say it in the person's language (LOC-008).
      ...(typeof body.code === 'string' ? { code: body.code } : {}),
      status: res.status,
    };
  }
  return res.json();
}

/** A prompt suggested for one page (AT-006 part B2). */
export interface PagePromptSuggestion {
  text: string;
  topic: string;
  reason: string;
  /** The Search Console query it came from, when it did. */
  sourceQuery: string | null;
  impressions: number | null;
}

export interface PagePromptSuggestions {
  page: { path: string; title: string | null };
  /** Search Console queries that shared the page's words. */
  queries: number;
  suggestions: PagePromptSuggestion[];
}

/**
 * "Add prompts" on the Pages section (AT-006 part B2): prompts whose best
 * answer is this page, written from what the page says, its figures over the
 * page's range and the brand's Search Console queries that share its words.
 * Nothing is stored until the person tracks some. A brand with no topic yet
 * gets `no_topics` before anything is written: prompts go under topics.
 */
export async function suggestPagePrompts(
  brandId: string,
  window: TrafficDateWindow | undefined,
  page: string,
): Promise<PagePromptSuggestions | { error: string; code?: typeof NO_TOPICS }> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { error: 'Not authenticated' };

  const { from, to } = resolveTrafficWindow(window);
  const res = await fetch(
    `${API_BASE_URL}/api/prompts/suggestions/${encodeURIComponent(brandId)}/page`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ page, from, to }),
    },
  );

  // Returned, not thrown: a thrown error's message is masked in production.
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const error: string = body.message || body.error || `Server error: ${res.status}`;
    return body.code === NO_TOPICS ? { error, code: NO_TOPICS } : { error };
  }
  return res.json();
}

/** A landing page AI visitors converted on (AT-014). */
export interface ConvertingPage {
  page: string;
  /** Analytics' AI-referred sessions on the page. */
  aiVisits: number;
  keyEvents: number;
  /** Sessions with at least one key event: the rate is this over aiVisits. */
  keyEventSessions: number;
  transactions: number;
  revenue: number;
  /** The platform whose visitors converted most on the page. */
  bestPlatform: string | null;
}

/** An AI platform × topic, over the pages the topic's tracked answers cite (AT-014). */
export interface BuyerAnswer {
  platform: string;
  topicId: string;
  topic: string;
  pages: number;
  aiVisits: number;
  keyEvents: number;
  keyEventSessions: number;
  revenue: number;
}

export interface TrafficConversions {
  /** All AI sessions Analytics counted in the window read. */
  aiVisits: number;
  /** The property reports purchases: the cards rank by revenue. */
  hasRevenue: boolean;
  /** The currency the revenue is in (00758); null while it isn't known. */
  currency: string | null;
  /** The range had fewer than 30 AI visits, so the last 30 days were read instead. */
  widened: boolean;
  pageCount: number;
  answerCount: number;
  pages: ConvertingPage[];
  answers: BuyerAnswer[];
}

async function readConversions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  since: string | null,
  until: string | null,
  limit: number,
): Promise<Omit<TrafficConversions, 'widened'>> {
  const [{ data, error }, currency] = await Promise.all([
    supabase.rpc('ai_traffic_conversions', {
      p_brand_id: brandId,
      p_since: since,
      p_until: until,
      p_limit: limit,
    }),
    readGaCurrency(supabase, brandId),
  ]);
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    aiVisits: n(raw.sessions),
    hasRevenue: raw.has_revenue === true,
    currency,
    pageCount: n(raw.page_count),
    answerCount: n(raw.answer_count),
    pages: list(raw.pages).map((r) => ({
      page: String(r.page),
      aiVisits: n(r.sessions),
      keyEvents: n(r.key_events),
      keyEventSessions: n(r.key_event_sessions),
      transactions: n(r.transactions),
      revenue: n(r.revenue),
      bestPlatform: typeof r.best_platform === 'string' ? r.best_platform : null,
    })),
    answers: list(raw.answers).map((r) => ({
      platform: String(r.platform),
      topicId: String(r.topic_id),
      topic: String(r.topic),
      pages: n(r.pages),
      aiVisits: n(r.sessions),
      keyEvents: n(r.key_events),
      keyEventSessions: n(r.key_event_sessions),
      revenue: n(r.revenue),
    })),
  };
}

/**
 * Where AI visitors convert (AT-014, spec §3.4b; 00179): the landing pages
 * whose AI-referred sessions convert, and AI platform × topic of the tracked
 * answers citing them, from Analytics' days in the page's range. A short
 * range with fewer than 30 AI visits reads the last 30 days instead and says
 * so (spec §3.01).
 */
export async function getTrafficConversions(
  brandId: string,
  window: TrafficDateWindow | undefined,
  { limit = 10 }: { limit?: number } = {},
): Promise<TrafficConversions> {
  const supabase = await dbClient();
  const { from, to } = resolveTrafficWindow(window);
  const inRange = await readConversions(
    supabase,
    brandId,
    utcDay(from) ?? null,
    utcDay(to) ?? null,
    limit,
  );
  if (!widensToLast30Days({ from, to }, inRange.aiVisits)) return { ...inRange, widened: false };

  const now = Date.now();
  const last30 = await readConversions(
    supabase,
    brandId,
    new Date(now - CONVERSIONS_FALLBACK_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    new Date(now).toISOString().slice(0, 10),
    limit,
  );
  return { ...last30, widened: true };
}

/**
 * AI Traffic's "AI-sourced pipeline" (#2140, 00520): the brand's AI-sourced
 * HubSpot contacts, deals and revenue by AI engine and landing page, as
 * brand_ai_pipeline reads them from the daily HubSpot sync. `connected` and
 * `contactsConsent` say whether there is anything to read; amounts are in
 * the HubSpot account's currency.
 */
export interface TrafficAiPipelineTotals {
  contacts: number;
  /** The period before, as long; null for a range without both ends. */
  contactsPrev: number | null;
  deals: number;
  wonDeals: number;
  wonRevenue: number;
  wonRevenuePrev: number | null;
  openDeals: number;
  openPipeline: number;
}

export interface TrafficAiPipeline {
  connected: boolean;
  contactsConsent: boolean;
  currency: string | null;
  syncedAt: string | null;
  syncError: string | null;
  totals: TrafficAiPipelineTotals;
  byEngine: {
    source: string;
    contacts: number;
    deals: number;
    wonDeals: number;
    wonRevenue: number;
    openPipeline: number;
  }[];
  byPage: {
    page: string;
    contacts: number;
    deals: number;
    wonRevenue: number;
    topSource: string | null;
  }[];
  /** HubSpot's own AI Referrals contacts on the brand's domains, Ansvisor didn't mark. */
  hubspotNative: { contacts: number; deals: number; wonRevenue: number };
}

export async function getTrafficAiPipeline(
  brandId: string,
  window: TrafficDateWindow | undefined,
): Promise<TrafficAiPipeline | null> {
  const supabase = await dbClient();
  const { from, to } = resolveTrafficWindow(window);
  const { data, error } = await supabase.rpc('brand_ai_pipeline', {
    p_brand_id: brandId,
    p_since: utcDay(from) ?? null,
    p_until: utcDay(to) ?? null,
  });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const raw = data as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  const maybe = (v: unknown) => (v === null || v === undefined ? null : n(v));
  const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const totals = (raw.totals ?? {}) as Record<string, unknown>;
  const native = (raw.hubspotNative ?? {}) as Record<string, unknown>;
  return {
    connected: raw.connected === true,
    contactsConsent: raw.contactsConsent === true,
    currency: text(raw.currency),
    syncedAt: text(raw.syncedAt),
    syncError: text(raw.syncError),
    totals: {
      contacts: n(totals.contacts),
      contactsPrev: maybe(totals.contactsPrev),
      deals: n(totals.deals),
      wonDeals: n(totals.wonDeals),
      wonRevenue: n(totals.wonRevenue),
      wonRevenuePrev: maybe(totals.wonRevenuePrev),
      openDeals: n(totals.openDeals),
      openPipeline: n(totals.openPipeline),
    },
    byEngine: list(raw.byEngine).map((r) => ({
      source: String(r.source ?? 'unknown'),
      contacts: n(r.contacts),
      deals: n(r.deals),
      wonDeals: n(r.wonDeals),
      wonRevenue: n(r.wonRevenue),
      openPipeline: n(r.openPipeline),
    })),
    byPage: list(raw.byPage).map((r) => ({
      page: String(r.page ?? ''),
      contacts: n(r.contacts),
      deals: n(r.deals),
      wonRevenue: n(r.wonRevenue),
      topSource: text(r.topSource),
    })),
    hubspotNative: {
      contacts: n(native.contacts),
      deals: n(native.deals),
      wonRevenue: n(native.wonRevenue),
    },
  };
}

/**
 * AI Traffic › Revenue ledger (00612): the orders, forms and deals AI
 * assistants brought in the page's range, the newest first, each with the
 * last change shipped on its page, and the totals per currency against the
 * period before (lib/ai-ledger.ts). HubSpot's deals are the plan's
 * crm_integrations, as the AI-sourced pipeline below it: the plan is read
 * here and decides whether the function reads them. The records thank-you
 * pages counted (00616) read as theirs. Null for a brand the person can't
 * see.
 */
export async function getTrafficLedger(
  brandId: string,
  window: TrafficDateWindow | undefined,
  { limit = LEDGER_LIMIT }: { limit?: number } = {},
): Promise<AiLedger | null> {
  const supabase = await dbClient();
  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('organization_id')
    .eq('id', brandId)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand?.organization_id) return null;
  const deals = hasFeature(
    await getOrgPlan(brand.organization_id as string, supabase),
    'crm_integrations',
  );
  const { from, to } = resolveTrafficWindow(window);
  const [{ data, error }, gaCurrency, largest] = await Promise.all([
    supabase.rpc('ai_revenue_ledger', {
      p_brand_id: brandId,
      p_since: from ?? null,
      p_until: to ?? null,
      p_deals: deals,
      p_limit: limit,
    }),
    readGaCurrency(supabase, brandId),
    readLargestOrders(
      supabase,
      brandId,
      utcDay(from) ?? null,
      utcDay(to) ?? new Date().toISOString().slice(0, 10),
    ),
  ]);
  if (error) throw new Error(error.message);
  const ledger = parseAiLedger(data, gaCurrency);
  const gaTotals = ledger?.totals.ga;
  if (gaTotals) gaTotals.oneOrder = orderNote(largest, gaTotals, gaTotals.prev);
  if (!ledger?.entries.some((e) => e.source === 'snippet')) return ledger;
  // The snippet's records thank-you pages counted (00616), by their ids: the newest of the
  // range, as many as the ledger lists, through the conversions index.
  let pages = supabase
    .from('ai_traffic_events')
    .select('id')
    .eq('brand_id', brandId)
    .eq('kind', 'conversion')
    .eq('origin', 'page');
  if (from) pages = pages.gte('occurred_at', from);
  if (to) pages = pages.lt('occurred_at', to);
  const { data: pageRows, error: pagesError } = await pages
    .order('occurred_at', { ascending: false })
    .limit(limit);
  // Without them the records read as the snippet's, as they are.
  if (pagesError) console.error('[traffic] thank-you page records read failed', pagesError);
  return markThankYouPages(ledger, new Set((pagesError ? [] : (pageRows ?? [])).map((r) => r.id)));
}

/**
 * Revenue ledger › AI revenue on changed pages (00620): the changes the
 * Proof Engine logged with a page address in the last 90 days, each with the
 * AI orders, forms and deals on its page in the 30 days before it went live
 * and the 30 days after it (lib/ai-ledger-changes.ts). The page's date range
 * doesn't apply: the windows are the change's own. HubSpot's deals are the
 * plan's crm_integrations, as the ledger's. Null for a brand the person
 * can't see.
 */
export async function getTrafficChangeRevenue(brandId: string): Promise<AiChangeRevenue | null> {
  const supabase = await dbClient();
  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('organization_id')
    .eq('id', brandId)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand?.organization_id) return null;
  const deals = hasFeature(
    await getOrgPlan(brand.organization_id as string, supabase),
    'crm_integrations',
  );
  const [{ data, error }, gaCurrency] = await Promise.all([
    supabase.rpc('ai_revenue_by_change', {
      p_brand_id: brandId,
      p_shipped_from: new Date(Date.now() - CHANGE_REVENUE_DAYS * 86_400_000).toISOString(),
      p_deals: deals,
      p_limit: CHANGE_REVENUE_LIMIT,
    }),
    readGaCurrency(supabase, brandId),
  ]);
  if (error) throw new Error(error.message);
  return parseChangeRevenue(data, gaCurrency);
}

/** The Revenue ledger's first step: the brand's AI visibility score for the range. */
export interface TrafficVisibility {
  /** 0–100, one decimal: the Visibility page's AI visibility score. */
  score: number;
  /** In points against as many days before; null for all time, or without answers then. */
  change: number | null;
}

/**
 * The first step of the Revenue ledger's strip, from score to revenue: the
 * brand's AI visibility score over the whole UTC days the range touches, and
 * its change against as many days before. Read from the daily rollups, as
 * Portfolio reads a week (ai_visibility_aggregates_daily), with the score's
 * own formula; as the person, so RLS decides the brand. Null without answers
 * in the range: the strip then leaves the step out.
 */
export async function getTrafficVisibility(
  brandId: string,
  window: TrafficDateWindow | undefined,
): Promise<TrafficVisibility | null> {
  const supabase = await dbClient();
  const { from, to } = resolveTrafficWindow(window);
  const days = coveringDayWindow(from, to ?? new Date().toISOString());
  if (!days) return null;
  const scoreOf = async (d: DayWindow) => {
    const { data, error } = await supabase.rpc('ai_visibility_aggregates_daily', {
      p_brand_id: brandId,
      p_day_from: d.dayFrom,
      p_day_to: d.dayTo,
    });
    if (error) throw new Error(error.message);
    const row = (data ?? {}) as {
      answers?: number;
      mention_answers?: number;
      citation_answers?: number;
      position_factor?: number | null;
    };
    return computeAiVisibilityScore({
      answers: Number(row.answers ?? 0),
      mentionAnswers: Number(row.mention_answers ?? 0),
      citationAnswers: Number(row.citation_answers ?? 0),
      positionFactor:
        row.position_factor === null || row.position_factor === undefined
          ? null
          : Number(row.position_factor),
    });
  };
  const [score, before] = await Promise.all([
    scoreOf(days),
    days.dayFrom ? scoreOf(deltaDayWindows(days).prev) : null,
  ]);
  if (score === null) return null;
  return {
    score,
    change: before === null ? null : Math.round((score - before) * 10) / 10,
  };
}

/** Analytics' engagement figures for one group of sessions (AT-005). */
export interface TrafficEngagement {
  sessions: number;
  engagedSessions: number;
  keyEvents: number;
  /** Sessions with at least one key event: the key event rate is this over sessions. */
  keyEventSessions: number;
}

/**
 * The Google side of the AI Traffic KPI cards (AT-017, spec §3.2): from
 * Analytics, all sessions and the AI channel's sessions, engaged sessions
 * and key events; from Search Console, clicks against the period before.
 * Each is asked for only when its source has data for the brand.
 */

export interface TrafficGoogleTotals {
  ga: {
    sessions: number;
    aiSessions: number;
    aiEngagedSessions: number;
    aiKeyEvents: number;
    aiKeyEventSessions: number;
    /** AI sessions' purchase revenue; 0 without e-commerce. */
    aiRevenue: number;
    /** The currency it is in (00758); null while it isn't known. */
    currency: string | null;
    /** Google organic (the Organic Search channel), the page's comparison (AT-005). */
    organic: TrafficEngagement;
  } | null;
  gsc: {
    /** The days the clicks cover; no first day for all time. */
    since: string | null;
    until: string;
    clicks: number;
    /** The same-length period before; null for all time. */
    prevClicks: number | null;
    /**
     * The range's first day Google is still collecting (00685): its clicks
     * from that day on can still grow. Null when every day is final.
     */
    provisionalFrom: string | null;
    /**
     * The 24-hour range's clicks are Google's latest 24 reported hours
     * (00685), as Search Console's own "24 hours" view counts them, rather
     * than its latest day; such hours are always provisional.
     */
    hourly: boolean;
  } | null;
  /**
   * What AI visits are worth (00570), for the first card and the section
   * under the cards: only when asked for (`value`).
   */
  value?: TrafficAiValue | null;
  /**
   * HubSpot's AI-sourced deals won in the range, read with the value on a
   * plan with crm_integrations; null with none, or when the read failed.
   */
  wonDeals?: WonDeals | null;
}

/** The most won deals the first card's line sums. */
const WON_DEALS_LIMIT = 2000;

/**
 * HubSpot's AI-sourced deals closed won on the range's days (00520), as the
 * Revenue ledger reads them: only on a plan with crm_integrations. A brand
 * that never connected HubSpot has none, so this costs one small read. Null
 * with none; errors are logged and read as none, as the AI value's are.
 */
async function readWonDeals(
  supabase: Awaited<ReturnType<typeof dbClient>>,
  brandId: string,
  since: string | null,
  until: string,
): Promise<WonDeals | null> {
  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('organization_id')
    .eq('id', brandId)
    .maybeSingle();
  if (brandError || !brand?.organization_id) return null;
  const plan = await getOrgPlan(brand.organization_id as string, supabase);
  if (!hasFeature(plan, 'crm_integrations')) return null;
  const end = new Date(Date.parse(`${until}T00:00:00Z`) + 86_400_000).toISOString();
  let query = supabase
    .from('hubspot_ai_deals')
    .select('amount, currency')
    .eq('brand_id', brandId)
    .eq('is_won', true)
    .lt('close_date', end);
  if (since) query = query.gte('close_date', `${since}T00:00:00.000Z`);
  const { data, error } = await query.limit(WON_DEALS_LIMIT);
  if (error) {
    console.error('[traffic] won deals read failed', error.message);
    return null;
  }
  return wonDealsOf(data ?? []);
}

/** Hourly clicks older than this are a sync that stopped: the card reads days instead. */
const HOURLY_STALE_MS = 2 * 86_400_000;

type HourRow = { since: string; until: string; clicks: number; prev_clicks: number | null };

/** gsc_hourly_totals' row when its latest hour is recent; null otherwise. */
function freshHours(row: HourRow | null): HourRow | null {
  if (!row?.until || !row.since) return null;
  const until = Date.parse(row.until);
  return Number.isFinite(until) && Date.now() - until <= HOURLY_STALE_MS ? row : null;
}

export async function getTrafficGoogleTotals(
  brandId: string,
  window: TrafficDateWindow,
  opts: {
    ga: boolean;
    gsc: boolean;
    /**
     * Short ranges read Search Console's latest reported day(s) — 1 for the
     * 24-hour range, 7 for the week — because Google reports about two days
     * late (spec §3.01). Null reads the range as it is.
     */
    gscLatestDays: number | null;
    /** Also what AI visits are worth: revenue, conversions, by day, assistant and page. */
    value?: boolean;
    /** Landing pages the value lists (default 10). */
    valuePages?: number;
  },
): Promise<TrafficGoogleTotals> {
  const supabase = await dbClient();
  // Both sources store whole days, so the range goes as its first and last.
  const since = utcDay(window.dateFrom) ?? null;
  const until = utcDay(window.dateTo) ?? new Date().toISOString().slice(0, 10);
  const shift = (day: string, days: number) =>
    new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

  const [ga, gsc, hourly, value, wonDeals, currency, orders] = await Promise.all([
    opts.ga
      ? supabase
          .rpc('ga_traffic_totals', { p_brand_id: brandId, p_since: since, p_until: until })
          .single()
      : null,
    opts.gsc
      ? supabase
          .rpc('gsc_click_totals', {
            p_brand_id: brandId,
            p_since: opts.gscLatestDays ? shift(until, 1 - opts.gscLatestDays) : since,
            p_until: until,
            p_latest: Boolean(opts.gscLatestDays),
          })
          .single()
      : null,
    // The 24-hour range reads Google's latest 24 hours when it has them (00685).
    opts.gsc && opts.gscLatestDays === 1
      ? supabase.rpc('gsc_hourly_totals', { p_brand_id: brandId }).maybeSingle()
      : null,
    // In the same request as the totals, so the card and the section add no
    // read. Without Analytics too: the snippet's and Shopify's orders count.
    opts.value
      ? supabase.rpc('ga_ai_value', {
          p_brand_id: brandId,
          p_since: since,
          p_until: until,
          p_limit: opts.valuePages ?? 10,
        })
      : null,
    // HubSpot's won deals, for a line on the same card: never added to revenue.
    opts.value ? readWonDeals(supabase, brandId, since, until).catch(() => null) : null,
    opts.ga || opts.value ? readGaCurrency(supabase, brandId) : null,
    // Whether one large order makes the revenue or its change.
    opts.value ? readLargestOrders(supabase, brandId, since, until) : null,
  ]);
  if (ga?.error) throw new Error(ga.error.message);
  if (gsc?.error) throw new Error(gsc.error.message);
  // The hours are extra: without them (none read yet, or the read failed)
  // the card shows the latest day, as before.
  if (hourly?.error) console.error('[traffic] gsc_hourly_totals read failed', hourly.error.message);
  // The AI value read is extra: if it fails (ga_ai_value not applied yet,
  // 00570, or a slow read), the first card shows "—" and the rest of the
  // Google totals still load.
  if (value?.error) console.error('[traffic] ga_ai_value read failed', value.error.message);

  const aiValue = value && !value.error ? parseAiValue(value.data, currency) : null;
  if (aiValue && orders) {
    const figures = (f: { revenue: number; transactions: number }) => ({
      revenue: f.revenue,
      purchases: f.transactions,
    });
    aiValue.oneOrder = orderNote(
      orders,
      figures(aiValue.ai),
      aiValue.prev ? figures(aiValue.prev) : null,
    );
  }

  const gaRow = ga?.data;
  const gscRow = gsc?.data;
  const hourRow = hourly && !hourly.error ? freshHours(hourly.data) : null;
  return {
    ga: gaRow
      ? {
          sessions: Number(gaRow.sessions) || 0,
          aiSessions: Number(gaRow.ai_sessions) || 0,
          aiEngagedSessions: Number(gaRow.ai_engaged_sessions) || 0,
          aiKeyEvents: Number(gaRow.ai_key_events) || 0,
          aiKeyEventSessions: Number(gaRow.ai_key_event_sessions) || 0,
          aiRevenue: Number(gaRow.ai_revenue) || 0,
          currency,
          organic: {
            sessions: Number(gaRow.organic_sessions) || 0,
            engagedSessions: Number(gaRow.organic_engaged_sessions) || 0,
            keyEvents: Number(gaRow.organic_key_events) || 0,
            keyEventSessions: Number(gaRow.organic_key_event_sessions) || 0,
          },
        }
      : null,
    gsc: hourRow
      ? {
          since: hourRow.since.slice(0, 10),
          until: hourRow.until.slice(0, 10),
          clicks: Number(hourRow.clicks) || 0,
          prevClicks: hourRow.prev_clicks === null ? null : Number(hourRow.prev_clicks) || 0,
          provisionalFrom: hourRow.since.slice(0, 10),
          hourly: true,
        }
      : gscRow
        ? {
            since: gscRow.since,
            until: gscRow.until ?? until,
            clicks: Number(gscRow.clicks) || 0,
            prevClicks: gscRow.prev_clicks === null ? null : Number(gscRow.prev_clicks) || 0,
            provisionalFrom: gscRow.provisional_from ?? null,
            hourly: false,
          }
        : null,
    ...(value ? { value: aiValue } : {}),
    ...(opts.value ? { wonDeals } : {}),
  };
}

/** The Google side of the trend's "vs Google clicks" view (AT-008), by UTC day. */
export interface TrafficGoogleTrend {
  /** Search Console clicks on the days it has rows for. */
  clicks: { day: string; clicks: number }[];
  /** The first day Search Console has rows for the brand; null with none. */
  firstDay: string | null;
  /** The latest day Google has reported; null with none. */
  lastDay: string | null;
  /** The days actions entered the Action Center or prompts were added. */
  markers: { day: string; actions: number; prompts: number }[];
}

/**
 * Search Console clicks and the event markers for the trend's "vs Google
 * clicks" view (AT-008, spec §3.3; 00180), between two UTC days. The AI
 * line is the page's own trend.
 */
export async function getTrafficGoogleTrend(
  brandId: string,
  since: string,
  until: string,
): Promise<TrafficGoogleTrend> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('ai_traffic_google_trend', {
    p_brand_id: brandId,
    p_since: since,
    p_until: until,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const day = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    clicks: list(raw.clicks).map((r) => ({ day: String(r.day), clicks: n(r.clicks) })),
    firstDay: day(raw.first_day),
    lastDay: day(raw.last_day),
    markers: list(raw.markers).map((r) => ({
      day: String(r.day),
      actions: n(r.actions),
      prompts: n(r.prompts),
    })),
  };
}

/** A page whose Google impressions rose while its CTR fell (AT-008). */
export interface GooglePageRow {
  /** The page's path, as the Pages section names it. */
  page: string;
  /** One full URL Search Console reported for it. */
  url: string;
  impressions: number;
  prevImpressions: number;
  clicks: number;
  prevClicks: number;
  /** A tracked prompt about the page, for its Positions panel; null with none. */
  promptId: string | null;
}

export interface TrafficGooglePages {
  /** The latest day Google has reported for the brand's pages; null with no page data yet. */
  lastDay: string | null;
  /** The days compared, ending on Google's latest; null for all time. */
  since: string | null;
  until: string | null;
  prevSince: string | null;
  prevUntil: string | null;
  /** The page history doesn't reach back to the period before: nothing is compared. */
  incomplete: boolean;
  /** Every page that qualifies; `rows` holds the first `limit`. */
  count: number;
  rows: GooglePageRow[];
}

/**
 * "Is AI taking Google clicks?" (AT-008, spec §3.6; 00181): pages whose
 * impressions rose 15% or more while their CTR fell 20% or more against the
 * period before, most clicks lost first. The window keeps the range's length
 * and ends on the latest day Google has reported (about two days late,
 * §3.01), so a short range compares whole reported days.
 */
export async function getTrafficGooglePages(
  brandId: string,
  window: TrafficDateWindow | undefined,
  { limit = 10 }: { limit?: number } = {},
): Promise<TrafficGooglePages> {
  const supabase = await dbClient();
  const { from, to } = resolveTrafficWindow(window);
  const { since, until } = googlePagesWindow(from, to);

  const { data, error } = await supabase.rpc('ai_traffic_google_pages', {
    p_brand_id: brandId,
    p_since: since,
    p_until: until,
    p_latest: true,
    p_min_impressions: GOOGLE_PAGES_MIN_IMPRESSIONS,
    p_limit: limit,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  const day = (v: unknown) => (typeof v === 'string' ? v : null);
  const list = Array.isArray(raw.rows) ? (raw.rows as Record<string, unknown>[]) : [];
  return {
    lastDay: day(raw.last_day),
    since: day(raw.since),
    until: day(raw.until),
    prevSince: day(raw.prev_since),
    prevUntil: day(raw.prev_until),
    incomplete: raw.incomplete === true,
    count: n(raw.count),
    rows: list.map((r) => ({
      page: String(r.page),
      url: String(r.url),
      impressions: n(r.impressions),
      prevImpressions: n(r.prev_impressions),
      clicks: n(r.clicks),
      prevClicks: n(r.prev_clicks),
      promptId: typeof r.prompt_id === 'string' ? r.prompt_id : null,
    })),
  };
}

/** A Google query no tracked prompt covers (AT-009). */
export interface UntrackedQuery {
  query: string;
  clicks: number;
  impressions: number;
}

export interface TrafficUntrackedQueries {
  /** The latest day Google has reported for the brand; null with no Search Console data. */
  lastDay: string | null;
  /** The days read, ending on Google's latest; no first day for all time. */
  since: string | null;
  until: string | null;
  /** Every untracked query with clicks; `rows` holds the first `limit`. */
  count: number;
  /** More queries had clicks than the server checks: `count` is a floor. */
  capped: boolean;
  rows: UntrackedQuery[];
}

/**
 * Google queries you don't track yet (AT-009, spec §3.6): the brand's
 * Search Console queries with clicks that no active prompt covers, most
 * clicks first, over the range's whole days ending on Google's latest
 * reported day (§3.01). The server decides "covers", by the rule Prompt
 * Suggestions uses for Google queries.
 */
export async function getUntrackedGoogleQueries(
  brandId: string,
  window: TrafficDateWindow | undefined,
  { limit = 10 }: { limit?: number } = {},
): Promise<TrafficUntrackedQueries> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const { from, to } = resolveTrafficWindow(window);
  const { since, until } = googlePagesWindow(from, to);
  const query = new URLSearchParams({ until, limit: String(limit) });
  if (since) query.set('since', since);
  const res = await fetch(
    `${API_BASE_URL}/api/prompts/untracked-queries/${encodeURIComponent(brandId)}?${query}`,
    { headers: { Authorization: `Bearer ${session.access_token}` } },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Server error: ${res.status}`);
  }
  const raw = (await res.json()) as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  const day = (v: unknown) => (typeof v === 'string' ? v : null);
  const list = Array.isArray(raw.rows) ? (raw.rows as Record<string, unknown>[]) : [];
  return {
    lastDay: day(raw.lastDay),
    since: day(raw.since),
    until: day(raw.until),
    count: n(raw.count),
    capped: raw.capped === true,
    rows: list.map((r) => ({
      query: String(r.query),
      clicks: n(r.clicks),
      impressions: n(r.impressions),
    })),
  };
}

/** One type of AI bot in the bot report (AT-011): training, search index or user fetch. */
export interface BotTypeRow {
  type: 'training' | 'search' | 'user';
  hits: number;
  pages: number;
  lastSeen: string | null;
  /** The bots of this type seen, by key. */
  bots: string[];
}

export interface BotRow {
  bot: string;
  type: BotTypeRow['type'];
  hits: number;
  pages: number;
  lastSeen: string | null;
}

/** A page AI bots read, with when each type last read it. */
export interface BotPageRow {
  page: string;
  hits: number;
  trainingLast: string | null;
  searchLast: string | null;
  userLast: string | null;
}

export interface TrafficBots {
  /** The first day any bot was counted; null with none. */
  firstDay: string | null;
  lastSeen: string | null;
  types: BotTypeRow[];
  bots: BotRow[];
  pageCount: number;
  pages: BotPageRow[];
  /** Cited pages no search bot read in 30 days; null unless alertState is 'on'. */
  uncrawledCount: number | null;
  uncrawled: { page: string; citations: number }[] | null;
  /**
   * The search-bot alert: 'waiting' for 30 days of bot data, 'stale' while no
   * live connection has sent for 2 days or search hits went past the month's
   * cap (the pages read would drain and list every cited page), else 'on'.
   */
  alertState: 'waiting' | 'stale' | 'on';
  /** The day the search-bot alert starts, 30 days after the first request. */
  alertFrom: string | null;
  /** The first day the report covers: "All time" is the last 90 days. */
  since: string | null;
}

/**
 * AI bots reading the site (AT-011, spec §3.7; 00185): verified AI-bot hits
 * in the range by type and by bot, the most read pages with each type's
 * last read, and the cited pages no search bot read in the last 30 days.
 */
export async function getTrafficBots(
  brandId: string,
  window: TrafficDateWindow | undefined,
  { limit = 10 }: { limit?: number } = {},
): Promise<TrafficBots> {
  const supabase = await dbClient();
  const { from, to } = resolveTrafficWindow(window);
  const { data, error } = await supabase.rpc('ai_bot_report', {
    p_brand_id: brandId,
    p_since: utcDay(from) ?? null,
    p_until: utcDay(to) ?? new Date().toISOString().slice(0, 10),
    p_limit: limit,
  });
  if (error) throw new Error(error.message);
  const raw = (data ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    firstDay: str(raw.first_day),
    lastSeen: str(raw.last_seen),
    types: list(raw.types).map((r) => ({
      type: r.type as BotTypeRow['type'],
      hits: n(r.hits),
      pages: n(r.pages),
      lastSeen: str(r.last_seen),
      bots: Array.isArray(r.bots) ? (r.bots as string[]) : [],
    })),
    bots: list(raw.bots).map((r) => ({
      bot: String(r.bot),
      type: r.type as BotTypeRow['type'],
      hits: n(r.hits),
      pages: n(r.pages),
      lastSeen: str(r.last_seen),
    })),
    pageCount: n(raw.page_count),
    pages: list(raw.pages).map((r) => ({
      page: String(r.page),
      hits: n(r.hits),
      trainingLast: str(r.training_last),
      searchLast: str(r.search_last),
      userLast: str(r.user_last),
    })),
    uncrawledCount: raw.uncrawled_count == null ? null : n(raw.uncrawled_count),
    uncrawled: Array.isArray(raw.uncrawled)
      ? list(raw.uncrawled).map((r) => ({ page: String(r.page), citations: n(r.citations) }))
      : null,
    alertState:
      raw.alert_state === 'on' || raw.alert_state === 'stale' ? raw.alert_state : 'waiting',
    alertFrom: str(raw.alert_from),
    since: str(raw.since),
  };
}

/** What went wrong for a bot (00704): refused, no such page, or the server failing. */
export type BotErrorKind = 'blocked' | 'missing' | 'server';

/** A page a type of AI bot got an error on, and hasn't read since (#3834). */
export interface BotErrorRow {
  page: string;
  type: BotTypeRow['type'];
  kind: BotErrorKind;
  /** The latest error's status. */
  status: number;
  hits: number;
  lastAt: string;
  /** The last time this type of bot read the page, before the error; null when not in 90 days. */
  lastOkAt: string | null;
  /** The bots that got it, by key. */
  bots: string[];
  /** The open action made from it, if any. */
  action: { id: string; actionNo: number; brandNo: number | null } | null;
}

export interface TrafficBotErrors {
  /** The days read, UTC: at most the last 90, as long as requests are kept. */
  since: string;
  until: string;
  /** Requests kept in detail in the range, and those sent without a status. */
  requests: number;
  noStatus: number;
  /** Days of the range with requests past the month's cap, kept without a status. */
  unkeptDays: number;
  pages: number;
  hits: number;
  /** Of the hits, those of bots fetching for a person's question. */
  userHits: number;
  counts: Record<BotErrorKind, number>;
  rows: BotErrorRow[];
}

/** The most rows the card reads; the counts cover every one. */
const BOT_ERROR_ROWS = 100;

/**
 * Where AI bots get stuck (#3834, 00704): the pages a verified AI bot got a
 * 401, 403, 404, 410, 429 or 5xx on in the range and hasn't read since, each
 * with its open action. Null for a brand the person can't access.
 */
export async function getTrafficBotErrors(
  brandId: string,
  window: TrafficDateWindow | undefined,
): Promise<TrafficBotErrors | null> {
  const supabase = await dbClient();
  const { from, to } = resolveTrafficWindow(window);
  const [errors, actions] = await Promise.all([
    supabase.rpc('ai_bot_errors', {
      p_brand_id: brandId,
      p_since: utcDay(from) ?? null,
      p_until: utcDay(to) ?? null,
      p_limit: BOT_ERROR_ROWS,
    }),
    supabase
      .from('actions')
      .select('id, action_no, brand_no, payload')
      .eq('brand_id', brandId)
      .eq('kind', 'bot_errors')
      .in('status', ['new', 'in_progress', 'on_hold'])
      .is('deleted_at', null)
      .limit(500),
  ]);
  if (errors.error) throw new Error(errors.error.message);
  if (actions.error) throw new Error(actions.error.message);
  if (!errors.data) return null;
  const raw = errors.data as Record<string, unknown>;
  const n = (v: unknown) => Number(v) || 0;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const counts = (raw.counts ?? {}) as Record<string, unknown>;
  const keyOf = (page: unknown, type: unknown, kind: unknown) => `${kind}|${type}|${page}`;
  const open = new Map(
    (actions.data ?? []).map((a) => {
      const p = (a.payload ?? {}) as Record<string, unknown>;
      return [
        keyOf(p.page, p.botType, p.errorKind),
        {
          id: a.id,
          actionNo: Number(a.action_no),
          brandNo: a.brand_no == null ? null : Number(a.brand_no),
        },
      ];
    }),
  );
  return {
    since: String(raw.since),
    until: String(raw.until),
    requests: n(raw.requests),
    noStatus: n(raw.no_status),
    unkeptDays: n(raw.unkept_days),
    pages: n(raw.pages),
    hits: n(raw.hits),
    userHits: n(raw.user_hits),
    counts: { blocked: n(counts.blocked), missing: n(counts.missing), server: n(counts.server) },
    rows: (Array.isArray(raw.rows) ? (raw.rows as Record<string, unknown>[]) : []).map((r) => ({
      page: String(r.page),
      type: r.type as BotErrorRow['type'],
      kind: r.kind as BotErrorKind,
      status: n(r.status),
      hits: n(r.hits),
      lastAt: String(r.last_at),
      lastOkAt: str(r.last_ok_at),
      bots: Array.isArray(r.bots) ? r.bots.map(String) : [],
      action: open.get(keyOf(r.page, r.type, r.kind)) ?? null,
    })),
  };
}

/**
 * "Add" on Where AI bots get stuck: the row as one action. The server reads
 * the row again, so one that left the list isn't added; the same row added
 * again returns the open action.
 */
export async function sendBotErrorToActionCenter(
  brandId: string,
  row: Pick<BotErrorRow, 'page' | 'type' | 'kind'>,
): Promise<
  | { actionId: string; actionNo: number; brandNo?: number | null; created: boolean }
  | { error: string; code?: string; status?: number }
> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { error: 'Not authenticated' };

  const res = await fetch(`${API_BASE_URL}/api/action-center/bot-errors`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ brandId, page: row.page, type: row.type, kind: row.kind }),
  });

  // Returned, not thrown: a thrown error's message is masked in production.
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    return {
      error: body.details || body.error || `Server error: ${res.status}`,
      ...(typeof body.code === 'string' ? { code: body.code } : {}),
      status: res.status,
    };
  }
  return res.json();
}
