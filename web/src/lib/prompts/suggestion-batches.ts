/**
 * Find New Prompts adds its list on top of the suggestions still waiting
 * (owner, 2026-12-22): only Clear All, dismissing or tracking takes one off,
 * up to the most a brand keeps waiting (the server's MAX_WAITING_SUGGESTIONS).
 */

/** Suggestions a brand keeps waiting at most, as the server counts them. */
export const MAX_WAITING_SUGGESTIONS = 500;

/** The refusal of a new list once that many are waiting. */
export const LIST_FULL = 'list_full';

/** A run of suggestions written by one list, as the Suggestions tab heads it. */
export interface SuggestionBatch {
  /** Where the run starts in the list. */
  start: number;
  /** When its list was written. */
  at: string;
  /** Its suggestions in the list. */
  count: number;
  /** The newest run, listed first. */
  newest: boolean;
}

/** One list's key: the minute it was written, so a list's rows read as one. */
const minuteOf = (at: string) => {
  const time = Date.parse(at);
  return Number.isFinite(time) ? Math.floor(time / 60_000) : null;
};

/**
 * The runs of a list newest first, as the server orders it: [] when it holds
 * one list only, so a single list gets no heading.
 */
export function suggestionBatches(list: readonly { generatedAt: string }[]): SuggestionBatch[] {
  const batches: SuggestionBatch[] = [];
  let key: number | null | undefined;
  list.forEach((s, index) => {
    const minute = minuteOf(s.generatedAt);
    const last = batches[batches.length - 1];
    if (last && minute === key) {
      last.count += 1;
      return;
    }
    key = minute;
    batches.push({ start: index, at: s.generatedAt, count: 1, newest: batches.length === 0 });
  });
  return batches.length > 1 ? batches : [];
}

/** How many answers a fan-out search was found in; 0 when it isn't said. */
const answersOf = (s: { sourceData: unknown }) => {
  const answers = (s.sourceData as { answers?: unknown } | null)?.answers;
  return typeof answers === 'number' && Number.isFinite(answers) ? answers : 0;
};

/**
 * A list newest first with each round's ChatGPT fan-outs most searched first
 * (owner, 2026-12-28): one round's rows share their time, so the database
 * returns them in any order. They trade places among themselves; every other
 * row stays where it is.
 */
export function mostSearchedFirst<
  T extends { generatedAt: string; source: string; sourceData: unknown },
>(list: readonly T[]): T[] {
  const places = new Map<number | null, number[]>();
  list.forEach((s, index) => {
    if (s.source !== 'fanout') return;
    const minute = minuteOf(s.generatedAt);
    places.set(minute, [...(places.get(minute) ?? []), index]);
  });
  const next = [...list];
  for (const indexes of places.values()) {
    const sorted = indexes.map((i) => list[i]).sort((a, b) => answersOf(b) - answersOf(a));
    indexes.forEach((place, i) => {
      next[place] = sorted[i];
    });
  }
  return next;
}
