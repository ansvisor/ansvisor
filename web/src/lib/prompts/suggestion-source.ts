/**
 * Where Find New Prompts writes a list from (owner, 2026-12-22, option A),
 * as the API's SUGGESTION_SOURCES: every source, the catalog alone, or the
 * categories and products picked in the dialog.
 */
export type SuggestionSource = 'all' | 'catalog' | 'picked';

/** Categories and products one list is written from at most (the API's MAX_PICKED). */
export const MAX_PICKED = 25;

/** The refusal of a list from the catalog alone when it has nothing to write from. */
export const NO_CATALOG = 'no_catalog';

/** The items picked in the dialog, with the names the menu and chips show. */
export interface SuggestionPicks {
  categories: { id: string; name: string }[];
  products: { id: string; title: string }[];
  /** A site's pages, by their Analytics path. */
  pages: { path: string }[];
}

/** What the refresh is asked to write from. */
export type SuggestionFrom =
  | { source: 'all' | 'catalog' }
  | { source: 'picked'; categoryIds: string[]; productIds: string[]; pages: string[] };

/** The menu's choice as the refresh's body: picked items need at least one. */
export function suggestionFrom(
  source: SuggestionSource,
  picks: SuggestionPicks,
): SuggestionFrom | undefined {
  if (source === 'all') return undefined;
  if (source === 'catalog') return { source };
  const categoryIds = picks.categories.map((c) => c.id);
  const productIds = picks.products.map((p) => p.id);
  const pages = picks.pages.map((p) => p.path);
  return categoryIds.length + productIds.length + pages.length > 0
    ? { source, categoryIds, productIds, pages }
    : undefined;
}
