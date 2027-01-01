/**
 * Where a tracked prompt was added from: Tracked Prompts' Source column and
 * filter (owner, 2026-12-28; prompts.added_from, 00751).
 *
 * Written with the prompt by whichever path adds it. A prompt from before
 * that, or one whose source couldn't be written, is read from the suggestion
 * it was accepted from; with neither it is `unknown` ("Added directly"),
 * never a guess. prompts.source_data (00525) is another thing: the catalog
 * items online-store plays measure a prompt by.
 */

import { z } from 'zod';
import { rowsFromColumns, type ColumnRows } from '@/lib/column-rows';
import {
  businessHubSourceData,
  catalogProductSourceData,
  catalogSourceData,
  chatGptFanoutSourceData,
  chatGptFollowUpSourceData,
  dataSetSourceData,
  gapSourceData,
  gaSourceData,
  googleKeywordSourceData,
  gscSourceData,
  keywordImportSourceData,
  type PromptSuggestionSource,
  type SuggestionSourceData,
} from '@/lib/prompt-suggestion-source';
import type { Prompt } from '@/types';

/** The sources, in the filter's order. `unknown` is read, never written. */
export const PROMPT_ORIGIN_IDS = [
  'manual',
  'import',
  'library',
  // Written when the brand was set up.
  'setup',
  // Written for one topic: By topic, a topic idea, Today's "Suggest 5 prompts".
  'topic',
  // Written for one page's address, on AI Traffic.
  'url',
  'gsc',
  'ga',
  'chatgpt',
  'fanout',
  // Tracked from the Fan-outs tab: a search any platform ran.
  'fan_outs',
  'gap',
  'catalog',
  'keyword_import',
  'business_hub',
  'data_set',
  // Google's People Also Ask, on a prompt's Demand.
  'paa',
  'agents',
  'chat',
  'mcp',
  'unknown',
] as const;

export type PromptOriginId = (typeof PROMPT_ORIGIN_IDS)[number];

export interface PromptOrigin {
  source: PromptOriginId;
  /** The search, page, topic, category or product behind it, as text. */
  detail?: string;
  /** With `chatgpt` and `fanout`: the answers behind it. */
  count?: number;
  /** With `catalog`: what `detail` names. */
  kind?: 'category' | 'product';
}

/** The detail kept at most: the column holds 2 KB (00751). */
const DETAIL_CHARS = 200;

const detailOf = (value: unknown): { detail?: string } => {
  const text =
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, DETAIL_CHARS) : '';
  return text ? { detail: text } : {};
};

const originSchema = z.object({
  source: z.enum(PROMPT_ORIGIN_IDS).exclude(['unknown']),
  detail: z.unknown().optional(),
  count: z.number().int().min(0).max(1_000_000_000).optional().catch(undefined),
  kind: z.enum(['category', 'product']).optional().catch(undefined),
});

/** The value as it may be written or shown, cut to size; null for anything else. */
export function validPromptOrigin(value: unknown): PromptOrigin | null {
  const parsed = originSchema.safeParse(value);
  if (!parsed.success) return null;
  const { source, detail, count, kind } = parsed.data;
  return {
    source,
    ...detailOf(detail),
    ...(count !== undefined ? { count } : {}),
    ...(kind ? { kind } : {}),
  };
}

/** The paths importPrompts saves for, as its callers name them. */
export const IMPORT_ORIGINS = ['manual', 'import', 'library', 'topic'] as const;
export type ImportOrigin = (typeof IMPORT_ORIGINS)[number];

/** A row's source in importPrompts: By topic keeps its topic's name. Null for an unknown path. */
export function importOrigin(from: unknown, topic: string | null): PromptOrigin | null {
  if (!IMPORT_ORIGINS.includes(from as ImportOrigin)) return null;
  return validPromptOrigin({ source: from, ...(from === 'topic' ? { detail: topic } : {}) });
}

/** The sources a page's prompts may name besides the page: the searches they were written from. */
const PAGE_SEARCHES: readonly PromptOriginId[] = ['gsc', 'keyword_import'];

/** The source of a prompt found for a page: the search it was written from, else the page. */
export function pagePromptOrigin(said: unknown, pageUrl: string): PromptOrigin {
  const origin = validPromptOrigin(said);
  return origin?.detail && PAGE_SEARCHES.includes(origin.source) ? origin : pageOrigin(pageUrl);
}

/** The source of a prompt written for a page: its path, without the query. */
export function pageOrigin(pageUrl: string | null): PromptOrigin {
  let path: string | null = null;
  try {
    path = pageUrl ? new URL(pageUrl).pathname : null;
  } catch {
    // Not an address: the source alone.
  }
  return { source: 'url', ...detailOf(path) };
}

/**
 * The source of a prompt accepted from a suggestion, by what the suggestion
 * was drawn from. Null for a source this version doesn't know.
 */
export function suggestionOrigin(row: {
  source: unknown;
  source_data: unknown;
}): PromptOrigin | null {
  const s = {
    source: row.source as PromptSuggestionSource,
    sourceData:
      row.source_data && typeof row.source_data === 'object'
        ? (row.source_data as SuggestionSourceData)
        : null,
  };
  const answers = (count: unknown) => (typeof count === 'number' ? { count } : {});
  switch (s.source) {
    case 'gsc':
      return validPromptOrigin({ source: 'gsc', detail: gscSourceData(s)?.query });
    case 'ga':
      return validPromptOrigin({ source: 'ga', detail: gaSourceData(s)?.landingPage });
    case 'chatgpt':
      return validPromptOrigin({
        source: 'chatgpt',
        ...answers(chatGptFollowUpSourceData(s)?.answers),
      });
    case 'fanout':
      return validPromptOrigin({
        source: 'fanout',
        ...answers(chatGptFanoutSourceData(s)?.answers),
      });
    case 'catalog': {
      const product = catalogProductSourceData(s);
      if (product) {
        return validPromptOrigin({ source: 'catalog', detail: product.product, kind: 'product' });
      }
      const category = catalogSourceData(s);
      return validPromptOrigin({
        source: 'catalog',
        ...(category ? { detail: category.category, kind: 'category' } : {}),
      });
    }
    case 'keyword_import':
      return validPromptOrigin({
        source: 'keyword_import',
        detail: keywordImportSourceData(s)?.groupLabel,
      });
    case 'business_hub':
      return validPromptOrigin({
        source: 'business_hub',
        detail: businessHubSourceData(s)?.topic,
      });
    case 'gap':
      return validPromptOrigin({ source: 'gap', detail: gapSourceData(s)?.gapPrompt });
    case 'data_set':
      return validPromptOrigin({
        source: 'data_set',
        detail: dataSetSourceData(s)?.dataSetIndustry,
      });
    case 'llm':
    case 'heuristic':
      // The person's own list, given to the Playbook's prompt fill (00785).
      if ((s.sourceData as { own?: unknown } | null)?.own === true) return { source: 'import' };
      return validPromptOrigin({ source: 'agents', detail: googleKeywordSourceData(s)?.keyword });
    default:
      return null;
  }
}

/** Each prompt's source, by its id. */
export type PromptOrigins = Record<string, PromptOrigin>;

/** One prompt as brand_prompt_sources gives it (00751). */
interface SourceRow {
  id: string;
  added_from: unknown;
  suggestion_source: unknown;
  suggestion_data: unknown;
}

/** Each prompt's source from brand_prompt_sources' columns; `unknown` where nothing says. */
export function promptOriginsFrom(columns: unknown): PromptOrigins {
  const out: PromptOrigins = {};
  for (const row of rowsFromColumns<SourceRow & Record<string, unknown>>(
    columns as ColumnRows<SourceRow & Record<string, unknown>>,
  )) {
    out[row.id] = validPromptOrigin(row.added_from) ??
      suggestionOrigin({ source: row.suggestion_source, source_data: row.suggestion_data }) ?? {
        source: 'unknown',
      };
  }
  return out;
}

/** A source from a request; null (All sources) for none or an unknown one. */
export function promptOriginIdOf(value: unknown): PromptOriginId | null {
  return PROMPT_ORIGIN_IDS.includes(value as PromptOriginId) ? (value as PromptOriginId) : null;
}

/** The rows from one source; every row without one picked. */
export function originPrompts<T extends Pick<Prompt, 'id'>>(
  rows: T[],
  source: PromptOriginId | null,
  origins: PromptOrigins | null,
): T[] {
  return source ? rows.filter((p) => origins?.[p.id]?.source === source) : rows;
}

/**
 * How many of `rows` came from each source, for the filter: every source
 * one of the brand's prompts (`all`) has, with 0 where the other filters
 * leave none.
 */
export function countOrigins(
  rows: readonly Pick<Prompt, 'id'>[],
  all: readonly Pick<Prompt, 'id'>[],
  origins: PromptOrigins,
): Partial<Record<PromptOriginId, number>> {
  const counts: Partial<Record<PromptOriginId, number>> = {};
  for (const p of all) {
    const source = origins[p.id]?.source;
    if (source) counts[source] ??= 0;
  }
  for (const p of rows) {
    const source = origins[p.id]?.source;
    if (source) counts[source] = (counts[source] ?? 0) + 1;
  }
  return counts;
}
