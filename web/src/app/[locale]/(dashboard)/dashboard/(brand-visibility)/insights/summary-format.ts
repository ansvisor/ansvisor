import type { CompetitorComparisonData, VisibilityRateTrendData } from '@/lib/actions/tracking';
import type { PromptComparison } from '@/lib/insights-same-prompts';
import {
  LOW_SAMPLE_ANSWERS,
  platformMovers,
  rankSummary,
  type PlatformChange,
} from '@/lib/insights-summary';
import { numberFormat } from '@/lib/number-format';
import { changeFrom, formatWindowBound, type ChangeWords, type Tone } from './kpi-format';

/**
 * What the summary line says (VIS-006), built once for both the screen and
 * Copy, so the two can't drift apart. Each fact is a run of parts; a part
 * is bold (the number or name to read first) or toned (a change).
 */

export interface SummaryPart {
  text: string;
  bold?: boolean;
  tone?: Tone;
}

export interface SummaryFact {
  key: string;
  parts: SummaryPart[];
}

/** The message lookup, as next-intl's `t` for `insights.summary`. */
type Translate = (key: string, values?: Record<string, string | number>) => string;

export interface SummaryInput {
  trend: VisibilityRateTrendData | null;
  competitors: CompetitorComparisonData | null;
  comparison: PromptComparison | null;
  platformChanges: PlatformChange[] | null;
  /** The period's answers: under 20, the score is a low sample (VIS-005). */
  answers?: number;
  /** The UI's locale, for every number (VIS-005); English when left out. */
  locale?: string;
  /**
   * The brand's figures are old (lib/brand-freshness): the day they are
   * from (a short date, "Oct 8"), null when it isn't known, and whether
   * tracking is paused. Nothing moved since: no change and no mover, and the
   * line says what day it is as of. Absent or null, the figures are current.
   */
  stale?: { day: string | null; paused: boolean } | null;
  /**
   * The brand's first days (lib/insights-first-days): its answers don't
   * cover three days yet, so nothing is compared, whatever the period
   * before holds, and the line says the trend comes from day 3.
   */
  firstDays?: boolean;
}

/**
 * The brand's first measurement: no prompt was answered in the period
 * before this one (none in both periods, none only before), so there is
 * nothing to compare with. On a brand's first day every prompt is new, and
 * "50 new prompts excluded" or a +50 read as data dropped. Without the
 * prompt comparison's read, nothing is claimed.
 */
export function isFirstMeasurement({ comparison }: Pick<SummaryInput, 'comparison'>): boolean {
  return (
    comparison !== null &&
    comparison.newPrompts > 0 &&
    comparison.samePrompts === 0 &&
    comparison.droppedPrompts === 0
  );
}

/**
 * The line's facts, left to right; a fact without its data is left out.
 * Changes are written as where they came from (#3815): "Visibility 12/100,
 * up from 11", never "+1.2 pts".
 */
export function summaryFacts(input: SummaryInput, t: Translate, words: ChangeWords): SummaryFact[] {
  const facts: SummaryFact[] = [];
  const locale = input.locale ?? 'en';
  const f = numberFormat(locale);
  const lowSample = input.answers !== undefined && input.answers < LOW_SAMPLE_ANSWERS;
  // Nothing before this period, or nothing new since the figures' day: no change, nothing moved.
  const first = isFirstMeasurement(input) || Boolean(input.stale) || Boolean(input.firstDays);

  // No score without the trend: a missing read must not read as 0. Under 20
  // answers the score says so, and no change is read into so few.
  if (input.trend) {
    const { rate } = input.trend.summary;
    const change =
      lowSample || first ? null : changeFrom(rate, input.trend.summary.change, words, { locale });
    facts.push({
      key: 'visibility',
      parts: [
        { text: t('visibility') },
        { text: t('score', { value: f.number(rate) }), bold: true },
        ...(change ? [{ text: change.text, tone: change.tone }] : []),
        ...(lowSample ? [{ text: t('lowSample', { count: input.answers! }) }] : []),
      ],
    });
  }

  const rank = input.competitors ? rankSummary(input.competitors.brands) : null;
  if (rank) {
    const { neighbour } = rank;
    facts.push({
      key: 'rank',
      parts: [
        { text: t('rank', { rank: f.number(rank.rank) }), bold: true },
        { text: `${t('ofCount', { count: f.number(rank.count) })} ·` },
        ...(neighbour.side === 'tied'
          ? [{ text: t('tied', { name: neighbour.name }) }]
          : [
              {
                text:
                  neighbour.side === 'behind'
                    ? t('behind', { gap: f.number(neighbour.gap), name: neighbour.name })
                    : t('ahead', { gap: f.number(neighbour.gap), name: neighbour.name }),
              },
            ]),
      ],
    });
  }

  const { up, down } = platformMovers(first ? [] : (input.platformChanges ?? []));
  for (const [key, label, mover] of [
    ['up', t('upMost'), up],
    ['down', t('downMost'), down],
  ] as const) {
    if (!mover) continue;
    // "Google AI Mode 37/100, up from 25": the platform's score and where it came from.
    const moved = changeFrom(mover.cur, mover.change, words, { locale })!;
    facts.push({
      key,
      parts: [
        { text: label },
        { text: mover.name, bold: true },
        { text: `${t('platformScore', { value: f.number(mover.cur) })},` },
        { text: moved.text, tone: moved.tone },
      ],
    });
  }

  return facts;
}

/**
 * What the change compares: the previous window and the prompts left out or
 * in; on a first measurement, that there is nothing earlier to compare (in
 * the brand's first days, that the trend comes from day 3). For
 * figures that are old, the day they are as of and why no change shows.
 */
export function summaryContext(
  input: SummaryInput,
  t: Translate,
  tCompare: Translate,
): string | null {
  if (input.stale) {
    const why = t(input.stale.paused ? 'stalePaused' : 'staleNoRun');
    return input.stale.day ? `${t('asOf', { date: input.stale.day })} · ${why}` : why;
  }
  if (input.firstDays) return `${t('firstMeasurement')} · ${t('trendFromDay3')}`;
  if (isFirstMeasurement(input)) return tCompare('firstMeasurement');
  const { trend, comparison } = input;
  const parts = [
    trend && trend.summary.change !== null && trend.summary.prevFrom
      ? t('vs', {
          from: formatWindowBound(trend.summary.prevFrom, input.locale),
          to: formatWindowBound(trend.summary.prevTo, input.locale),
        })
      : null,
    comparison && comparison.newPrompts > 0
      ? tCompare(comparison.basis === 'same' ? 'newExcluded' : 'newIncluded', {
          count: comparison.newPrompts,
        })
      : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** The whole line as one line of text, for Copy. */
export function summaryText(facts: SummaryFact[], context: string | null): string {
  return [...facts.map((f) => f.parts.map((p) => p.text).join(' ')), context]
    .filter(Boolean)
    .join(' · ');
}
