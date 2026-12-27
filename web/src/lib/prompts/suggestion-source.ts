/**
 * Where Find New Prompts writes a list from (owner, 2026-12-22, option A),
 * as the API's SUGGESTION_SOURCES: every source, the catalog alone, the
 * categories and products picked in the dialog, or one of the brand's data
 * sources alone (owner, 2026-12-24), or an Ansvisor Prompt Data Set, an
 * industry's prompts written from Google searches (owner, 2026-12-27).
 */
export type SuggestionSource = 'all' | 'catalog' | 'picked' | 'data_set' | DataSource;

/**
 * A data source a list can come from alone: the brand's visibility gaps
 * (owner, 2026-12-27: prompts whose answers name rivals and not the brand),
 * Search Console, Analytics,
 * ChatGPT's fan-out searches (brought in as searched, with no AI) or its
 * follow-up questions. In the menu's order.
 */
export const DATA_SOURCES = ['gap', 'gsc', 'ga', 'fanout', 'follow_up'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/**
 * How many candidates each data source has (the API's source-counts), null
 * where it couldn't be counted.
 */
export interface DataSourceCounts {
  gap: number | null;
  gsc: number | null;
  ga: number | null;
  fanout: number | null;
  followUp: number | null;
  /** The industries with a published data set, and the brand's own industry. */
  dataSets: PromptDataSets | null;
  /**
   * The sources still being counted: their count here is the last one, or
   * null, and asking again brings the new one.
   */
  pending: (DataSource | 'data_set')[];
}

export interface PromptDataSets {
  own: string | null;
  sets: { industry: string; prompts: number }[];
}

/** The industry a data set's list is for: the one picked, else the brand's own when it has a set. */
export function dataSetIndustry(
  dataSets: PromptDataSets | null | undefined,
  picked: string | null,
): string | null {
  const has = (name: string | null) => dataSets?.sets.some((s) => s.industry === name);
  if (picked && has(picked)) return picked;
  return dataSets?.own && has(dataSets.own) ? dataSets.own : null;
}

/** A data source's count in DataSourceCounts. */
export function dataSourceCount(counts: DataSourceCounts | null, source: DataSource) {
  if (!counts) return null;
  return source === 'follow_up' ? counts.followUp : counts[source];
}

/** The API's names of the sources still being counted, as the menu's; others are left out. */
export function pendingSources(names: unknown): DataSourceCounts['pending'] {
  if (!Array.isArray(names)) return [];
  const known = names.map((n) =>
    n === 'followUp' ? 'follow_up' : n === 'dataSets' ? 'data_set' : n,
  );
  return ([...DATA_SOURCES, 'data_set'] as const).filter((s) => known.includes(s));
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
  | { source: 'data_set'; industry?: string }
  | { source: 'picked'; categoryIds: string[]; productIds: string[]; pages: string[] };

/** The menu's choice as the refresh's body: picked items need at least one. */
export function suggestionFrom(
  source: SuggestionSource,
  picks: SuggestionPicks,
  industry?: string | null,
): SuggestionFrom | undefined {
  if (source === 'all') return undefined;
  if (source === 'data_set') return { source, industry: industry ?? undefined };
  if (source !== 'picked') return { source };
  const categoryIds = picks.categories.map((c) => c.id);
  const productIds = picks.products.map((p) => p.id);
  const pages = picks.pages.map((p) => p.path);
  return categoryIds.length + productIds.length + pages.length > 0
    ? { source, categoryIds, productIds, pages }
    : undefined;
}
