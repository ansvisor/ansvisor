/**
 * Shapes and guards for the evidence behind a prompt suggestion.
 *
 * A plain module rather than part of `lib/actions/prompt-suggestions.ts`,
 * because that file is `'use server'` and every runtime export of a server
 * module has to be an async server action — a synchronous helper there fails
 * the production build, not the type check.
 */

import { z } from 'zod';

export type GscSuggestionBadge = 'protect_traffic' | 'capture_demand' | 'low_competition';

export interface GscSuggestionSourceData {
  query: string;
  impressions: number;
  clicks: number;
  avgPosition: number | null;
  badge: GscSuggestionBadge | null;
  competitionIndex: number | null;
}

/**
 * Evidence behind an Analytics-derived suggestion (#705): either a page that
 * earns and has no prompt coverage, or one an AI engine already refers to.
 */
export interface GaSuggestionSourceData {
  landingPage: string;
  /** `picked`: a page the person picked in Find New Prompts (owner, 2026-12-22). */
  kind: 'revenue_blind_spot' | 'ai_momentum' | 'picked';
  rank: number;
  sessions: number;
  keyEvents: number;
  transactions: number;
  revenue: number;
  aiSessions: number;
  aiPlatforms: string[];
  pageTitle: string | null;
}

/**
 * The catalog category behind a shopping suggestion (ECOM-003): its live
 * products and, when they share a currency, their price band.
 */
export interface CatalogSuggestionSourceData {
  category: string;
  /** The category's id (AC plan P-8); absent on suggestions made before it. */
  categoryId?: string | null;
  products: number;
  priceLow: number | null;
  priceHigh: number | null;
  /** The round price most of its products sell under. */
  priceUnder: number | null;
  currency: string | null;
  /** A focus category's, or one whose turn it was (scale PR 24); absent before. */
  slot?: 'focus' | 'rotation';
}

/**
 * The catalog product behind a buyer question (AC plan P-8): one of the
 * brand's best-selling products, or one AI shopping answers show most.
 */
export interface CatalogProductSuggestionSourceData {
  product: string;
  productId: string;
  productType: string | null;
  /** Its most specific category, when it has one. */
  category: string | null;
  categoryId: string | null;
  /** Tracked prompts whose AI shopping cards showed it, in the last 30 days. */
  cardPrompts: number;
  orders: number;
  /**
   * A comparison (scale PR 23): the other product of the same category it is
   * asked against, both selling or both shown on AI shopping cards (`basis`).
   * Absent on a question about one product.
   */
  pairWith?: { product: string; productId: string; cardPrompts: number; orders: number };
  basis?: 'orders' | 'cards';
}

/**
 * The ChatGPT Business Hub discovery topic behind a suggestion (Business Hub
 * plan, PR 6; 00527): what a person copied from Business Hub's Insights,
 * the last day of the period it was shown for when they gave it, and when
 * they entered it.
 */
export interface BusinessHubSuggestionSourceData {
  topic: string;
  periodEnd: string | null;
  enteredAt: string;
}

/**
 * A follow-up question ChatGPT suggested after the brand's tracked answers
 * (#3530; 00652): the question as ChatGPT put it, and how many answers in the
 * last 30 days suggested it.
 */
export interface ChatGptFollowUpSuggestionSourceData {
  question: string;
  answers: number;
}

/**
 * A web search ChatGPT ran while answering the brand's tracked prompts,
 * brought in as it searched it (owner, 2026-12-24; 00683): the search, how
 * many answers in the last 30 days ran it, how many of the brand's prompts
 * it ran for and one of them.
 */
export interface ChatGptFanoutSuggestionSourceData {
  query: string;
  answers: number;
  prompts: number;
  examplePrompt: string | null;
}

/**
 * The visibility gap a suggestion came from (owner, 2026-12-27; 00739): the
 * tracked prompt, how many of its answers in the last 14 days named rivals
 * and the brand, the rivals named most, and Google Trends when its keyword
 * is rising (`change` in percent over 12 months, null when it rose from
 * nothing).
 */
export interface GapSuggestionSourceData {
  promptId: string;
  gapPrompt: string;
  answers: number;
  brandAnswers: number;
  rivalAnswers: number;
  rivals: string[];
  rising: { keyword: string; change: number | null } | null;
}

/**
 * A prompt of an Ansvisor Prompt Data Set (00741): the set's industry, the
 * Google keywords the prompt was written from with their worldwide searches a
 * month, and those searches together (null when Google gave none).
 */
export interface DataSetSuggestionSourceData {
  dataSetIndustry: string;
  keywords: { text: string; volume: number | null }[];
  searches: number | null;
}

/**
 * A prompt written for a group of a keyword import's keywords (#3645): the
 * group, by its key and its name, and the keywords the prompt covers.
 */
export interface KeywordImportSuggestionSourceData {
  group: string;
  groupLabel: string;
  keywords: string[];
  coversMore: number;
  /** The prompt is about another of the brand's topics than its group, and goes under that one. */
  ownTopic?: boolean;
  /** What the group is about in the store's catalog (00734): a category, or a product. */
  catalog?: {
    category: string | null;
    categoryId: string | null;
    product?: string;
    productId?: string;
  };
}

/**
 * The Google keyword behind a suggestion of the brand's first list, with its
 * searches a month in the brand's country (server/src/lib/suggestion-keywords.js).
 */
export interface GoogleKeywordSuggestionSourceData {
  keyword: string;
  searches: number;
  region: string;
}

export type SuggestionSourceData =
  | GoogleKeywordSuggestionSourceData
  | GscSuggestionSourceData
  | GaSuggestionSourceData
  | CatalogSuggestionSourceData
  | CatalogProductSuggestionSourceData
  | BusinessHubSuggestionSourceData
  | ChatGptFollowUpSuggestionSourceData
  | ChatGptFanoutSuggestionSourceData
  | KeywordImportSuggestionSourceData
  | GapSuggestionSourceData
  | DataSetSuggestionSourceData;

export type PromptSuggestionSource =
  | 'llm'
  | 'heuristic'
  | 'gsc'
  | 'ga'
  | 'catalog'
  | 'business_hub'
  | 'chatgpt'
  | 'fanout'
  | 'keyword_import'
  | 'gap'
  | 'data_set';

interface SourceCarrier {
  source: PromptSuggestionSource;
  sourceData: SuggestionSourceData | null;
}

/**
 * Narrow `sourceData` to the shape its source promises.
 *
 * The `source` column and the payload are written together but read apart, so
 * these check both. A row whose source says one thing and whose payload says
 * another renders as a plain suggestion instead of reading fields that are not
 * there.
 */
export function gscSourceData(s: SourceCarrier): GscSuggestionSourceData | null {
  return s.source === 'gsc' && s.sourceData && 'query' in s.sourceData
    ? (s.sourceData as GscSuggestionSourceData)
    : null;
}

export function gaSourceData(s: SourceCarrier): GaSuggestionSourceData | null {
  return s.source === 'ga' && s.sourceData && 'landingPage' in s.sourceData ? s.sourceData : null;
}

/** A shopping question drawn from one of the catalog's categories. */
export function catalogSourceData(s: SourceCarrier): CatalogSuggestionSourceData | null {
  return s.source === 'catalog' &&
    s.sourceData &&
    'category' in s.sourceData &&
    !('productId' in s.sourceData)
    ? (s.sourceData as CatalogSuggestionSourceData)
    : null;
}

/** A buyer question about one of the catalog's top products (AC plan P-8). */
export function catalogProductSourceData(
  s: SourceCarrier,
): CatalogProductSuggestionSourceData | null {
  return s.source === 'catalog' &&
    s.sourceData &&
    'productId' in s.sourceData &&
    typeof s.sourceData.productId === 'string'
    ? s.sourceData
    : null;
}

/** A prompt written from one of ChatGPT Business Hub's discovery topics. */
export function businessHubSourceData(s: SourceCarrier): BusinessHubSuggestionSourceData | null {
  return s.source === 'business_hub' &&
    s.sourceData &&
    'topic' in s.sourceData &&
    typeof s.sourceData.topic === 'string' &&
    'enteredAt' in s.sourceData
    ? s.sourceData
    : null;
}

/**
 * From ChatGPT Business Hub: Prompt Suggestions' "ChatGPT Business Hub"
 * filter. By its source alone, so a row whose topic can't be read is still
 * kept out of "Ansvisor Agents only".
 */
export function fromBusinessHub(s: SourceCarrier): boolean {
  return s.source === 'business_hub';
}

/** A prompt written for a keyword import's group (#3645). */
export function keywordImportSourceData(
  s: SourceCarrier,
): KeywordImportSuggestionSourceData | null {
  return s.source === 'keyword_import' &&
    s.sourceData &&
    'groupLabel' in s.sourceData &&
    typeof s.sourceData.groupLabel === 'string' &&
    Array.isArray((s.sourceData as KeywordImportSuggestionSourceData).keywords)
    ? (s.sourceData as KeywordImportSuggestionSourceData)
    : null;
}

/**
 * From a keyword import: Prompt Suggestions' "Keyword import" filter. By its
 * source alone, like Business Hub's.
 */
export function fromKeywordImport(s: SourceCarrier): boolean {
  return s.source === 'keyword_import';
}

/** A prompt written from a follow-up question ChatGPT suggested (#3530). */
export function chatGptFollowUpSourceData(
  s: SourceCarrier,
): ChatGptFollowUpSuggestionSourceData | null {
  return s.source === 'chatgpt' &&
    s.sourceData &&
    'question' in s.sourceData &&
    typeof s.sourceData.question === 'string' &&
    'answers' in s.sourceData
    ? s.sourceData
    : null;
}

/**
 * From ChatGPT's follow-up questions: Prompt Suggestions' "ChatGPT follow-ups"
 * filter. By its source alone, like Business Hub's.
 */
export function fromChatGptFollowUps(s: SourceCarrier): boolean {
  return s.source === 'chatgpt';
}

/** A web search ChatGPT ran for the brand's prompts, as it searched it. */
export function chatGptFanoutSourceData(
  s: SourceCarrier,
): ChatGptFanoutSuggestionSourceData | null {
  return s.source === 'fanout' &&
    s.sourceData &&
    'query' in s.sourceData &&
    typeof s.sourceData.query === 'string' &&
    'prompts' in s.sourceData &&
    typeof s.sourceData.prompts === 'number'
    ? (s.sourceData as ChatGptFanoutSuggestionSourceData)
    : null;
}

/**
 * From ChatGPT's fan-out searches: Prompt Suggestions' "ChatGPT fan-outs"
 * filter. By its source alone, like the follow-ups'.
 */
export function fromChatGptFanouts(s: SourceCarrier): boolean {
  return s.source === 'fanout';
}

/** A prompt written from one of the brand's visibility gaps. */
export function gapSourceData(s: SourceCarrier): GapSuggestionSourceData | null {
  return s.source === 'gap' &&
    s.sourceData &&
    'gapPrompt' in s.sourceData &&
    typeof s.sourceData.gapPrompt === 'string' &&
    Array.isArray(s.sourceData.rivals)
    ? s.sourceData
    : null;
}

/**
 * From a visibility gap: Prompt Suggestions' "Gaps" filter. By its source
 * alone, like the follow-ups'.
 */
export function fromGap(s: SourceCarrier): boolean {
  return s.source === 'gap';
}

/** The Google keyword behind one of our own suggestions, and its searches; null without one. */
export function googleKeywordSourceData(
  s: SourceCarrier,
): GoogleKeywordSuggestionSourceData | null {
  return s.source === 'llm' &&
    s.sourceData &&
    'keyword' in s.sourceData &&
    'searches' in s.sourceData
    ? s.sourceData
    : null;
}

/** A prompt of an Ansvisor Prompt Data Set. */
export function dataSetSourceData(s: SourceCarrier): DataSetSuggestionSourceData | null {
  return s.source === 'data_set' &&
    s.sourceData &&
    'dataSetIndustry' in s.sourceData &&
    Array.isArray(s.sourceData.keywords)
    ? s.sourceData
    : null;
}

/** From a data set: Prompt Suggestions' "Prompt Data Sets" filter. */
export function fromDataSet(s: SourceCarrier): boolean {
  return s.source === 'data_set';
}

/** Drawn from the brand's catalog, a category or a product: Prompt Suggestions' "Shopping" filter. */
export function fromCatalog(s: SourceCarrier): boolean {
  return catalogSourceData(s) !== null || catalogProductSourceData(s) !== null;
}

/**
 * Where a tracked prompt came from (prompts.source_data, 00525): the catalog
 * category or the products of the suggestion it was accepted from, so
 * online-store plays and measurement know what it is about.
 */
export type PromptSourceData =
  | {
      kind: 'catalog_category';
      category_id: string | null;
      category: string;
      suggested_at: string;
    }
  | {
      kind: 'catalog_product';
      product_ids: string[];
      category_id: string | null;
      category: string | null;
      suggested_at: string;
    };

/** A category's name kept with a prompt at most: the column stays a few kilobytes (00525). */
const CATEGORY_CHARS = 300;
const suggestedAt = z.iso.datetime({ offset: true });

/** prompts.source_data as it may be written: the two kinds, ids and nothing else. */
const promptSourceDataSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('catalog_category'),
    category_id: z.guid().nullable(),
    category: z.string().min(1).max(CATEGORY_CHARS),
    suggested_at: suggestedAt,
  }),
  z.strictObject({
    kind: z.literal('catalog_product'),
    product_ids: z.array(z.guid()).min(1).max(10),
    category_id: z.guid().nullable(),
    category: z.string().min(1).max(CATEGORY_CHARS).nullable(),
    suggested_at: suggestedAt,
  }),
]);

/** The value when it is a prompt's source as it may be written, else null. */
export function validPromptSourceData(value: unknown): PromptSourceData | null {
  const parsed = promptSourceDataSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * What a prompt accepted from this suggestion keeps of where it came from:
 * the catalog's category or product, with when it was suggested; a keyword
 * group's match counts as one (00734). Null for
 * any other suggestion, whose prompt keeps nothing.
 */
export function promptSourceData(
  s: SourceCarrier & { generatedAt: string },
): PromptSourceData | null {
  const product = catalogProductSourceData(s);
  if (product) {
    return {
      kind: 'catalog_product',
      // A comparison keeps both products.
      product_ids:
        typeof product.pairWith?.productId === 'string' &&
        product.pairWith.productId !== product.productId
          ? [product.productId, product.pairWith.productId]
          : [product.productId],
      category_id: product.categoryId ?? null,
      category: product.category ? product.category.slice(0, CATEGORY_CHARS) : null,
      suggested_at: s.generatedAt,
    };
  }
  const category = catalogSourceData(s);
  if (category) {
    return {
      kind: 'catalog_category',
      category_id: category.categoryId ?? null,
      category: category.category.slice(0, CATEGORY_CHARS),
      suggested_at: s.generatedAt,
    };
  }
  const matched = keywordImportSourceData(s)?.catalog;
  if (matched?.productId) {
    return {
      kind: 'catalog_product',
      product_ids: [matched.productId],
      category_id: matched.categoryId ?? null,
      category: matched.category ? matched.category.slice(0, CATEGORY_CHARS) : null,
      suggested_at: s.generatedAt,
    };
  }
  if (matched?.category) {
    return {
      kind: 'catalog_category',
      category_id: matched.categoryId ?? null,
      category: matched.category.slice(0, CATEGORY_CHARS),
      suggested_at: s.generatedAt,
    };
  }
  return null;
}

/**
 * Whether a write was refused for naming `column` on a database without it
 * yet (an unknown column) or against its check: the caller writes again
 * without it, so the prompt is still added.
 */
export function columnRefused(
  error: { code?: string; message?: string } | null | undefined,
  column: string,
): boolean {
  return (
    ['42703', 'PGRST204', '23514'].includes(error?.code ?? '') &&
    (error?.message ?? '').includes(column)
  );
}

/**
 * Writes a prompt with the optional `columns` its database may not have yet:
 * one the database refuses (columnRefused) is left out and the write tried
 * again, so the prompt is added without it. `write` puts in the columns still
 * `kept`.
 */
export async function writeWithoutRefused<
  R extends { error: { code?: string; message?: string } | null },
>(columns: readonly string[], write: (kept: ReadonlySet<string>) => PromiseLike<R>): Promise<R> {
  const kept = new Set(columns);
  for (;;) {
    const result = await write(kept);
    const refused = [...kept].find((column) => columnRefused(result.error, column));
    if (!refused) return result;
    console.warn(`[prompts] ${refused} not kept:`, result.error?.message);
    kept.delete(refused);
  }
}

/**
 * Built from the brand's own Search Console or Analytics data: Prompt
 * Suggestions' "From your data" filter, which Getting started links to.
 */
export function fromYourData(s: SourceCarrier): boolean {
  return gscSourceData(s) !== null || gaSourceData(s) !== null;
}
