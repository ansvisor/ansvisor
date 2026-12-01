/**
 * The visibility trend's Daily view (#2371). The chart's default, Rolling,
 * plots each day as the trailing window of the selected length ending that
 * day, so its last point equals the headline. Daily scores each day on its
 * own answers instead, from the same per-day rollup rows the rolling series
 * is built from: no extra read.
 *
 * A day's answers depend on which prompts and platforms ran that day and on
 * whether its runs finished, so a daily move is not a like-for-like change;
 * the chart says so, and flags days with few answers.
 */

import { computeAiVisibilityScore } from '@/lib/visibility-score';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import { browserStorage } from '@/lib/traffic-range';

/** The two ways the trend can be drawn. Rolling is the default. */
export const TREND_VIEWS = ['rolling', 'daily'] as const;
export type TrendView = (typeof TREND_VIEWS)[number];
export const DEFAULT_TREND_VIEW: TrendView = 'rolling';

/** localStorage: the view last chosen, kept per browser like the app's other view settings. */
export const TREND_VIEW_KEY = 'aeo:insights-trend-view';

/** One day's rollup row, as the trend RPCs return it (the fields Daily reads). */
export interface TrendDayRow {
  day: string;
  answers: number;
  mention_answers: number;
  citation_answers: number;
  position_factor: number | null;
  position_n: number;
  competitors: {
    competitor_id: string;
    mention_answers: number;
    citation_answers: number;
    position_factor: number | null;
    position_n: number;
  }[];
}

export interface DailyTrendPoint {
  /** The same axis key the rolling points use, e.g. "Jul 28". */
  date: string;
  /** The UTC day, 'YYYY-MM-DD'. */
  day: string;
  /** The brand's answers that day: every entity's score divides by it. */
  answers: number;
  /** Fewer than LOW_SAMPLE_ANSWERS answers: the score is shown, but flagged. */
  lowSample: boolean;
  /**
   * Per-entity score for the day. Empty on a day without answers, so the
   * chart leaves a gap there instead of drawing a zero.
   */
  values: Record<string, number>;
}

const DAY_MS = 86_400_000;
const dayMs = (day: string) => new Date(day + 'T00:00:00Z').getTime();
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The axis key, built exactly as the rolling points build theirs. */
const axisDate = (day: string) =>
  new Date(day + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * One point per day from the first to the last day with answers in the
 * display range (rows before `displayFrom` only warm up the rolling window
 * and are skipped here). Days in between without a row, or without answers,
 * become empty points, so a gap reads as "no answers", not as a zero score.
 */
export function dailyTrendPoints(
  rows: TrendDayRow[],
  entityKeys: string[],
  displayFrom?: string,
): DailyTrendPoint[] {
  const fromMs = displayFrom ? new Date(displayFrom).getTime() : Number.NEGATIVE_INFINITY;
  const byDay = new Map<string, TrendDayRow>();
  for (const row of rows) {
    if (dayMs(row.day) + DAY_MS <= fromMs || !(row.answers > 0)) continue;
    byDay.set(row.day, row);
  }
  const days = [...byDay.keys()].sort();
  if (days.length === 0) return [];

  const points: DailyTrendPoint[] = [];
  const last = dayMs(days[days.length - 1]);
  for (let ms = dayMs(days[0]); ms <= last; ms += DAY_MS) {
    const day = isoDay(ms);
    const row = byDay.get(day);
    const values: Record<string, number> = {};
    if (row) {
      for (const key of entityKeys) {
        const entry = key === 'you' ? row : row.competitors.find((c) => c.competitor_id === key);
        const posN = entry?.position_n ?? 0;
        values[key] =
          computeAiVisibilityScore({
            answers: row.answers,
            mentionAnswers: entry?.mention_answers ?? 0,
            citationAnswers: entry?.citation_answers ?? 0,
            positionFactor: posN > 0 ? (entry?.position_factor ?? null) : null,
          }) ?? 0;
      }
    }
    const answers = row?.answers ?? 0;
    points.push({
      date: axisDate(day),
      day,
      answers,
      lowSample: answers > 0 && answers < LOW_SAMPLE_ANSWERS,
      values,
    });
  }
  return points;
}

/** The remembered view, or Rolling when nothing (readable) is stored. */
export function readTrendView(
  storage: Pick<Storage, 'getItem'> | null | undefined = browserStorage(),
): TrendView {
  try {
    const raw = storage?.getItem(TREND_VIEW_KEY);
    return TREND_VIEWS.includes(raw as TrendView) ? (raw as TrendView) : DEFAULT_TREND_VIEW;
  } catch {
    return DEFAULT_TREND_VIEW;
  }
}

export function writeTrendView(
  view: TrendView,
  storage: Pick<Storage, 'setItem'> | null | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(TREND_VIEW_KEY, view);
  } catch {
    // Storage full or blocked: the chart still works, it just won't remember.
  }
}
