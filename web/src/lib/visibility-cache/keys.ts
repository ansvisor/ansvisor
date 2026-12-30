import { LOST_PERIODS } from '@/lib/lost-prompts';
import type { VisibilityRead } from '@/lib/visibility-reads';

/**
 * The Visibility result cache's keys: each cached read's arguments reduced
 * to what its answer depends on, so two requests share an entry only when a
 * live read would answer both the same. Null when the window moves with the
 * clock (a rolling 24h read from the raw answers): there is no stable key,
 * and the read goes live.
 *
 * The cache adds the brand, its data version (version.ts) and today's UTC
 * day to every key, so "7 days" (which counts today) and open-ended windows
 * roll over at midnight on their own.
 */

const DAY_MS = 86_400_000;

/** How close (in days) to a whole-day boundary a window may be before it isn't cached. */
const EDGE_DAYS = 10 / (24 * 60);

const BARE_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_START = /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0+)?Z$/;
const DAY_END = /^\d{4}-\d{2}-\d{2}T23:59:59(?:\.9+)?Z$/;

/** An absent bound, a bare day, or a UTC day's first or last moment. */
export function dayAligned(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  return (
    typeof value === 'string' &&
    (BARE_DAY.test(value) || DAY_START.test(value) || DAY_END.test(value))
  );
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const obj = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** A scalar filter as the read passes it on: empty and absent are the same "no filter". */
const scalar = (value: unknown): string | number | boolean | null => {
  if (value === undefined || value === null || value === '') return null;
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? value
    : null;
};

/** A list filter: absent and empty are the same "no filter". */
const list = (value: unknown): string[] | null =>
  Array.isArray(value) && value.length > 0 ? value.map((v) => String(v)) : null;

/** A day window ({dayFrom, dayTo}) as given. */
const dayWindow = (value: unknown) => {
  const w = obj(value);
  return w ? { dayFrom: scalar(w.dayFrom), dayTo: scalar(w.dayTo) } : null;
};

// ─── Overview ────────────────────────────────────────────────────────────────

/**
 * The Overview's windowed figures, from the filters getInsightsData resolved
 * (the 24h preset already anchored to the run ledger). A window given as
 * whole days, or anchored to a completed run, is stable; a timestamp that
 * falls inside a day (24h before any run completed) is not.
 */
export function insightsWindowKey(
  filters: {
    model?: string;
    region?: string;
    topicId?: string;
    stage?: string;
    dateFrom?: string;
    dateTo?: string;
    days?: { dayFrom?: string; dayTo?: string };
    previousDays?: { dayFrom?: string; dayTo?: string };
    samePrompts?: boolean;
    compare?: boolean;
  },
  anchored: boolean,
): unknown | null {
  if (!anchored && (!dayAligned(filters.dateFrom) || !dayAligned(filters.dateTo))) return null;
  return {
    model: scalar(filters.model),
    region: scalar(filters.region),
    topicId: scalar(filters.topicId),
    // The funnel stage only when there is one, so the keys without stay as they were.
    ...(filters.stage ? { stage: filters.stage } : {}),
    dateFrom: scalar(filters.dateFrom),
    dateTo: scalar(filters.dateTo),
    days: dayWindow(filters.days),
    previousDays: dayWindow(filters.previousDays),
    samePrompts: filters.samePrompts !== false,
    // Compared with a period of the person's own (#4236): the trend has its line too.
    ...(filters.compare ? { compare: true } : {}),
  };
}

// ─── Mentions ────────────────────────────────────────────────────────────────

/**
 * The window mentions_overview, mentions_list and mentions_perception (00434)
 * read: from two days up, whole UTC days, `v_days` of them ending on the UTC
 * day of `to` (now when absent), with an hour of slack, so a rolling "30 days"
 * started a moment ago is the same window all day. Under two days they read
 * the answers between the exact bounds, which move with the clock: null.
 * Null too within EDGE_DAYS of where the database could round the other way.
 */
export function mentionsWindowKey(query: unknown, now: number): unknown | null {
  const q = obj(query);
  if (!q || typeof q.from !== 'string') return null;
  const fromMs = Date.parse(q.from);
  const toGiven = typeof q.to === 'string' && q.to !== '';
  const toMs = toGiven ? Date.parse(q.to as string) : now;
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return null;
  const span = (toMs - Math.min(fromMs, toMs)) / DAY_MS - 1 / 24;
  const days = Math.max(1, Math.ceil(span));
  if (days < 2) return null;
  const frac = span - Math.floor(span);
  if (frac < EDGE_DAYS || frac > 1 - EDGE_DAYS) return null;
  if (!toGiven) {
    const intoDay = (now % DAY_MS) / DAY_MS;
    if (intoDay < EDGE_DAYS || intoDay > 1 - EDGE_DAYS) return null;
  }
  const search = typeof q.search === 'string' ? q.search.trim().toLowerCase() : '';
  return {
    days,
    dayTo: utcDay(toMs),
    // mentions_perception answers an open window's defaults from its snapshot.
    open: !toGiven,
    platform: scalar(q.platform),
    region: scalar(q.region),
    topicId: scalar(q.topicId),
    search: search || null,
  };
}

function mentionsListKey(args: unknown[], now: number): unknown | null {
  const window = mentionsWindowKey(args[0], now);
  const table = obj(args[1]);
  if (!window || !table) return null;
  const page = typeof args[2] === 'number' && Number.isFinite(args[2]) ? args[2] : 0;
  return {
    window,
    sentiment: scalar(table.sentiment),
    competitor: scalar(table.competitor),
    sort: scalar(table.sort),
    group: scalar(table.group),
    // Only when chosen, so the keys without stay as they were.
    ...(table.place ? { place: scalar(table.place) } : {}),
    ...(table.form ? { form: scalar(table.form) } : {}),
    ...(table.language ? { language: scalar(table.language) } : {}),
    page: Math.max(0, Math.trunc(page)),
  };
}

// ─── Citations ───────────────────────────────────────────────────────────────

const CITATION_PRESETS = ['24h', '7d', '30d', '90d', 'all', 'custom'];

/**
 * getCitationsOverview's and getCitationGaps' filters. The daily rollups
 * answer by preset (rollupDayWindow): 7/30/90 days end today, 24h is the
 * latest completed run's days (in the data version), custom is its days. A
 * single prompt is read from the raw answers, over a window that moves with
 * the clock for every preset but All time and a custom range: null then.
 */
export function citationsFiltersKey(filters: unknown): unknown | null {
  const f = obj(filters);
  if (!f || typeof f.datePreset !== 'string' || !CITATION_PRESETS.includes(f.datePreset)) {
    return null;
  }
  const preset = f.datePreset;
  const promptIds = list(f.promptIds);
  if (promptIds && preset !== 'all' && preset !== 'custom') return null;
  const custom = preset === 'custom';
  if (custom && (!dayAligned(f.dateFrom) || !dayAligned(f.dateTo))) return null;
  return {
    preset,
    dateFrom: custom ? scalar(f.dateFrom) : null,
    dateTo: custom ? scalar(f.dateTo) : null,
    platforms: list(f.platforms),
    regions: list(f.regions),
    topicIds: list(f.topicIds),
    promptIds,
    sourceScope: scalar(f.sourceScope),
  };
}

// ─── Lost ────────────────────────────────────────────────────────────────────

/**
 * Lost's filters: its period, country and topic. A period getLostPrompts
 * doesn't know reads the week, so it shares the week's entry.
 */
export function lostFiltersKey(filters: unknown): unknown {
  const f = obj(filters);
  const period = (LOST_PERIODS as readonly unknown[]).includes(f?.period) ? f?.period : 'week';
  return { period, region: scalar(f?.region), topicId: scalar(f?.topicId) };
}

// ─── The route's cached reads ────────────────────────────────────────────────

/**
 * The /api/visibility/read reads the cache serves, each with its key from
 * the arguments after the brand. The Overview's figures are cached inside
 * getInsightsData instead (its quota and "has any data" stay live).
 */
export const CACHED_VISIBILITY_READS: Partial<
  Record<VisibilityRead, (args: unknown[], now: number) => unknown | null>
> = {
  filterOptions: () => ({}),
  mentionsOverview: (args, now) => mentionsWindowKey(args[0], now),
  mentionsList: mentionsListKey,
  mentionsAnswerPlace: (args, now) => mentionsWindowKey(args[0], now),
  mentionsAnswerForms: (args, now) => mentionsWindowKey(args[0], now),
  mentionsAnswerLanguage: (args, now) => mentionsWindowKey(args[0], now),
  mentionsPerception: (args, now) => mentionsWindowKey(args[0], now),
  citationsOverview: (args) => citationsFiltersKey(args[0]),
  citationGaps: (args) => citationsFiltersKey(args[0]),
  ownCitedPages: (args) => citationsFiltersKey(args[0]),
  // Lost: each period ends on the brand's latest rollup day, which only a
  // run moves, and a run bumps the data version. The stored 30 days are
  // stored right after the run, while the brand is still settling.
  lostPrompts: (args) => lostFiltersKey(args[0]),
};
