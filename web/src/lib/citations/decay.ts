/**
 * Citation decay (#3648): which cited pages AI answers stopped citing, and when.
 *
 * Daily counts are noisy (each prompt is asked about once a day), so the rule
 * compares windows of DECAY_WINDOW_DAYS tracking days:
 *
 *   - A tracking day is a day with at least one answer under the filters. A
 *     day without one (no run, a failed run) is a gap: it counts neither as a
 *     zero nor towards a window.
 *   - Rates, not counts, are compared: citations ÷ answers. Removing prompts,
 *     turning off a platform or a short run then can't fake a decline.
 *   - A platform may start citing fewer pages in every answer (Gemini halved
 *     them in a day). The read (00784) also gives the page's citations at each
 *     platform's level of the latest window: `levels`. The peak is found, and
 *     the fall judged, by them; the numbers shown are the citations counted.
 *   - The peak is the window with the highest rate that has at least
 *     DECAY_MIN_PEAK_CITATIONS citations on DECAY_MIN_PEAK_DAYS days, and
 *     ends before the latest window begins.
 *   - "Now" is the latest window. The decline is 1 − now ÷ peak, by rate and
 *     by count, and the smaller of the two is the page's: prompts added since
 *     the peak bring answers that never cited the page, which lowers its rate
 *     while the prompts that cited it still do. A page decayed when it fell
 *     by DECAY_MIN_DECLINE or more.
 *   - A page first cited in the latest DECAY_NEW_PAGE_DAYS tracking days is
 *     new: it has no normal yet, so it isn't judged.
 *
 * A page with no citation in the latest window "stopped"; one still cited
 * "is fading". Pure, so the page and its tests share it; the Action Center's
 * copy of the thresholds lives in server/src/config/action-engine.js.
 */

/** Tracking days in a window. */
export const DECAY_WINDOW_DAYS = 7;
/** The fewest citations in the peak window (R08 and #3534 use 5 too). */
export const DECAY_MIN_PEAK_CITATIONS = 5;
/** The fewest days with a citation in the peak window. */
export const DECAY_MIN_PEAK_DAYS = 3;
/** The share of the peak rate a page must lose. */
export const DECAY_MIN_DECLINE = 0.5;
/** A page first cited this many tracking days before the end is new. */
export const DECAY_NEW_PAGE_DAYS = 14;
/** The fewest tracking days the rule needs: a peak window and the latest one, apart. */
export const DECAY_MIN_TRACKING_DAYS = 2 * DECAY_WINDOW_DAYS;

export type DecayStatus = 'stopped' | 'fading';

/** One day of the period: its answers under the filters (0 = no run). */
export interface DecayDay {
  /** 'YYYY-MM-DD', UTC. */
  day: string;
  answers: number;
}

export interface DecayResult {
  status: DecayStatus;
  /** The day with the most citations in the peak window (the latest on a tie). */
  peakDay: string;
  /** Citations in the peak window. */
  peakCitations: number;
  /** Citations in the latest window. */
  nowCitations: number;
  /** The last day the page was cited. */
  lastCited: string;
  /** 0–1: how much of the peak is gone, by rate or by count, the smaller. */
  decline: number;
  /**
   * Calendar days from the peak day to the last citation (stopped) or to the
   * period's last tracking day (fading).
   */
  days: number;
}

interface Window {
  start: number;
  citations: number;
  level: number;
  answers: number;
  citedDays: number;
}

const DAY_MS = 86_400_000;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

function windowAt(start: number, cites: number[], levels: number[], answers: number[]): Window {
  let citations = 0;
  let level = 0;
  let total = 0;
  let citedDays = 0;
  for (let i = start; i < start + DECAY_WINDOW_DAYS; i += 1) {
    citations += cites[i];
    level += levels[i];
    total += answers[i];
    if (cites[i] > 0) citedDays += 1;
  }
  return { start, citations, level, answers: total, citedDays };
}

const rate = (citations: number, w: Window) => (w.answers > 0 ? citations / w.answers : 0);

/** The fall from one window to another, by rate and by count, the smaller. */
const fall = (from: number, peak: Window, now: Window) =>
  from > 0
    ? Math.min(1 - rate(now.citations, now) / rate(from, peak), 1 - now.citations / from)
    : 0;

/** Whether the period has enough tracking days for the rule. */
export function hasEnoughTrackingDays(days: DecayDay[]): boolean {
  return days.filter((d) => d.answers > 0).length >= DECAY_MIN_TRACKING_DAYS;
}

/**
 * How one page decayed over the period, or null when it didn't (or can't be
 * judged: too few tracking days, too few citations, a new page).
 *
 * @param days the period's days, any order; days without answers are gaps
 * @param cited the page's citations by 'YYYY-MM-DD'
 * @param levels the same at the platforms' level of the latest window
 */
export function pageDecay(
  days: DecayDay[],
  cited: Map<string, number>,
  levels: Map<string, number> = cited,
): DecayResult | null {
  const tracked = days.filter((d) => d.answers > 0).sort((a, b) => a.day.localeCompare(b.day));
  const n = tracked.length;
  if (n < DECAY_MIN_TRACKING_DAYS) return null;

  const cites = tracked.map((d) => Math.max(0, cited.get(d.day) ?? 0));
  const level = tracked.map((d) => Math.max(0, levels.get(d.day) ?? 0));
  const answers = tracked.map((d) => d.answers);

  const firstCited = cites.findIndex((c) => c > 0);
  if (firstCited < 0 || firstCited >= n - DECAY_NEW_PAGE_DAYS) return null;

  const now = windowAt(n - DECAY_WINDOW_DAYS, cites, level, answers);

  // Windows that end before the latest one starts; the latest-ending one wins a tie.
  let peak: Window | null = null;
  for (let start = 0; start + DECAY_WINDOW_DAYS <= n - DECAY_WINDOW_DAYS; start += 1) {
    const w = windowAt(start, cites, level, answers);
    if (w.level < DECAY_MIN_PEAK_CITATIONS || w.citedDays < DECAY_MIN_PEAK_DAYS) continue;
    if (!peak || rate(w.level, w) >= rate(peak.level, peak)) peak = w;
  }
  if (!peak) return null;

  if (fall(peak.level, peak, now) < DECAY_MIN_DECLINE) return null;
  const decline = fall(peak.citations, peak, now);

  let peakIndex = peak.start;
  for (let i = peak.start; i < peak.start + DECAY_WINDOW_DAYS; i += 1) {
    if (cites[i] >= cites[peakIndex]) peakIndex = i;
  }
  let lastIndex = n - 1;
  while (lastIndex > 0 && cites[lastIndex] === 0) lastIndex -= 1;

  const status: DecayStatus = now.citations === 0 ? 'stopped' : 'fading';
  const peakDay = tracked[peakIndex].day;
  const lastCited = tracked[lastIndex].day;
  return {
    status,
    peakDay,
    peakCitations: peak.citations,
    nowCitations: now.citations,
    lastCited,
    decline: Math.min(1, Math.max(0, decline)),
    days: daysBetween(peakDay, status === 'stopped' ? lastCited : tracked[n - 1].day),
  };
}

/**
 * The period's days, one per calendar day from `from` to `to` (inclusive),
 * with the answers the read returned (0 where it returned none).
 */
export function fillDays(from: string, to: string, answers: DecayDay[]): DecayDay[] {
  const byDay = new Map(answers.map((d) => [d.day, d.answers]));
  const out: DecayDay[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, answers: byDay.get(day) ?? 0 });
  }
  return out;
}

/** Order for the list: stopped first, then the most citations lost. */
export function compareDecay(a: DecayResult, b: DecayResult): number {
  if (a.status !== b.status) return a.status === 'stopped' ? -1 : 1;
  return b.peakCitations - b.nowCitations - (a.peakCitations - a.nowCitations);
}

/** Days read when the period is shorter than the rule needs, or All time. */
export const DECAY_SHORT_PERIOD_DAYS = 28;
export const DECAY_LONGEST_DAYS = 90;

export interface DecayWindow {
  dayFrom: string;
  dayTo: string;
  /**
   * Why the days differ from the page's period: 'widened' for 24h and 7d,
   * which the rule can't judge, 'capped' for All time.
   */
  adjusted: 'widened' | 'capped' | null;
}

/** The days the Decay tab reads for the page's period. */
export function decayDayWindow(
  filters: { datePreset: string; dateFrom?: string; dateTo?: string },
  now: Date = new Date(),
): DecayWindow {
  const today = now.toISOString().slice(0, 10);
  const back = (to: string, days: number) =>
    new Date(Date.parse(`${to}T00:00:00Z`) - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  switch (filters.datePreset) {
    case '24h':
    case '7d':
      return { dayFrom: back(today, DECAY_SHORT_PERIOD_DAYS), dayTo: today, adjusted: 'widened' };
    case '90d':
      return { dayFrom: back(today, 90), dayTo: today, adjusted: null };
    case 'all':
      return { dayFrom: back(today, DECAY_LONGEST_DAYS), dayTo: today, adjusted: 'capped' };
    case 'custom': {
      const dayTo = filters.dateTo ? filters.dateTo.slice(0, 10) : today;
      const dayFrom = filters.dateFrom
        ? filters.dateFrom.slice(0, 10)
        : back(dayTo, DECAY_LONGEST_DAYS);
      return { dayFrom, dayTo, adjusted: null };
    }
    default:
      return { dayFrom: back(today, 30), dayTo: today, adjusted: null };
  }
}

/** The page's daily citations over the last `count` days of `days`: null where no run. */
export function dailySeries(
  days: DecayDay[],
  cited: Map<string, number>,
  count = 30,
): (number | null)[] {
  return days.slice(-count).map((d) => (d.answers > 0 ? (cited.get(d.day) ?? 0) : null));
}
