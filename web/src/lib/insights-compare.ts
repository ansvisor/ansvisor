import {
  citationShare,
  coverage,
  firstPlaceRate,
  kpiRates,
  shareOfVoice,
} from '@/lib/insights-kpis';
import type { KpiKey } from '@/lib/insights-kpi-pins';
import {
  samePromptChanges,
  type SamePromptComparison,
  type SamePromptTotals,
} from '@/lib/insights-same-prompts';
import { deltaDayWindows, type DayWindow } from '@/lib/insights-windows';

/**
 * Overview's "Compare with" (#4236): the range on screen against the same
 * days a year before, or any earlier days, in place of the previous period.
 * Every change on the page then follows it, on the prompts answered in both
 * (insights-same-prompts.ts). Periods of different lengths compare counts by
 * their daily averages; a rate needs no such thing.
 */

export const COMPARE_KINDS = ['previous', 'year', 'custom'] as const;
export type CompareKind = (typeof COMPARE_KINDS)[number];

/** What the page asks the read for; the previous period is no ask at all. */
export type CompareTo = { kind: 'year' } | { kind: 'custom'; dayFrom: string; dayTo: string };

export interface Days {
  dayFrom: string;
  dayTo: string;
}

/** The two periods compared, as the read resolved them. */
export interface ComparedPeriods {
  cur: Days;
  prev: Days;
}

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
/** A real 'YYYY-MM-DD' day: not Feb 30, which Date would roll over. */
const isDay = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(at(value)) &&
  new Date(at(value)).toISOString().slice(0, 10) === value;

export const dayCount = ({ dayFrom, dayTo }: Days) =>
  Math.round((at(dayTo) - at(dayFrom)) / DAY_MS) + 1;

/** The same date a year before; Feb 29 is Feb 28 there. */
export function yearBefore(day: string): string {
  const [year, month, date] = day.split('-');
  const same = `${String(Number(year) - 1).padStart(4, '0')}-${month}-${date}`;
  return isDay(same) ? same : `${String(Number(year) - 1).padStart(4, '0')}-02-28`;
}

/**
 * The periods to compare, or null when there is nothing to: All time, days
 * that aren't a period, or ones that don't end before the range starts.
 */
export function comparePeriods(
  days: DayWindow | undefined,
  to: CompareTo | null | undefined,
): ComparedPeriods | null {
  if (!to || !days?.dayFrom) return null;
  const { cur } = deltaDayWindows(days);
  const prev =
    to.kind === 'year'
      ? { dayFrom: yearBefore(cur.dayFrom), dayTo: yearBefore(cur.dayTo) }
      : { dayFrom: to.dayFrom, dayTo: to.dayTo };
  if (!isDay(prev.dayFrom) || !isDay(prev.dayTo)) return null;
  if (prev.dayFrom > prev.dayTo || prev.dayTo >= cur.dayFrom) return null;
  return { cur, prev };
}

/** Counts are compared by daily averages when the periods' lengths differ. */
export const perDay = ({ cur, prev }: ComparedPeriods) => dayCount(cur) !== dayCount(prev);

/** What the other period's counts are multiplied by to compare them: 1 for equal lengths. */
export const prevScale = (periods: ComparedPeriods | null | undefined) =>
  periods ? dayCount(periods.cur) / dayCount(periods.prev) : 1;

/**
 * Why there is no figure to compare: `noData`, nothing was answered in the
 * other period; `noShared`, none of its prompts is answered now; `unready`,
 * the comparison couldn't be read.
 */
export type CompareState = 'ok' | 'noData' | 'noShared' | 'unready';

export function compareState(same: SamePromptComparison | null | undefined): CompareState {
  if (!same) return 'unready';
  if (same.samePrompts > 0) return 'ok';
  return same.droppedPrompts > 0 ? 'noShared' : 'noData';
}

/** A card's figure in both periods, on the prompts answered in both. */
export interface ComparedFigure {
  cur: number;
  prev: number;
  change: number;
  /** How to write it. */
  as: 'score' | 'percent' | 'signed' | 'position' | 'count';
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The key metric cards' figures in both periods. A card without one in either is left out. */
export function comparedFigures(
  same: SamePromptComparison,
  periods: ComparedPeriods,
): Partial<Record<KpiKey, ComparedFigure>> {
  if (compareState(same) !== 'ok') return {};
  const rates = (t: SamePromptTotals) =>
    kpiRates({
      answers: t.answers,
      citationAnswers: t.citation_answers,
      named: t.mention_answers,
      positive: t.positive_count,
      negative: t.negative_count,
      sumPosition: t.sum_position,
      positionCount: t.position_count,
    });
  const [now, then] = [rates(same.cur), rates(same.prev)];
  const { visibility } = samePromptChanges(same);
  const out: Partial<Record<KpiKey, ComparedFigure>> = {};
  const put = (key: KpiKey, as: ComparedFigure['as'], cur: number | null, prev: number | null) => {
    if (cur === null || prev === null) return;
    out[key] = { as, cur, prev, change: Math.round((cur - prev) * 100) / 100 };
  };
  const averaged = perDay(periods);
  const count = (key: KpiKey, cur: number, prev: number) =>
    put(
      key,
      'count',
      averaged ? round1(cur / dayCount(periods.cur)) : cur,
      averaged ? round1(prev / dayCount(periods.prev)) : prev,
    );

  put('visibility', 'score', visibility.cur, visibility.prev);
  count('mentions', same.cur.total_mentions, same.prev.total_mentions);
  count('citations', same.cur.total_citations, same.prev.total_citations);
  put('netSentiment', 'signed', now.netSentiment, then.netSentiment);
  put('avgPosition', 'position', now.avgPosition, then.avgPosition);
  put('citationRate', 'percent', now.citationRate, then.citationRate);
  const sov = (t: SamePromptTotals) => shareOfVoice(t.total_mentions, t.competitor_mentions);
  put('shareOfVoice', 'percent', sov(same.cur), sov(same.prev));
  const covered = (t: SamePromptTotals) => coverage(t.visible_prompts, same.samePrompts);
  put('coverage', 'percent', covered(same.cur), covered(same.prev));
  if (same.rankComplete) {
    const first = (t: SamePromptTotals) => firstPlaceRate(t.first_place_answers, t.position_count);
    const cited = (t: SamePromptTotals) => citationShare(t.total_citations, t.citation_links);
    put('firstPlace', 'percent', first(same.cur), first(same.prev));
    put('citationShare', 'percent', cited(same.cur), cited(same.prev));
  }
  return out;
}

/** One day of the other period's line, under the day of the range it is drawn at. */
export interface ComparedPoint {
  day: string;
  rolling: number | null;
  daily: number | null;
}

/**
 * The other period's own score as a second line on the range's days. The two
 * end together, so the last points are the two periods' scores; a longer
 * period's first days have no place on the chart, and a day without answers
 * stays empty.
 */
export function comparedLine(
  { cur, prev }: ComparedPeriods,
  days: string[],
  other: {
    points: { day: string; values: Record<string, number | null | undefined> }[];
    daily?: { day: string; values: Record<string, number | null | undefined> }[];
  },
): ComparedPoint[] {
  const own = (list: { day: string; values: Record<string, number | null | undefined> }[]) =>
    new Map(list.map((p) => [p.day, p.values.you ?? null]));
  const [rolling, daily] = [own(other.points), own(other.daily ?? [])];
  const shift = at(cur.dayTo) - at(prev.dayTo);
  return days.map((day) => {
    const there = new Date(at(day) - shift).toISOString().slice(0, 10);
    return { day, rolling: rolling.get(there) ?? null, daily: daily.get(there) ?? null };
  });
}
