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
