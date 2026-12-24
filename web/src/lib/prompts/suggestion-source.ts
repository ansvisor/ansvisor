/**
 * Where Find New Prompts writes a list from (owner, 2026-12-22, option A),
 * as the API's SUGGESTION_SOURCES: every source, the catalog alone, the
 * categories and products picked in the dialog, or one of the brand's data
 * sources alone (owner, 2026-12-24).
 */
export type SuggestionSource = 'all' | 'catalog' | 'picked' | DataSource;

/**
 * A data source a list can come from alone: Search Console, Analytics,
 * ChatGPT's fan-out searches (brought in as searched, with no AI) or its
 * follow-up questions. In the menu's order.
 */
export const DATA_SOURCES = ['gsc', 'ga', 'fanout', 'follow_up'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/**
 * How many candidates each data source has (the API's source-counts), null
 * where it couldn't be counted.
 */
export interface DataSourceCounts {
  gsc: number | null;
  ga: number | null;
  fanout: number | null;
  followUp: number | null;
}

/** A data source's count in DataSourceCounts. */
export function dataSourceCount(counts: DataSourceCounts | null, source: DataSource) {
  if (!counts) return null;
  return source === 'follow_up' ? counts.followUp : counts[source];
}

/** The refusal of a list from one data source when it has nothing yet (the API's NO_SOURCE_DATA). */
export const NO_SOURCE_DATA = 'no_source_data';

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
  | { source: 'all' | 'catalog' | DataSource }
  | { source: 'picked'; categoryIds: string[]; productIds: string[]; pages: string[] };

/** The menu's choice as the refresh's body: picked items need at least one. */
export function suggestionFrom(
  source: SuggestionSource,
  picks: SuggestionPicks,
): SuggestionFrom | undefined {
  if (source === 'all') return undefined;
  if (source !== 'picked') return { source };
  const categoryIds = picks.categories.map((c) => c.id);
  const productIds = picks.products.map((p) => p.id);
  const pages = picks.pages.map((p) => p.path);
  return categoryIds.length + productIds.length + pages.length > 0
    ? { source, categoryIds, productIds, pages }
    : undefined;
}
