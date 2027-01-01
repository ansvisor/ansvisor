import { BROWSER_API_BASE_URL } from '@/config/api';
import type { AiUsage } from '@/lib/billing/ai-usage';
import type { PlanRow } from '@/lib/content/plan';
import { createClient } from '@/lib/supabase/client';

/**
 * Content › Plan's bulk Create, from the browser through the API
 * (server/src/routes/content-draft-queue.js, 00763): where each row's draft
 * stands, and cancelling those not started. Asking for them is a server
 * action (queuePlanDrafts), which makes the drafts too.
 */

/** Drafts one ask takes: a full Plan list (the API's MAX_QUEUED). */
export const MAX_QUEUED_DRAFTS = 50;

export type QueueStatus = 'waiting' | 'writing' | 'done' | 'failed' | 'stopped';

export interface QueuedDraft {
  id: string;
  opportunityId: string;
  draftId: string | null;
  status: QueueStatus;
  /** Why it failed or stopped, as a code. */
  error: string | null;
}

/** Why the rest stopped, in the words of contentEditor.plan.queue.reasons. */
export const STOP_REASONS = [
  'ai_budget',
  'team_ai_share',
  'trial_right',
  'no_subscription',
  'no_access',
] as const;
export type StopReason = (typeof STOP_REASONS)[number];

export const stopReason = (item: QueuedDraft): StopReason | null =>
  item.status === 'stopped' ? (STOP_REASONS.find((r) => r === item.error) ?? null) : null;

export const isLive = (item: QueuedDraft | undefined): boolean =>
  item?.status === 'waiting' || item?.status === 'writing';

/**
 * Whether a row's draft can be made in the queue: a new page's, from its
 * opportunity, with no draft yet. An existing page is read live first and
 * ends in suggestions, one at a time from its own button.
 */
export function canQueue(row: PlanRow, item?: QueuedDraft): boolean {
  return row.action === 'create' && !!row.opportunityId && !row.draft && !isLive(item);
}

/**
 * How many drafts the AI usage left still pays for, by what Write this
 * usually takes; null when it isn't metered or can't be told.
 */
export function draftsThatFit(usage: AiUsage | null | undefined): number | null {
  // Purchased credits go on past the allowance.
  if (!usage || usage.unlimited || usage.percentUsed === null || usage.creditsLeft) return null;
  const each = usage.estimates?.writeThis;
  if (!each || each <= 0) return null;
  return Math.max(0, Math.floor((100 - usage.percentUsed) / each));
}

/**
 * What a row still says of its place in the queue: a draft taken further
 * since (written on by hand, approved, started again) speaks for itself.
 */
export function shownItem(row: PlanRow, item?: QueuedDraft): QueuedDraft | null {
  if (!item) return null;
  if (item.status === 'done') return row.draft?.status === 'in_review' ? item : null;
  if (item.status === 'stopped') return row.draft ? null : item;
  if (item.status === 'failed') {
    return row.draft && (row.draft.writing || row.draft.status !== 'draft') ? null : item;
  }
  return item;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const {
    data: { session },
  } = await createClient().auth.getSession();
  if (!session) throw new Error('session');
  const res = await fetch(`${BROWSER_API_BASE_URL}/api/content-drafts/queue${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
  });
  if (!res.ok) throw new Error(`The draft queue answered ${res.status}`);
  return (await res.json()) as T;
}

export const readDraftQueue = (brandId: string) =>
  call<{ items: QueuedDraft[] }>(`?${new URLSearchParams({ brandId })}`).then((r) => r.items);

/** Cancels what hasn't started: the ids given, or all of the brand's. Answers how many. */
export const cancelQueuedDrafts = (brandId: string, ids?: string[]) =>
  call<{ cancelled: number }>('/cancel', {
    method: 'POST',
    body: JSON.stringify({ brandId, ids }),
  }).then((r) => r.cancelled);
