/**
 * Prompts › Suggestions' Export CSV: which suggestions the list's filters
 * keep, and the rows and columns of the file. A plain module, so the
 * Suggestions card and the export read the filters the same way.
 */

import type { PromptSuggestion } from '@/lib/actions/prompt-suggestions';
import type { FunnelStage } from '@/lib/funnel-stages';
import type { DemandLevel } from '@/lib/prompt-demand';
import { demandThirds } from '@/lib/prompt-demand-level';
import {
  fromBusinessHub,
  fromCatalog,
  fromDataSet,
  fromChatGptFanouts,
  fromChatGptFollowUps,
  fromGap,
  fromKeywordImport,
  fromYourData,
  gaSourceData,
  gscSourceData,
} from '@/lib/prompt-suggestion-source';

/** Which data source a row carries, for the Suggestions list's source filter. */
export type SuggestionSourceFilter =
  | 'all'
  | 'data'
  | 'gap'
  | 'data_set'
  | 'gsc'
  | 'ga'
  | 'shopping'
  | 'business_hub'
  | 'fanout'
  | 'chatgpt'
  | 'keyword_import'
  | 'agents';

export const SUGGESTION_SOURCE_FILTERS: SuggestionSourceFilter[] = [
  'all',
  'data',
  'gap',
  'data_set',
  'gsc',
  'ga',
  'shopping',
  'business_hub',
  'fanout',
  'chatgpt',
  'keyword_import',
  'agents',
];

/** The one source a suggestion came from: each a filter of its own. */
export type SuggestionSourceKind = Exclude<SuggestionSourceFilter, 'all' | 'data'>;

/** Where a suggestion came from, as the source filter names it. */
export function suggestionSourceKind(s: PromptSuggestion): SuggestionSourceKind {
  if (gscSourceData(s)) return 'gsc';
  if (gaSourceData(s)) return 'ga';
  if (fromCatalog(s)) return 'shopping';
  if (fromBusinessHub(s)) return 'business_hub';
  if (fromChatGptFanouts(s)) return 'fanout';
  if (fromChatGptFollowUps(s)) return 'chatgpt';
  if (fromKeywordImport(s)) return 'keyword_import';
  if (fromGap(s)) return 'gap';
  if (fromDataSet(s)) return 'data_set';
  return 'agents';
}

/** Whether the source filter keeps a suggestion. */
export function matchesSourceFilter(s: PromptSuggestion, filter: SuggestionSourceFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    // Your own data: Search Console, Analytics and the catalog (owner, 2026-12-22).
    case 'data':
      return fromYourData(s) || fromCatalog(s);
    case 'gsc':
      return gscSourceData(s) !== null;
    case 'ga':
      return gaSourceData(s) !== null;
    case 'shopping':
      return fromCatalog(s);
    case 'business_hub':
      return fromBusinessHub(s);
    case 'fanout':
      return fromChatGptFanouts(s);
    case 'chatgpt':
      return fromChatGptFollowUps(s);
    case 'keyword_import':
      return fromKeywordImport(s);
    case 'gap':
      return fromGap(s);
    case 'data_set':
      return fromDataSet(s);
    case 'agents':
      return !(
        fromYourData(s) ||
        fromCatalog(s) ||
        fromBusinessHub(s) ||
        fromChatGptFanouts(s) ||
        fromChatGptFollowUps(s) ||
        fromKeywordImport(s) ||
        fromGap(s) ||
        fromDataSet(s)
      );
  }
}

/** The Suggestions list's filters, as the card holds them. */
export interface SuggestionListFilters {
  source: SuggestionSourceFilter;
  stage: FunnelStage | 'all';
  search: string;
}

/**
 * Whether the list's filters keep a suggestion. The search reads the text,
 * the text as edited in the list (`editedText`), the topic and the reason.
 */
export function matchesSuggestionFilters(
  s: PromptSuggestion,
  filters: SuggestionListFilters,
  editedText?: string,
): boolean {
  if (filters.stage !== 'all' && s.funnelStage !== filters.stage) return false;
  if (!matchesSourceFilter(s, filters.source)) return false;
  const q = filters.search.trim().toLowerCase();
  if (!q) return true;
  return (
    s.suggestedText.toLowerCase().includes(q) ||
    (editedText ?? '').toLowerCase().includes(q) ||
    (s.topicName ?? '').toLowerCase().includes(q) ||
    (s.reason ?? '').toLowerCase().includes(q)
  );
}

/** The export's columns, in order. */
export const SUGGESTION_EXPORT_HEADERS = [
  'prompt',
  'source',
  'topic',
  'funnel_stage',
  'demand',
  'reason',
  'created_at',
  'status',
] as const;

export type SuggestionExportRow = Record<(typeof SUGGESTION_EXPORT_HEADERS)[number], string>;

/**
 * The file's rows: every suggestion the filters keep. Demand is a level,
 * never the guessed monthly searches (owner, 2026-12-14: no AI volume number
 * to a user): the top third of the brand's open suggestions High, the
 * middle third Medium, the rest Low, so a filter doesn't move a level.
 * Those Ansvisor Agents wrote get none, as on the screen (owner, 2026-12-24):
 * their figure is the AI's guess, not a measurement.
 */
export function suggestionExportRows(
  suggestions: readonly PromptSuggestion[],
  filters: SuggestionListFilters,
  {
    sourceLabel,
    editedTexts = {},
  }: {
    /** The source's name as the list's filter shows it. */
    sourceLabel: (kind: SuggestionSourceKind) => string;
    /** Texts edited in the list, by suggestion id: the file carries the edit. */
    editedTexts?: Record<string, string>;
  },
): SuggestionExportRow[] {
  // A fan-out search has no demand figure: it came in as ChatGPT searched it.
  // A gap's is the AI's guess, as Ansvisor Agents'.
  const measured = (s: PromptSuggestion) =>
    !['agents', 'fanout', 'gap'].includes(suggestionSourceKind(s));
  const levelOf = demandThirds(suggestions.filter(measured).map((s) => s.estVolume ?? 0));
  return suggestions
    .filter((s) => matchesSuggestionFilters(s, filters, editedTexts[s.id]))
    .map((s) => {
      const demand: DemandLevel | null = measured(s) ? levelOf(s.estVolume ?? 0) : null;
      return {
        prompt: editedTexts[s.id]?.trim() || s.suggestedText,
        source: sourceLabel(suggestionSourceKind(s)),
        topic: s.topicName ?? '',
        funnel_stage: s.funnelStage ?? '',
        demand: demand ?? '',
        reason: s.reason ?? '',
        created_at: s.generatedAt,
        status: s.status,
      };
    });
}

/** The rows one read asks for: PostgREST's own cap. */
export const SUGGESTION_PAGE_SIZE = 1000;
/** The most an export reads: well past MAX_WAITING_SUGGESTIONS and the imports beside it. */
export const SUGGESTION_EXPORT_MAX_ROWS = 50_000;

/** One page of a brand's open suggestions, rows `from` to `to`, newest first. */
export type SuggestionPageReader<Row> = (
  from: number,
  to: number,
) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;

/**
 * Every row a reader pages through, past the 1000 rows one read returns: a
 * short page is the end. Throws the first read's error.
 */
export async function readAllSuggestionPages<Row>(
  readPage: SuggestionPageReader<Row>,
  pageSize = SUGGESTION_PAGE_SIZE,
  maxRows = SUGGESTION_EXPORT_MAX_ROWS,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await readPage(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

/**
 * Whether a stored suggestion is a Business Hub one past its 30 days: the
 * list leaves it out (the API's isExpiredBusinessHubRow), so the file does too.
 */
export function isExpiredBusinessHubSuggestion(
  row: { source: string; expires_at: string | null },
  now = Date.now(),
): boolean {
  return (
    row.source === 'business_hub' &&
    row.expires_at !== null &&
    new Date(row.expires_at).getTime() <= now
  );
}
