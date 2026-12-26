import type * as integrations from '@/lib/actions/integrations';
import type * as keywordImports from '@/lib/actions/keyword-imports';
import type * as promptSuggestions from '@/lib/actions/prompt-suggestions';
import type * as topic from '@/lib/actions/topic';
import type * as topicMap from '@/lib/actions/topic-map';
import type * as topicSuggestions from '@/lib/actions/topic-suggestions';

/**
 * Prompts › Suggestions' and › Topics' reads, from the browser, through one
 * route (/api/prompts/tabs) rather than as server actions.
 *
 * Next runs a page's server actions one at a time: the lists waited for the
 * menu's dots, the data sources, the brand's tracking window and each other,
 * 10 to 11 s until the tab was filled on a big brand (2026-12-26). Fetches to
 * a route run side by side, so a tab takes its slowest read. Each function
 * keeps its server action's name and arguments; the route calls that action
 * with the member's session. The same pattern as Tracked Prompts'
 * (prompts-reads.ts) and Content's (content-reads.ts).
 */

export const PROMPT_TAB_READS = [
  // Suggestions: the list, the data sources above it, each source's count.
  'promptSuggestions',
  'suggestionSources',
  'suggestionSourceCounts',
  // Suggestions' card of the latest keyword import.
  'latestKeywordImport',
  // Suggestions' and Topics' topic ideas.
  'topicSuggestions',
  // Topics: the list, and the map.
  'topicsOverview',
  'topicMap',
] as const;
export type PromptTabRead = (typeof PROMPT_TAB_READS)[number];

async function read<T>(name: PromptTabRead, args: unknown[]): Promise<T> {
  const res = await fetch('/api/prompts/tabs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ read: name, args }),
  });
  const body = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!res.ok) throw new Error(body.error || `Failed to load ${name}`);
  return body.data as T;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Read = (...args: any[]) => Promise<unknown>;
const via =
  <F extends Read>(name: PromptTabRead) =>
  (...args: Parameters<F>) =>
    read<Awaited<ReturnType<F>>>(name, args);

export const getPromptSuggestions =
  via<typeof promptSuggestions.getPromptSuggestions>('promptSuggestions');
export const getSuggestionSourceStates =
  via<typeof integrations.getSuggestionSourceStates>('suggestionSources');
export const getLatestKeywordImport =
  via<typeof keywordImports.getLatestKeywordImport>('latestKeywordImport');
export const getTopicSuggestions =
  via<typeof topicSuggestions.getTopicSuggestions>('topicSuggestions');
export const getTopicsOverview = via<typeof topic.getTopicsOverview>('topicsOverview');
export const getTopicMap = via<typeof topicMap.getTopicMap>('topicMap');

/** Null when unread, as the action answers: the menu then shows no counts. */
export const getSuggestionSourceCounts = (
  brandId: string,
): ReturnType<typeof promptSuggestions.getSuggestionSourceCounts> =>
  read<Awaited<ReturnType<typeof promptSuggestions.getSuggestionSourceCounts>>>(
    'suggestionSourceCounts',
    [brandId],
  ).catch(() => null);
