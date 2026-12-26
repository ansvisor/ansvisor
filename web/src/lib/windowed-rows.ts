/**
 * Which rows of a long table to draw: the ones in sight and a little more on
 * each side (components/ui/windowed-table-body.tsx). Numbers only, no DOM.
 */

/** A table of this many rows or fewer is drawn whole. */
export const WINDOW_OVER = 40;
/** The rows drawn before the table is measured: a laptop's screenful. */
export const WINDOW_FIRST_ROWS = 16;
/** How far past each edge rows are drawn (px), so a scroll finds them there. */
export const WINDOW_MARGIN = 240;
/** A row's height until one is measured. */
export const ROW_HEIGHT = 56;

export interface RowRun {
  start: number;
  /** One past the last row. */
  end: number;
}

/** Where each row starts, and at the end where the last one stops: known heights, else the average. */
export function rowOffsets(
  keys: readonly string[],
  heights: ReadonlyMap<string, number>,
  average: number | null,
): number[] {
  const offsets = new Array<number>(keys.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < keys.length; i++) {
    offsets[i + 1] = offsets[i] + (heights.get(keys[i]) ?? average ?? ROW_HEIGHT);
  }
  return offsets;
}

/** The rows between `top` and `top + height`, with the margin; always at least one. */
export function rowsInSight(offsets: readonly number[], top: number, height: number): RowRun {
  const count = offsets.length - 1;
  const from = top - WINDOW_MARGIN;
  const to = top + height + WINDOW_MARGIN;
  let start = 0;
  while (start < count - 1 && offsets[start + 1] <= from) start++;
  let end = start + 1;
  while (end < count && offsets[end] < to) end++;
  return { start, end: Math.min(end, count) };
}

/** The runs to draw, in order, joined where they touch and cut to the rows there are. */
export function drawnRuns(count: number, runs: readonly RowRun[]): RowRun[] {
  const joined: RowRun[] = [];
  const sorted = runs
    .map(({ start, end }) => ({ start: Math.max(0, start), end: Math.min(count, end) }))
    .filter(({ start, end }) => end > start)
    .sort((a, b) => a.start - b.start);
  for (const run of sorted) {
    const last = joined.at(-1);
    if (last && run.start <= last.end) last.end = Math.max(last.end, run.end);
    else joined.push(run);
  }
  return joined;
}

export function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, i) => key === b[i]);
}
