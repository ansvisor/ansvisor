import { PLATFORM_LABELS } from '@/config/platform-labels';
import type { Citation } from '@/types';

/**
 * Visibility › Lost (development plan, item 5): the prompts the brand lost on
 * an engine, from visibility_lost_period (00598). A period compares two
 * windows of the same length, the latest ending on the brand's latest rollup
 * day: a day against the day before, 7 days against the 7 before, or 30
 * against 30. A cell is a prompt on one engine; it is lost when the brand
 * was named there in the earlier window and in the latest it isn't
 * ('gone'), or is named at least 2 places lower on average ('dropped').
 */

export type LostKind = 'gone' | 'dropped';

export const LOST_PERIODS = ['day', 'week', 'month'] as const;
export type LostPeriod = (typeof LOST_PERIODS)[number];

/** Each period's window length in days. */
export const LOST_PERIOD_DAYS: Record<LostPeriod, number> = { day: 1, week: 7, month: 30 };

/**
 * The period a date range from the other Visibility tabs opens on (`range`
 * in the address), or null for one with no match.
 */
export function periodForRange(range: string): LostPeriod | null {
  return range === '24h' ? 'day' : range === '7d' ? 'week' : range === '30d' ? 'month' : null;
}

/** A window's answers on a cell: how many, how many named the brand, and where (1 = first). */
export interface LostSide {
  answers: number;
  mentions: number;
  /** The average place the brand was named at; null when it wasn't named. */
  position: number | null;
}

/** The live competitor that took the brand's place on a cell. */
export interface LostRival {
  competitorId: string;
  name: string;
  /** The latest window's answers naming it there, and the earlier one's. */
  mentions: number;
  beforeMentions: number;
}

export interface LostCell {
  promptId: string;
  text: string;
  platform: string;
  kind: LostKind;
  before: LostSide;
  now: LostSide;
  rival: LostRival | null;
}

/** How many days of each window hold answers, and the brand's first tracked day. */
export interface LostCoverage {
  nowDays: number;
  beforeDays: number;
  firstDay: string | null;
}

export interface LostPrompts {
  period: LostPeriod;
  /** The window length in days (1, 7 or 30). */
  days: number;
  /** False while a rollup row read predates its newer columns (refresh_insights_daily). */
  complete: boolean;
  /** The latest window's last day, `YYYY-MM-DD`; null with no data yet. */
  asOf: string | null;
  /** The brand's latest rollup day: later than `asOf` when a stored 30 days are a day behind. */
  latestDay: string | null;
  cells: LostCell[];
  /** The earlier window's lost cells (against the one before it), and how many are back. */
  lastWeekLost: number;
  regained: number;
  /** Null from a database before 00598. */
  coverage: LostCoverage | null;
  /** When stored 30 days were counted (00598); null when read live. */
  storedAt: string | null;
  /** A large brand's 30 days, not stored yet. */
  preparing: boolean;
  /** 30 days with a country or topic, for a brand too large to read them live. */
  tooLarge: boolean;
}

const obj = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const count = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

const place = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function parseSide(raw: unknown): LostSide {
  const side = obj(raw);
  return {
    answers: count(side?.answers),
    mentions: count(side?.mentions),
    position: place(side?.position),
  };
}

function parseRival(raw: unknown): LostRival | null {
  const rival = obj(raw);
  const competitorId = text(rival?.competitor_id);
  const name = text(rival?.name);
  if (!rival || !competitorId || !name) return null;
  return {
    competitorId,
    name,
    mentions: count(rival.mentions),
    beforeMentions: count(rival.before_mentions),
  };
}

function parseCell(raw: unknown): LostCell | null {
  const cell = obj(raw);
  const promptId = text(cell?.prompt_id);
  const platform = text(cell?.platform);
  const kind = cell?.kind;
  if (!cell || !promptId || !platform || (kind !== 'gone' && kind !== 'dropped')) return null;
  return {
    promptId,
    text: text(cell.text),
    platform,
    kind,
    before: parseSide(cell.before),
    now: parseSide(cell.now),
    rival: parseRival(cell.rival),
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayText = (value: unknown): string | null => {
  const day = text(value);
  return DAY.test(day) ? day : null;
};

function parseCoverage(raw: unknown): LostCoverage | null {
  const coverage = obj(raw);
  if (!coverage) return null;
  return {
    nowDays: count(coverage.now_days),
    beforeDays: count(coverage.before_days),
    firstDay: dayText(coverage.first_day),
  };
}

/**
 * visibility_lost_period's answer (or visibility_lost_prompts', the week,
 * from a database before 00598); null for no answer (no access).
 */
export function parseLostPrompts(raw: unknown): LostPrompts | null {
  const data = obj(raw);
  if (!data) return null;
  const period = (LOST_PERIODS as readonly unknown[]).includes(data.period)
    ? (data.period as LostPeriod)
    : 'week';
  const storedAt = text(data.stored_at);
  return {
    period,
    days: LOST_PERIOD_DAYS[period],
    complete: data.complete !== false,
    asOf: dayText(data.as_of),
    latestDay: dayText(data.latest_day),
    cells: Array.isArray(data.cells)
      ? data.cells.map(parseCell).filter((c): c is LostCell => c !== null)
      : [],
    lastWeekLost: count(data.last_week_lost),
    regained: count(data.regained),
    coverage: parseCoverage(data.coverage),
    storedAt: storedAt && !Number.isNaN(Date.parse(storedAt)) ? storedAt : null,
    preparing: data.preparing === true,
    tooLarge: data.too_large === true,
  };
}

const DAY_MS = 86_400_000;

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The two windows compared, each its first and last day (UTC), from the
 * latest window's last day and the window length (7 unless given).
 */
export function lostWindows(
  asOf: string,
  days = 7,
): {
  now: { from: string; to: string };
  before: { from: string; to: string };
} {
  const end = Date.parse(`${asOf}T00:00:00Z`);
  return {
    now: { from: dayOf(end - (days - 1) * DAY_MS), to: asOf },
    before: { from: dayOf(end - (2 * days - 1) * DAY_MS), to: dayOf(end - days * DAY_MS) },
  };
}

/**
 * How the copy names the pair: `today` for a day whose latest window is
 * today (UTC, as the rollup days), `day` for an earlier day, else the
 * period; with each window's days as shown ("Dec 9", "Dec 3 – Dec 9").
 */
export type LostWindowWord = 'today' | 'day' | 'week' | 'month';

// A type, not an interface, so it passes as a message's values.
export type LostWords = {
  w: LostWindowWord;
  now: string;
  before: string;
};

/** Today's UTC day, `YYYY-MM-DD`, as the rollup days count it. */
export const utcToday = (): string => new Date().toISOString().slice(0, 10);

export function windowWord(period: LostPeriod, asOf: string, today: string): LostWindowWord {
  if (period !== 'day') return period;
  return asOf === today ? 'today' : 'day';
}

/**
 * Whether the earlier window holds enough answers to compare: `none` when it
 * holds none (tracking began later), `thin` when under half its days do,
 * `partial` when some don't, else `full` (also with no coverage known).
 */
export type LostCoverageLevel = 'none' | 'thin' | 'partial' | 'full';

export function coverageLevel(data: Pick<LostPrompts, 'coverage' | 'days'>): LostCoverageLevel {
  if (!data.coverage) return 'full';
  const { beforeDays } = data.coverage;
  if (beforeDays === 0) return 'none';
  if (beforeDays * 2 < data.days) return 'thin';
  return beforeDays < data.days ? 'partial' : 'full';
}

/**
 * Whether tracking began after the earlier window's first day, so its start
 * explains (some of) the window's days without answers. When it began
 * before, those days are gaps in tracking and the note gives no reason.
 */
export function trackingStartExplains(
  data: Pick<LostPrompts, 'asOf' | 'coverage' | 'days'>,
): boolean {
  const first = data.coverage?.firstDay;
  if (!first || !data.asOf) return false;
  return first > lostWindows(data.asOf, data.days).before.from;
}

export interface LostSummary {
  /** Lost cells (a prompt on one engine), and the prompts among them. */
  losses: number;
  prompts: number;
  /** The competitor that took the most lost cells, with how many. */
  topRival: { name: string; count: number } | null;
  /** The engine with the most lost cells. */
  topEngine: { platform: string; count: number } | null;
}

function top<T extends string>(values: T[]): { key: T; count: number } | null {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: { key: T; count: number } | null = null;
  for (const [key, n] of counts) {
    // Ties go to the first in the list (the cells come most lost first).
    if (!best || n > best.count) best = { key, count: n };
  }
  return best;
}

/** The figures above the list. */
export function summarizeLost(cells: LostCell[]): LostSummary {
  const rival = top(cells.flatMap((c) => (c.rival ? [c.rival.name] : [])));
  const engine = top(cells.map((c) => c.platform));
  return {
    losses: cells.length,
    prompts: new Set(cells.map((c) => c.promptId)).size,
    topRival: rival ? { name: rival.key, count: rival.count } : null,
    topEngine: engine ? { platform: engine.key, count: engine.count } : null,
  };
}

/** An engine's name, by the platform id answers are stored under. */
export const engineName = (platform: string): string => PLATFORM_LABELS[platform] ?? platform;

/** A row's key in the URL: the prompt and the engine. */
export const cellKey = (cell: Pick<LostCell, 'promptId' | 'platform'>): string =>
  `${cell.promptId}:${cell.platform}`;

/** The place a side shows: "#2", or null when the brand wasn't named. */
export function placeLabel(side: LostSide): string | null {
  return side.mentions > 0 && side.position !== null ? `#${Math.round(side.position)}` : null;
}

// ─── The two answers ─────────────────────────────────────────────────────────

/** One answer shown in the comparison: its passage, place and cited pages. */
export interface LostAnswer {
  id: string;
  createdAt: string;
  /** The passage around the name it is shown for, cut on whole words. */
  excerpt: string;
  /** Where the brand was named, 1 = first; null when it wasn't. */
  position: number | null;
  citations: Citation[];
}

export interface LostAnswers {
  /** The earlier window's newest answer naming the brand, and the latest window's newest. */
  before: LostAnswer | null;
  now: LostAnswer | null;
  /** The brand's names (its name and domains), for the highlight. */
  brandTerms: string[];
}

export type CitedMark = 'added' | 'removed' | 'kept';

export interface CitedPage {
  url: string;
  title: string;
  /** The page as shown: host and path, no scheme or `www.`. */
  label: string;
  mark: CitedMark;
}

/** A page's identity across answers: host without `www.`, path without its last slash; no query or hash. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '');
    return `${host}${path}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

function pages(citations: Citation[]): { url: string; title: string; key: string }[] {
  const seen = new Set<string>();
  const out: { url: string; title: string; key: string }[] = [];
  for (const c of citations) {
    if (!c || typeof c.url !== 'string' || !c.url) continue;
    const key = pageKey(c.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ url: c.url, title: typeof c.title === 'string' ? c.title : '', key });
  }
  return out;
}

/**
 * The pages each answer cites, marked against the other: a page the older
 * answer cited and the newer doesn't is removed, one only the newer cites is
 * added, and one both cite is kept.
 */
export function citedPages(
  before: Citation[],
  now: Citation[],
): { before: CitedPage[]; now: CitedPage[] } {
  const a = pages(before);
  const b = pages(now);
  const inA = new Set(a.map((p) => p.key));
  const inB = new Set(b.map((p) => p.key));
  return {
    before: a.map((p) => ({
      url: p.url,
      title: p.title,
      label: p.key,
      mark: inB.has(p.key) ? 'kept' : 'removed',
    })),
    now: b.map((p) => ({
      url: p.url,
      title: p.title,
      label: p.key,
      mark: inA.has(p.key) ? 'kept' : 'added',
    })),
  };
}
