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
  | 'topic'
  | 'stage'
  | 'visibility'
  | 'mentions'
  | 'citations'
  | 'position'
  | 'volume'
  | 'runs'
  | 'added'
  | 'lastRun';

export const ALL_PROMPTS_SORT_KEYS: AllPromptsSortKey[] = [
  'topic',
  'stage',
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

/** The columns whose click gathers equal rows (compareGroups) instead of ranking a figure. */
export type GroupSortKey = 'topic' | 'stage';

export const isGroupSortKey = (key: AllPromptsSortKey): key is GroupSortKey =>
  key === 'topic' || key === 'stage';

/** The way a column sorts on its first click: names from A, the funnel from its top, #1 first. */
export const firstSortDir = (key: AllPromptsSortKey): SortDir =>
  isGroupSortKey(key) || key === 'position' ? 'asc' : 'desc';

/**
 * Two rows by their topic's name or their stage (its place in the funnel),
 * so equal ones sit together: every prompt of the first, then the next's.
 * Rows with none come last both ways, as compareNullsLast keeps figures.
 */
export function compareGroups(
  av: string | number | null,
  bv: string | number | null,
  dir: SortDir,
): number {
  if (av === null || bv === null) return av === bv ? 0 : av === null ? 1 : -1;
  const order =
    typeof av === 'number' && typeof bv === 'number'
      ? av - bv
      : String(av).localeCompare(String(bv), undefined, { sensitivity: 'base', numeric: true });
  return dir === 'asc' ? order : -order;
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
  /**
   * The prompt's Demand: its keywords' monthly Google searches added up
   * (lib/prompt-demand-level.ts), the total its bars rank; none sorts last.
   */
  demand?: number | null;
}

/** A row's value in a column; null when it has none, so it sorts last. */
export function promptSortValue(key: AllPromptsSortKey, row: PromptSortRow): number | null {
  const vis = row.visibility;
  switch (key) {
    // Gathered by compareGroups: no figure of their own.
    case 'topic':
    case 'stage':
      return null;
    case 'visibility':
      return vis ? (vis.score ?? 0) : null;
    case 'mentions':
      return vis ? vis.totalMentions : null;
    case 'citations':
      return vis ? vis.totalCitations : null;
    case 'position':
      return row.position?.avg ?? null;
    case 'volume':
      return row.demand ?? null;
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
