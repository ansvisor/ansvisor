import type { DemandLevel } from '@/lib/prompt-demand';
import { demandRank } from '@/lib/prompt-demand-level';

export type SortDir = 'asc' | 'desc';

/**
 * Compare two numeric (or null) column values for the All Prompts table.
 *
 * Missing values (`null` — e.g. a prompt with no Demand level or visibility)
 * always sort to the bottom in BOTH directions, so ascending ("weakest first")
 * doesn't push empty rows to the top. Non-null values sort ascending/descending
 * per `dir`.
 */
export function compareNullsLast(av: number | null, bv: number | null, dir: SortDir): number {
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  if (av === bv) return 0;
  const factor = dir === 'asc' ? 1 : -1;
  return av < bv ? -factor : factor;
}

/**
 * The All Prompts table's sortable columns, as the URL's ?sort= names them.
 * `volume` is the Demand column (2026-12-14), which kept the Volume column's
 * name so saved sorts and links still sort by it.
 */
export type AllPromptsSortKey =
  | 'visibility'
  | 'mentions'
  | 'citations'
  | 'position'
  | 'volume'
  | 'runs'
  | 'added'
  | 'lastRun';

export const ALL_PROMPTS_SORT_KEYS: AllPromptsSortKey[] = [
  'visibility',
  'mentions',
  'citations',
  'position',
  'volume',
  'runs',
  'added',
  'lastRun',
];

export function isAllPromptsSortKey(value: string | null): value is AllPromptsSortKey {
  return value !== null && (ALL_PROMPTS_SORT_KEYS as string[]).includes(value);
}

/** What a row's sort reads: when the prompt was added, and the figures loaded beside it. */
export interface PromptSortRow {
  createdAt: string;
  visibility?: {
    score: number | null;
    totalMentions: number;
    totalCitations: number;
    runs: number;
    lastRunAt: string;
  };
  position?: { avg: number | null };
  /** The prompt's Demand level (lib/prompt-demand-level.ts); none sorts last. */
  demand?: DemandLevel | null;
}

/** A row's value in a column; null when it has none, so it sorts last. */
export function promptSortValue(key: AllPromptsSortKey, row: PromptSortRow): number | null {
  const vis = row.visibility;
  switch (key) {
    case 'visibility':
      return vis ? (vis.score ?? 0) : null;
    case 'mentions':
      return vis ? vis.totalMentions : null;
    case 'citations':
      return vis ? vis.totalCitations : null;
    case 'position':
      return row.position?.avg ?? null;
    case 'volume':
      return demandRank(row.demand);
    case 'runs':
      return vis ? vis.runs : null;
    case 'added':
      return Date.parse(row.createdAt);
    case 'lastRun':
      return vis?.lastRunAt ? new Date(vis.lastRunAt).getTime() : null;
  }
}

/** Two rows in a column's order. */
export function comparePromptSortRows(
  key: AllPromptsSortKey,
  a: PromptSortRow,
  b: PromptSortRow,
  dir: SortDir,
): number {
  return compareNullsLast(promptSortValue(key, a), promptSortValue(key, b), dir);
}
