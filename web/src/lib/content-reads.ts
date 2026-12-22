import type * as content from '@/lib/actions/content';
import type * as contentDrafts from '@/lib/actions/content-drafts';
import type * as contentPlan from '@/lib/actions/content-plan';

/**
 * Content › Opportunities' reads, from the browser, through one route
 * (/api/content/read) rather than as server actions.
 *
 * Next runs a page's server actions one at a time: opening the page sent
 * eight reads (the list, its rows' drafts and Plan marks, the filters'
 * prompts and topics, the usage, what is left to suggest and the workflow),
 * and each waited for the one before it, about 9 s on a big brand (owner,
 * 10 Dec 2026). Fetches to a route run side by side, so the page takes the
 * slowest one. Each function keeps its server action's name and arguments;
 * the route calls that action with the member's session. The same pattern
 * as Visibility's (visibility-reads.ts) and AI Traffic's (traffic-reads.ts).
 */

export const CONTENT_READS = [
  'opportunities',
  // The Board's columns.
  'opportunityColumns',
  'opportunityDrafts',
  'planPriorities',
  'opportunityPrompts',
  'opportunityTopics',
  'opportunityAvailability',
  'contentUsage',
  'workflowDestination',
] as const;
export type ContentRead = (typeof CONTENT_READS)[number];

async function read<T>(name: ContentRead, args: unknown[]): Promise<T> {
  const res = await fetch('/api/content/read', {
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
  <F extends Read>(name: ContentRead) =>
  (...args: Parameters<F>) =>
    read<Awaited<ReturnType<F>>>(name, args);

export const getOpportunities = via<typeof content.getOpportunities>('opportunities');
export const getOpportunityColumns =
  via<typeof content.getOpportunityColumns>('opportunityColumns');
export const getOpportunityDrafts =
  via<typeof contentDrafts.getOpportunityDrafts>('opportunityDrafts');
export const getPlanPriorities = via<typeof contentPlan.getPlanPriorities>('planPriorities');
export const getOpportunityPrompts =
  via<typeof content.getOpportunityPrompts>('opportunityPrompts');
export const getOpportunityTopics = via<typeof content.getOpportunityTopics>('opportunityTopics');
export const getOpportunityAvailability =
  via<typeof content.getOpportunityAvailability>('opportunityAvailability');
export const getWorkflowDestination =
  via<typeof content.getWorkflowDestination>('workflowDestination');

/**
 * The workspace's content quota. It is no brand's, but every read through
 * the route names the brand first, so the page passes the open one.
 */
export const getContentUsage = (brandId: string) =>
  read<Awaited<ReturnType<typeof content.getContentUsage>>>('contentUsage', [brandId]);
