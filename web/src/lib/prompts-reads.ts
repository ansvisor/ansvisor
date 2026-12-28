import type * as prompt from '@/lib/actions/prompt';
import type * as fanout from '@/lib/actions/fanout';
import type * as lostPrompts from '@/lib/actions/lost-prompts';
import type * as volumes from '@/lib/actions/volumes';
import type { VolumeAnalysisStatus } from '@/lib/actions/volumes';
import type { PromptOrigins } from '@/lib/prompt-origin';
import type { PromptTablePage, PromptTableQuery } from '@/lib/prompt-table-page';
import { unpackFanout, type PackedFanout } from '@/lib/fanout-windows';
import type { Prompt } from '@/types';

/**
 * Tracked Prompts' reads, from the browser, through one route
 * (/api/prompts/read) rather than as server actions: the table's rows
 * (getPromptsPageData, with its columns, its Improve links and Track now's
 * prompts) and, beside them, the volumes with the volume run's status.
 *
 * Next runs a page's server actions one at a time, so the table's read used
 * to wait for every action sent before it: the menu's dots, the page's
 * column views, the content quota, the first run's status. A fetch to a
 * route runs alongside them. Each function keeps its server action's name
 * and arguments; the route calls that action with the member's session.
 * The same pattern as the Visibility tabs' (visibility-reads.ts).
 */

/** The reads, by name: /api/prompts/read takes these. */
type PromptsRead =
  | 'pageData'
  | 'volumes'
  | 'volumeStatus'
  | 'texts'
  | 'tablePage'
  | 'matching'
  | 'moves'
  | 'rivalLeads'
  | 'platformFigures'
  | 'citationPositions'
  | 'origins'
  | 'fanout';

async function read<T>(name: PromptsRead, args: unknown[]): Promise<T> {
  const res = await fetch('/api/prompts/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ read: name, args }),
  });
  const body = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!res.ok) throw new Error(body.error || `Failed to load ${name}`);
  return body.data as T;
}

/** The page read's options (getPromptsPageData's), with the route's own. */
export type PromptsReadOptions = NonNullable<Parameters<typeof prompt.getPromptsPageData>[1]> & {
  /** A brand with more prompts answers a summary; its table pages on the server. */
  serverOver?: number;
  /** Not from the server's minute of cache: after a change. */
  fresh?: boolean;
  /** With serverOver: the table's first page, read in the same request. */
  table?: PromptTableQuery & { volumes: boolean };
};

export const readPromptsPageData = (
  brandId: string,
  options?: PromptsReadOptions,
): ReturnType<typeof prompt.getPromptsPageData> =>
  read('pageData', options ? [brandId, options] : [brandId]);

/** One page of a large brand's table, searched, filtered and sorted on the server. */
export const readPromptTablePage = (
  brandId: string,
  options: PromptsReadOptions,
  query: PromptTableQuery & { volumes: boolean },
): Promise<PromptTablePage> => read('tablePage', [brandId, options, query]);

/** Every prompt a large brand's search and filters match, for "Select all matching". */
export const readMatchingPrompts = (
  brandId: string,
  options: PromptsReadOptions,
  query: PromptTableQuery & { volumes: boolean },
): Promise<Prompt[]> => read('matching', [brandId, options, { ...query, volumes: false }]);

/**
 * Above this many prompts a brand's table pages on the server (Scale PR 5);
 * undefined: never, every brand reads its whole roster, as before. Set by
 * NEXT_PUBLIC_PROMPTS_SERVER_OVER once both ways were measured on live
 * brands; `?paging=server` on the page forces it on one brand to measure.
 */
export const SERVER_PAGING_OVER: number | undefined =
  Number(process.env.NEXT_PUBLIC_PROMPTS_SERVER_OVER) > 0
    ? Number(process.env.NEXT_PUBLIC_PROMPTS_SERVER_OVER)
    : undefined;

/** The brand's volumes and quota, and whether an analysis is running (null when unread). */
export type PromptVolumesRead = Awaited<ReturnType<typeof volumes.getPromptVolumes>> & {
  status: VolumeAnalysisStatus | null;
};

export const readPromptVolumes = (
  ...args: Parameters<typeof volumes.getPromptVolumes>
): Promise<PromptVolumesRead> => read('volumes', args);

/** Whether a volume analysis is running: a large brand's volumes come with its table's pages. */
export const readPromptVolumeStatus = (brandId: string): Promise<VolumeAnalysisStatus | null> =>
  read('volumeStatus', [brandId]);

/** Every prompt's text, for a large brand's duplicate checks. */
export const readPromptTexts = (brandId: string, options: PromptsReadOptions): Promise<string[]> =>
  read('texts', [brandId, options]);

/** Performance › Lost and Won: the prompts lost and won over the period. */
export const readPromptMoves = (
  ...args: Parameters<typeof lostPrompts.getPromptMoves>
): ReturnType<typeof lostPrompts.getPromptMoves> => read('moves', args);

/** The Competitor filter: the prompts each competitor is ahead on over the table's days. */
export const readRivalLeads = (
  ...args: Parameters<typeof lostPrompts.getRivalLeads>
): ReturnType<typeof lostPrompts.getRivalLeads> => read('rivalLeads', args);

/** The platform filter: each prompt and platform's sums over the table's window. */
export const readPromptPlatformFigures = (
  ...args: Parameters<typeof prompt.getPromptPlatformFigures>
): ReturnType<typeof prompt.getPromptPlatformFigures> => read('platformFigures', args);

/** The Citation position column (#3646): each prompt's figure over the table's window. */
export const readPromptCitationPositions = (
  ...args: Parameters<typeof prompt.getPromptCitationPositions>
): ReturnType<typeof prompt.getPromptCitationPositions> => read('citationPositions', args);

/** The Source column and its filter: where each prompt was added from; null when it isn't kept yet. */
export const readPromptOrigins = (brandId: string): Promise<PromptOrigins | null> =>
  read('origins', [brandId]);

/** The Fan-outs tab: the range's observed searches. `fresh` after one is tracked. */
export const readQueryFanout = (
  brandId: string,
  options: { days?: number; from?: string; to?: string; fresh?: boolean },
): Promise<fanout.QueryFanoutData> =>
  read<PackedFanout>('fanout', [brandId, options]).then(unpackFanout);

/**
 * How many times a failed volumes read is tried again, at once, before the
 * page says the volumes are unavailable: a first read that hits a blip
 * otherwise left every Demand cell empty until the range was changed.
 * Tracked Prompts.
 */
export const VOLUME_READ_RETRIES = 1;
