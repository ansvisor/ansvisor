/**
 * Named views of a list's filters (#4238, saved_views 00796): what a view
 * holds and how two are compared, for any page. Each page turns its own
 * filters into `filters` and back (prompt-saved-views.ts for Tracked Prompts);
 * a filter left on its usual choice isn't in it.
 */

/** The pages with saved views; the table's check names the same ones. */
export const SAVED_VIEW_PAGES = ['prompts'] as const;
export type SavedViewPage = (typeof SAVED_VIEW_PAGES)[number];

export type ViewFilters = Record<string, string | string[]>;

/** A table's columns as a view keeps them. */
export interface ViewColumns {
  order: string[];
  hidden: string[];
}

export interface SavedViewConfig {
  filters: ViewFilters;
  /** Only in a view saved with "Keep my columns". */
  columns?: ViewColumns;
}

export interface SavedView {
  id: string;
  name: string;
  /** Everyone on the brand has it; else it's the person's own. */
  shared: boolean;
  config: SavedViewConfig;
}

export const VIEW_NAME_MAX = 60;
/** Views one person keeps on a brand's page, and as many shared ones. */
export const VIEWS_MAX = 30;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((v) => typeof v === 'string') ? (value as string[]) : null;

/** A stored config, read leniently: what isn't a filter or a column list is left out. */
export function readViewConfig(raw: unknown): SavedViewConfig {
  const filters: ViewFilters = {};
  const stored = isObject(raw) && isObject(raw.filters) ? raw.filters : {};
  for (const [key, value] of Object.entries(stored)) {
    const kept = typeof value === 'string' ? value : strings(value);
    if (kept !== null && kept.length > 0) filters[key] = kept;
  }
  const columns = isObject(raw) && isObject(raw.columns) ? raw.columns : null;
  const order = strings(columns?.order);
  const hidden = strings(columns?.hidden);
  return { filters, ...(order && hidden ? { columns: { order, hidden } } : {}) };
}

/** The same choices, whatever order the filters or a filter's values are in. */
export function sameFilters(a: ViewFilters, b: ViewFilters): boolean {
  const canonical = (filters: ViewFilters) =>
    JSON.stringify(
      Object.entries(filters)
        .map(([key, value]) => [key, Array.isArray(value) ? [...value].sort() : value] as const)
        .sort(([x], [y]) => (x < y ? -1 : 1)),
    );
  return canonical(a) === canonical(b);
}
