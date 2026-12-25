/**
 * How the Insights KPI cards (VIS-003) write their values and changes, and
 * whether a change is good news. Kept apart from the cards so the rules are
 * tested on their own.
 */

import { numberFormat } from '@/lib/number-format';

/** Whether a change is good news, bad news, or neither (counts like tracked prompts). */
export type Tone = 'good' | 'bad' | 'neutral';

/** Text colour for each tone, in both themes. */
export const TONE_TEXT: Record<Tone, string> = {
  good: 'text-emerald-600 dark:text-emerald-400',
  bad: 'text-red-600 dark:text-red-400',
  neutral: 'text-muted-foreground',
};

export interface Change {
  text: string;
  tone: Tone;
}

const MINUS = '−';

/**
 * The writers below take the UI's locale (VIS-005); English when left out,
 * which is also what the tests read.
 */

/** A change: "+1.5", "−3.2", "±0". */
export function signedChange(n: number, locale = 'en'): string {
  return numberFormat(locale).signed(n);
}

/**
 * A count given only as "at least" (owner, 14 Dec 2026: Tracked AI
 * answers is never an exact number): rounded down to two figures, short,
 * with "+" when anything was cut: 19,200 → "19K+", 1,672 → "1.6K+",
 * 337 → "330+". Under 100, and a count that is already round, as it is.
 */
export function atLeastCount(n: number, locale = 'en'): string {
  const step = n < 100 ? 1 : 10 ** (Math.floor(Math.log10(n)) - 1);
  const shown = Math.floor(n / step) * step;
  const text = numberFormat(locale).compact(shown);
  return shown < n ? `${text}+` : text;
}

/** A value that can be negative, like Net sentiment: "+34", "−6", "0". */
export function signedValue(n: number, locale = 'en'): string {
  return n === 0 ? numberFormat(locale).number(0) : signedChange(n, locale);
}

/**
 * A change where up is good (most cards). `percent` writes a relative change
 * as a percent in the locale's way: "+18%", "+%18".
 */
export function upIsGood(
  change: number | null,
  { percent = false, locale = 'en' }: { percent?: boolean; locale?: string } = {},
): Change | null {
  if (change === null) return null;
  const f = numberFormat(locale);
  const text =
    change === 0
      ? '±0'
      : percent
        ? `${change > 0 ? '+' : MINUS}${f.percent(Math.abs(change))}`
        : f.signed(change);
  return { text, tone: change > 0 ? 'good' : change < 0 ? 'bad' : 'neutral' };
}

/** A change under this, either way, reads "about the same" (#3815). */
export const ABOUT_THE_SAME = 1;

/**
 * The words a change is written in (#3815), from the `metrics.change`
 * messages (changeWords), so every page says it the same way.
 */
export interface ChangeWords {
  /** "up from 11", "down from 11%": `value` comes formatted. */
  from: (direction: 'up' | 'down', value: string) => string;
  /** The leaderboard's short form: "↑ from 11". */
  arrow: (direction: 'up' | 'down', value: string) => string;
  /** Where room is tight (a table's change column): "was 11%". */
  was: (value: string) => string;
  /** "1.7K more" / "1.7K fewer": a count's change. */
  more: (value: string) => string;
  fewer: (value: string) => string;
  same: string;
}

/** The `metrics.change` messages as ChangeWords; `t` is next-intl's for that namespace. */
export function changeWords(
  t: (key: string, values?: Record<string, string>) => string,
): ChangeWords {
  return {
    from: (direction, value) => t('from', { direction, value }),
    arrow: (direction, value) => t('arrow', { direction, value }),
    was: (value) => t('was', { value }),
    more: (value) => t('more', { value }),
    fewer: (value) => t('fewer', { value }),
    same: t('same'),
  };
}

/** What a score or share was before a change, to one decimal. */
export function valueBefore(current: number, change: number): number {
  return Math.round((current - change) * 10) / 10;
}

/**
 * A score or a share's change as where it came from (#3815): "up from 11",
 * "down from 11%" (`percent`), and "about the same" under 1 either way.
 * Never "pts": a reader sees both numbers instead of a difference.
 * `arrow` gives the leaderboard's short form, "↑ from 11"; `short`, for a
 * narrow column, always "was 11%" (a change under 1 then has no colour).
 */
export function changeFrom(
  current: number | null,
  change: number | null,
  words: ChangeWords,
  {
    percent = false,
    arrow = false,
    short = false,
    locale = 'en',
  }: { percent?: boolean; arrow?: boolean; short?: boolean; locale?: string } = {},
): Change | null {
  if (current === null || change === null) return null;
  const f = numberFormat(locale);
  const before = valueBefore(current, change);
  const value = percent ? f.percent(before) : f.number(before);
  const same = Math.abs(change) < ABOUT_THE_SAME;
  const tone: Tone = same ? 'neutral' : change > 0 ? 'good' : 'bad';
  if (short) return { text: words.was(value), tone };
  if (same) return { text: words.same, tone };
  const direction = change > 0 ? 'up' : 'down';
  return { text: arrow ? words.arrow(direction, value) : words.from(direction, value), tone };
}

/**
 * A count's change as how many were won or lost (#3815): "1.7K fewer",
 * "120 more", short as the card's value; "about the same" under 1.
 */
export function countChange(
  current: number | null,
  previous: number | null,
  words: ChangeWords,
  locale = 'en',
): Change | null {
  if (current == null || previous == null) return null;
  const diff = current - previous;
  if (Math.abs(diff) < ABOUT_THE_SAME) return { text: words.same, tone: 'neutral' };
  const value = numberFormat(locale).compact(Math.abs(diff));
  return diff > 0
    ? { text: words.more(value), tone: 'good' }
    : { text: words.fewer(value), tone: 'bad' };
}

/**
 * How often AI answers name the brand, in words (#3815): "1 in 5" up to
 * half the answers, then the share ("64%"). Null with no answers or none
 * that name it.
 */
export function namedRate(
  named: number,
  answers: number,
  locale = 'en',
): { kind: 'oneIn'; n: string } | { kind: 'share'; share: string } | null {
  if (answers <= 0 || named <= 0) return null;
  const rate = named / answers;
  const f = numberFormat(locale);
  return rate <= 0.5
    ? { kind: 'oneIn', n: f.number(Math.round(1 / rate)) }
    : { kind: 'share', share: f.percent(Math.round(rate * 100)) };
}

/** Avg. position: a lower number is better, shown as an arrow up when it improves. */
export function lowerIsGood(change: number | null, locale = 'en'): Change | null {
  if (change === null) return null;
  if (change === 0) return { text: '±0', tone: 'neutral' };
  return {
    text: `${change < 0 ? '↑' : '↓'}${numberFormat(locale).number(Math.abs(change))}`,
    tone: change < 0 ? 'good' : 'bad',
  };
}

/** A score change on the leaderboard, as in the v2 mockup: "↑ 4.1", "↓ 1.1", "±0". */
export function arrowChange(change: number | null, locale = 'en'): Change | null {
  if (change === null) return null;
  if (change === 0) return { text: '±0', tone: 'neutral' };
  const abs = Math.round(Math.abs(change) * 10) / 10;
  return {
    text: `${change > 0 ? '↑' : '↓'} ${numberFormat(locale).number(abs)}`,
    tone: change > 0 ? 'good' : 'bad',
  };
}

/** A rate card's sample: how many answers its rate is taken over, and which ones. */
export interface RateSample {
  count: number;
  /**
   * 'all' answers, those that 'named' the brand, those that 'placed' it, or
   * the 'links' every answer cites (Citation share).
   */
  of: 'all' | 'named' | 'placed' | 'links';
}

/**
 * Each rate card's sample (VIS-005: "Every rate comes with its sample size;
 * under 20 is Low sample"). Net sentiment is a share of the answers that name
 * the brand and Avg. position an average over those that place it, so they
 * can rest on far fewer answers than the period has. Named first shares Avg.
 * position's sample; Citation share is a share of cited links.
 */
export function rateSamples(s: {
  totalResults: number;
  mentioningResults: number;
  positionedResults: number;
  citationLinks?: number;
}): Record<
  | 'visibility'
  | 'shareOfVoice'
  | 'citationRate'
  | 'netSentiment'
  | 'avgPosition'
  | 'firstPlace'
  | 'citationShare',
  RateSample
> {
  const all: RateSample = { count: s.totalResults, of: 'all' };
  return {
    visibility: all,
    shareOfVoice: all,
    citationRate: all,
    netSentiment: { count: s.mentioningResults, of: 'named' },
    avgPosition: { count: s.positionedResults, of: 'placed' },
    firstPlace: { count: s.positionedResults, of: 'placed' },
    citationShare: { count: s.citationLinks ?? 0, of: 'links' },
  };
}

/** A 'YYYY-MM-DD' UTC day as "Sep 29", in the UI's locale. */
export function dayLabel(day: string, locale = 'en'): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * A comparison-window bound for the "vs <range>" label. Whole-day windows
 * come as 'YYYY-MM-DD' UTC days and are shown as those days; the 24h and
 * topic views come as timestamps and are shown in local time.
 */
export function formatWindowBound(value: string, locale = 'en'): string {
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Date(dayOnly ? `${value}T00:00:00Z` : value).toLocaleDateString(locale, {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    ...(dayOnly ? { timeZone: 'UTC' } : {}),
  });
}
