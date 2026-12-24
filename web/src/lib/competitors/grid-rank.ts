/**
 * The Competitors grid in Visibility score order, the brand among them
 * (UX audit CP-06): highest score first, "You" in its place, each with its
 * rank. A brand named in fewer than MIN_RANK_PROMPTS prompts isn't ranked:
 * it comes after the ranked ones, marked low sample (metric dictionary D5,
 * D8). A tie puts the brand first, then names in order; without a score the
 * list keeps its own order.
 */

/** Named in fewer prompts than this and a brand isn't ranked (D8). */
export const MIN_RANK_PROMPTS = 10;

export interface GridScore {
  score: number | null;
  /** Prompts whose answers name it. */
  visiblePrompts: number;
}

export interface GridEntry<T> {
  /** The competitor; null for the brand ("You"). */
  item: T | null;
  /** 1 for the highest score; null when not ranked. */
  rank: number | null;
  /** Scored, but named in too few prompts to rank. */
  lowSample: boolean;
}

export function rankWithYou<T>(
  items: readonly T[],
  statsOf: (item: T) => GridScore | null,
  nameOf: (item: T) => string,
  you: GridScore | null,
): GridEntry<T>[] {
  type Row = { item: T | null; stats: GridScore | null; name: string; at: number };
  const rows: Row[] = [
    { item: null, stats: you, name: '', at: -1 },
    ...items.map((item, at) => ({ item, stats: statsOf(item), name: nameOf(item), at })),
  ];
  const scored = (row: Row) => row.stats !== null && row.stats.score !== null;
  const ranked = (row: Row) =>
    row.stats !== null && row.stats.score !== null && row.stats.visiblePrompts >= MIN_RANK_PROMPTS;
  // Unscored, the list keeps its order, You after them.
  const order = (a: Row, b: Row) =>
    !scored(a) && !scored(b)
      ? (a.item === null ? 1 : 0) - (b.item === null ? 1 : 0) || a.at - b.at
      : (b.stats?.score ?? -1) - (a.stats?.score ?? -1) ||
        (a.item === null ? -1 : b.item === null ? 1 : a.name.localeCompare(b.name));
  const top = rows.filter(ranked).sort(order);
  const rest = rows.filter((row) => !ranked(row)).sort(order);
  return [
    ...top.map((row, i) => ({ item: row.item, rank: i + 1, lowSample: false })),
    ...rest.map((row) => ({
      item: row.item,
      rank: null,
      lowSample: row.stats !== null && row.stats.score !== null,
    })),
  ];
}

/** The grid shows this many competitors at first; the rest wait behind "Show N more". */
export const GRID_FOLD = 12;

/**
 * The ranked grid folded (the owner's mockup, 30 Nov 2026): its first
 * GRID_FOLD competitors and "Show N more" for the rest, so the head-to-head
 * under it isn't pushed far down. The brand ("You") always shows, wherever it
 * ranks, and so does a competitor `kept` (the one open in the head-to-head).
 * Open, every entry shows; `hidden` is what folding hides either way, 0 when
 * there is nothing to fold.
 */
export function foldGrid<T>(
  entries: readonly GridEntry<T>[],
  kept: (item: T) => boolean,
  open: boolean,
  limit = GRID_FOLD,
): { shown: GridEntry<T>[]; hidden: number } {
  let competitors = 0;
  const folded = entries.filter(({ item }) => {
    if (item === null) return true;
    competitors += 1;
    return competitors <= limit || kept(item);
  });
  const hidden = entries.length - folded.length;
  return { shown: open ? [...entries] : folded, hidden };
}
