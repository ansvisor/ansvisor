import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';

/**
 * Where in an answer a brand first appears (#4241): its beginning, middle or
 * end, by thirds of the text a reader sees (server lib/answer-place.js). Not
 * Position, which counts the brands an answer names before it.
 */

export const ANSWER_PLACES = ['beginning', 'middle', 'end'] as const;
export type AnswerPlace = (typeof ANSWER_PLACES)[number];

/** A stored place as a label can show it: null for a short answer, or one not read yet. */
export function parseAnswerPlace(value: unknown): AnswerPlace | null {
  return (ANSWER_PLACES as readonly unknown[]).includes(value) ? (value as AnswerPlace) : null;
}

export interface PlaceRow {
  /** A platform's id, a competitor's id, or empty for your brand. */
  key: string;
  /** A competitor's name; null for a platform and for your brand. */
  name: string | null;
  /** Answers naming the brand, and those whose place was read (short ones included). */
  named: number;
  read: number;
  counts: Record<AnswerPlace, number>;
  /** The beginning's count and the answers placed, on the prompts both windows answered. */
  same: { beginning: number; placed: number };
  before: { beginning: number; placed: number };
}

export interface AnswerPlaces {
  /** The first UTC day whose places were read, when the window has days that weren't. */
  countedFrom: string | null;
  /** Whether the window before was read in full, without which nothing is compared. */
  previousComplete: boolean;
  platforms: PlaceRow[];
  /** Your brand first (when it is named), then the competitors, most named first. */
  brands: PlaceRow[];
}

type Raw = Record<string, unknown>;
const num = (r: Raw, key: string): number => Number(r[key] ?? 0) || 0;

function placeRow(r: Raw): PlaceRow {
  return {
    key: String(r.key ?? ''),
    name: typeof r.name === 'string' && r.name !== '' ? r.name : null,
    named: num(r, 'named'),
    read: num(r, 'read'),
    counts: {
      beginning: num(r, 'beginning'),
      middle: num(r, 'middle'),
      end: num(r, 'ending'),
    },
    same: { beginning: num(r, 'same_beginning'), placed: num(r, 'same_placed') },
    before: { beginning: num(r, 'same_prev_beginning'), placed: num(r, 'same_prev_placed') },
  };
}

/** mentions_answer_place's jsonb (00792); null when there is nothing to read. */
export function parseAnswerPlaces(raw: unknown): AnswerPlaces | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Raw;
  const rows = (value: unknown) => (Array.isArray(value) ? (value as Raw[]).map(placeRow) : []);
  return {
    countedFrom: typeof r.counted_from === 'string' ? r.counted_from : null,
    previousComplete: r.prev_complete === true,
    platforms: rows(r.platforms),
    brands: rows(r.brands),
  };
}

/** The answers a row's shares are taken over: the ones with a beginning, middle and end. */
export const placedAnswers = (row: PlaceRow): number =>
  row.counts.beginning + row.counts.middle + row.counts.end;

/** Too few answers for a share to mean much. */
export const isLowPlaceSample = (row: PlaceRow): boolean => placedAnswers(row) < LOW_SAMPLE_ANSWERS;

/** The share of a row's answers in each place; null without any. */
export function placeShares(row: PlaceRow): Record<AnswerPlace, number> | null {
  const placed = placedAnswers(row);
  if (placed === 0) return null;
  const of = (count: number) => (count * 100) / placed;
  return {
    beginning: of(row.counts.beginning),
    middle: of(row.counts.middle),
    end: of(row.counts.end),
  };
}

/**
 * The beginning's share, now minus before, in points: on the prompts both
 * windows answered, as every change on the page. Null when either has too few
 * answers.
 */
export function beginningChange(row: PlaceRow): number | null {
  const { same, before } = row;
  if (same.placed < LOW_SAMPLE_ANSWERS || before.placed < LOW_SAMPLE_ANSWERS) return null;
  return (same.beginning * 100) / same.placed - (before.beginning * 100) / before.placed;
}
