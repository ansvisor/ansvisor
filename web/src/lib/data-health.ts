import type { DateRangePreset } from '@/components/filters/date-range-filter';
import { getDateRange } from '@/lib/date-range';
import type { FunnelStage } from '@/lib/funnel-stages';

/**
 * Data health on Insights (00568): per AI platform, the answers the brand's
 * tracked prompts should have brought in over the page's window, how many
 * came in, how many are missing and when the last one landed.
 *
 * One expected answer is one prompt × platform × location × UTC day on or
 * after the day the prompt was added; received counts those cells with an
 * answer, in the same unit, so it never passes expected. Plain helpers, kept
 * out of the 'use server' module that reads it.
 */

/** The page's filters the card follows: the window, the region, the topic and the funnel stage. */
export interface DataHealthFilters {
  datePreset: DateRangePreset;
  dateFrom: string;
  dateTo: string;
  region: string;
  topic: string;
  /** '' or absent: every stage. */
  stage?: FunnelStage | '';
}

/** What the read takes: whole UTC days (absent = open), the region, the topic and the stage. */
export interface DataHealthArgs {
  dayFrom?: string;
  dayTo?: string;
  /** The last day whose cells are due (00573); absent: up to yesterday. */
  completeTo?: string;
  /** Only prompts there were by then (ISO time, 00573); absent: every active one. */
  askedBefore?: string;
  region?: string;
  topicId?: string;
  stage?: FunnelStage;
}

/**
 * The page's last finished run (its tracking window): on the 24-hour view
 * the card counts that run alone, as every other number there does.
 * Undefined while the page hasn't read it yet.
 */
export interface DataHealthRun {
  /** The UTC day(s) the run touched; null before the brand's first run. */
  runDays?: { dayFrom?: string; dayTo?: string } | null;
  /** When it finished; null before the first. */
  lastRunAt: string | null;
  /**
   * The newest answer in that window: later than the run when prompts were
   * tracked after it (Track now, a new prompt's first answers).
   */
  answersUntil?: string | null;
}

export interface DataHealthRow {
  platform: string;
  expected: number;
  received: number;
  /**
   * Of received, the answers that came in the same day after the run left
   * their cell empty: the retry and catch-up (00692, 00693).
   */
  caughtUp: number;
  /** expected − received, never below 0: what is still empty after the catch-up. */
  missing: number;
  /** Received as a whole percent of expected; null when nothing was expected. */
  percent: number | null;
  /** ISO time of the newest answer in the window, or null. */
  lastAnswerAt: string | null;
}

export interface DataHealth {
  rows: DataHealthRow[];
  expected: number;
  received: number;
  caughtUp: number;
  missing: number;
  percent: number | null;
  /** The prompts behind the expected answers (00573); 0 from an older read. */
  prompts: number;
  /** Their prompt × location pairs: a prompt in two countries counts twice. */
  promptLocations: number;
}

/** The RPC's own row, as PostgREST returns it (bigints may come as strings). */
export interface DataHealthRpcRow {
  platform: string;
  expected: number | string | null;
  received: number | string | null;
  last_answer_at: string | null;
  /** The same on every row (00573); absent before it. */
  prompts?: number | string | null;
  prompt_locations?: number | string | null;
  /** Answers caught up the same day (00693); absent before it. */
  caught_up?: number | string | null;
}

/** The later of a run's end and the newest answer, as given. */
function latest(lastRunAt: string, answersUntil?: string | null): string {
  if (!answersUntil) return lastRunAt;
  return new Date(answersUntil).getTime() > new Date(lastRunAt).getTime()
    ? answersUntil
    : lastRunAt;
}

/**
 * The page's filters as the read's arguments. Whole-day presets keep their
 * days; all time is open on both ends. 24h counts the last finished run
 * alone (`run`), as every other number on the 24-hour view does: its day(s),
 * all due, from the prompts there were when it ended (owner, 30 Nov 2026:
 * 233 prompts read as 474 expected answers, two days' worth). Prompts tracked
 * after the run join it as their answers land, up to the newest one: a brand
 * that tracked 200 more in the afternoon still read as its first 51 until the
 * next morning, and while the next run went on. When that reaches a later day, only the run's own days are
 * due; the later day's cells count once answered. Before the
 * brand's first run, the two UTC days a rolling 24 hours touches, today's
 * cells counting once answered.
 */
export function dataHealthArgs(
  f: DataHealthFilters,
  now: Date = new Date(),
  run?: DataHealthRun | null,
): DataHealthArgs {
  let dayFrom: string | undefined;
  let dayTo: string | undefined;
  const runFrom = run?.runDays?.dayFrom;
  const runTo = run?.runDays?.dayTo;
  if (f.datePreset === '24h' && runFrom && runTo && run?.lastRunAt) {
    const runDay = new Date(run.lastRunAt).toISOString().slice(0, 10);
    return {
      dayFrom: runFrom,
      dayTo: runTo,
      completeTo: runDay < runTo ? runDay : runTo,
      askedBefore: latest(run.lastRunAt, run.answersUntil),
      region: f.region || undefined,
      topicId: f.topic || undefined,
      ...(f.stage ? { stage: f.stage } : {}),
    };
  }
  if (f.datePreset === '24h') {
    const today = now.toISOString().slice(0, 10);
    const yesterday = new Date(now);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    dayFrom = yesterday.toISOString().slice(0, 10);
    dayTo = today;
  } else {
    const { days } = getDateRange(f.datePreset, { from: f.dateFrom, to: f.dateTo }, now);
    dayFrom = days?.dayFrom;
    dayTo = days?.dayTo;
  }
  return {
    dayFrom,
    dayTo,
    region: f.region || undefined,
    topicId: f.topic || undefined,
    ...(f.stage ? { stage: f.stage } : {}),
  };
}

/**
 * Received as a whole percent of expected. Rounded, except that anything
 * missing never reads as 100% and anything received never reads as 0%.
 */
export function receivedPercent(received: number, expected: number): number | null {
  if (expected <= 0) return null;
  const pct = Math.round((Math.min(received, expected) / expected) * 100);
  if (pct === 100 && received < expected) return 99;
  if (pct === 0 && received > 0) return 1;
  return pct;
}

const count = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** The RPC's rows as the card's, with the totals across platforms. */
export function parseDataHealth(data: readonly DataHealthRpcRow[] | null | undefined): DataHealth {
  const rows: DataHealthRow[] = (data ?? [])
    .map((r) => {
      const expected = count(r.expected);
      // The SQL counts received in expected's cells; capped again here so a
      // stray row can't show more answers than were due.
      const received = Math.min(count(r.received), expected);
      return {
        platform: r.platform,
        expected,
        received,
        caughtUp: Math.min(count(r.caught_up), received),
        missing: Math.max(expected - received, 0),
        percent: receivedPercent(received, expected),
        lastAnswerAt: r.last_answer_at ?? null,
      };
    })
    .filter((r) => r.expected > 0);
  const expected = rows.reduce((s, r) => s + r.expected, 0);
  const received = rows.reduce((s, r) => s + r.received, 0);
  const first = data?.[0];
  return {
    rows,
    expected,
    received,
    caughtUp: rows.reduce((s, r) => s + r.caughtUp, 0),
    missing: Math.max(expected - received, 0),
    percent: receivedPercent(received, expected),
    prompts: count(first?.prompts),
    promptLocations: count(first?.prompt_locations),
  };
}

/**
 * Why a prompt × platform kept no answer (00692, 00693): the provider
 * couldn't get one, the platform answered from another country, or nothing
 * came back.
 */
export type RepeatGapReason = 'failed' | 'wrong_location' | 'no_answer';

/** A prompt × platform empty on 2 or more of the last 7 days, after the same-day catch-up. */
export interface RepeatGap {
  promptId: string;
  promptText: string;
  platform: string;
  /** Empty days, the days the platform showed no answer left out. */
  emptyDays: number;
  /** The commonest reason on those days; null when there were none. */
  reason: RepeatGapReason | null;
  /** Days the platform showed no answer (Google's "no AI Overview"): a result. */
  noOverviewDays: number;
  /** The latest of those days (YYYY-MM-DD). */
  lastDay: string | null;
}

export interface RepeatGaps {
  /** Pairs with 2 or more empty days, most first. */
  gaps: RepeatGap[];
  /** Pairs with 2 or more days of no answer shown, most first. */
  noOverview: RepeatGap[];
}

/** The RPC's own row (brand_repeat_gaps, 00693). */
export interface RepeatGapRpcRow {
  prompt_id: string;
  prompt_text: string | null;
  platform: string;
  empty_days: number | string | null;
  reason: string | null;
  no_overview_days: number | string | null;
  last_day: string | null;
}

/** Days a pair must be empty, of the last seven, to be listed. */
export const REPEAT_GAP_MIN_DAYS = 2;

const GAP_REASONS: readonly RepeatGapReason[] = ['failed', 'wrong_location', 'no_answer'];

/** The RPC's rows as the two lists: repeated gaps, and days with no answer shown. */
export function parseRepeatGaps(data: readonly RepeatGapRpcRow[] | null | undefined): RepeatGaps {
  const rows: RepeatGap[] = (data ?? []).map((r) => ({
    promptId: r.prompt_id,
    promptText: r.prompt_text ?? '',
    platform: r.platform,
    emptyDays: count(r.empty_days),
    reason: GAP_REASONS.includes(r.reason as RepeatGapReason)
      ? (r.reason as RepeatGapReason)
      : null,
    noOverviewDays: count(r.no_overview_days),
    lastDay: r.last_day ?? null,
  }));
  const byMost = (key: 'emptyDays' | 'noOverviewDays') => (a: RepeatGap, b: RepeatGap) =>
    b[key] - a[key] || (b.lastDay ?? '').localeCompare(a.lastDay ?? '');
  return {
    gaps: rows
      .filter((r) => r.emptyDays >= REPEAT_GAP_MIN_DAYS)
      .map((r) => ({ ...r, reason: r.reason ?? 'no_answer' }))
      .sort(byMost('emptyDays')),
    noOverview: rows
      .filter((r) => r.noOverviewDays >= REPEAT_GAP_MIN_DAYS)
      .sort(byMost('noOverviewDays')),
  };
}
