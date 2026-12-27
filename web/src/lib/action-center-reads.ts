import type * as actionCenter from '@/lib/actions/action-center';
import type * as actionCenterCounts from '@/lib/actions/action-center-counts';
import type * as kpis from '@/lib/actions/kpis';
import type * as suggestedAreas from '@/lib/actions/suggested-areas';
import type * as team from '@/lib/actions/team';
import type * as playbooks from '@/lib/actions/playbooks';
import type * as today from '@/lib/actions/today';
import type * as todayDataStatus from '@/lib/actions/today-data-status';
import type * as todayFocus from '@/lib/actions/today-focus';
import type * as todayNewAreas from '@/lib/actions/today-new-areas';
import type * as todayTopic from '@/lib/actions/today-topic';

/**
 * The Action Center's reads (Today, Actions, KPIs), from the browser, through
 * one route (/api/action-center/read) rather than as server actions.
 *
 * Next runs a page's server actions one at a time, and Today's own call
 * (getTodayStart) stays open until the slowest of its parts is in: the Actions
 * list, the queue under the focus and the week's counts all waited behind it,
 * 9 to 10 s until the page was filled on a big brand (2026-12-26). Fetches to a
 * route run side by side. Each function keeps its server action's name and
 * arguments; the route calls that action with the member's session. The same
 * pattern as Visibility's (visibility-reads.ts) and Content's (content-reads.ts).
 */

export const ACTION_CENTER_READS = [
  // Actions: the list, its assignees, the proof tags and the week’s counts.
  'actions',
  'actionProofTags',
  'brandMembers',
  'closedThisWeek',
  'refreshedThisWeek',
  // The Board’s live area cards.
  'auditInboxPages',
  'contentAreaCard',
  'promptsAreaCard',
  // KPIs.
  'kpiSnapshots',
  // Today: what it reads beside getTodayStart.
  'todayFocus',
  'todayNewAreas',
  'todayTopic',
  // The facts row over Playbook and All, when Today hasn't read them this visit.
  'todayOverview',
  'todayStanding',
  'playbook',
  // Signals: the findings being watched.
  'todayDataStatus',
] as const;
export type ActionCenterRead = (typeof ACTION_CENTER_READS)[number];

async function read<T>(name: ActionCenterRead, args: unknown[]): Promise<T> {
  const res = await fetch('/api/action-center/read', {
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
  <F extends Read>(name: ActionCenterRead) =>
  (...args: Parameters<F>) =>
    read<Awaited<ReturnType<F>>>(name, args);

export const getActions = via<typeof actionCenter.getActions>('actions');
export const getActionProofTags = via<typeof actionCenter.getActionProofTags>('actionProofTags');
export const listBrandMembers = via<typeof team.listBrandMembers>('brandMembers');
export const getClosedThisWeekCount =
  via<typeof actionCenterCounts.getClosedThisWeekCount>('closedThisWeek');
export const getRefreshedThisWeekCount =
  via<typeof actionCenterCounts.getRefreshedThisWeekCount>('refreshedThisWeek');
export const getAuditInboxPages = via<typeof suggestedAreas.getAuditInboxPages>('auditInboxPages');
export const getContentAreaCard = via<typeof suggestedAreas.getContentAreaCard>('contentAreaCard');
export const getPromptsAreaCard = via<typeof suggestedAreas.getPromptsAreaCard>('promptsAreaCard');
export const getKpiSnapshots = via<typeof kpis.getKpiSnapshots>('kpiSnapshots');
export const getTodayFocus = via<typeof todayFocus.getTodayFocus>('todayFocus');
export const getTodayNewAreas = via<typeof todayNewAreas.getTodayNewAreas>('todayNewAreas');
export const getTodayTopic = via<typeof todayTopic.getTodayTopic>('todayTopic');
export const getTodayOverview = via<typeof today.getTodayOverview>('todayOverview');
export const getTodayStanding = via<typeof today.getTodayStanding>('todayStanding');
export const getPlaybook = via<typeof playbooks.getPlaybook>('playbook');
export const getTodayDataStatus = via<typeof todayDataStatus.getTodayDataStatus>('todayDataStatus');
