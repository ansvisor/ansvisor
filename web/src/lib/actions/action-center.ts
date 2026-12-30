'use server';

/**
 * Action Center actions — reads and execution writes.
 *
 * Rows are produced nightly by the server's generator (consolidating open
 * signals); this module reads them and carries the user's execution work:
 * status changes, assignment, due dates, task progress. Every mutation logs
 * an action_event, which is what the drawer's History tab shows — the trail
 * is written as it happens, not reconstructed.
 */

import { readGaCurrency } from '@/lib/ga-currency';
import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
import {
  ACTION_DISMISS_REASONS,
  type ActionCategory,
  type ActionDismissReason,
  type ActionImpact,
  type ActionOutcome,
  missingDismissReason,
  taskProgress,
  type ActionStatus,
  type TaskStatus,
} from '@/lib/action-center/registry';
import { SIGNAL_ROW_COLUMNS, mapSignalRows, type Signal, type SignalRow } from '@/lib/signals/map';
import { OPEN_SIGNAL_STATUSES, type SignalStatus } from '@/lib/signals/registry';
import { readPromptPlaces } from '@/lib/signals/prompt-places';
import {
  affectedOf,
  affectedSignals,
  affectedSummary,
  type KeptEntity,
} from '@/lib/action-center/affected';
import { readPromptDemandDetails } from '@/lib/action-center/prompt-demand';
import type { PromptDemandDetail } from '@/lib/prompt-demand-level';
import { readAssignees } from '@/lib/action-center/assignees';
import {
  currentTaskParams,
  readEntityCounts,
  readKeptEntities,
  readKeptEntityLists,
  withEntityCounts,
  withoutTargetIds,
} from '@/lib/action-center/entity-counts';
import {
  ACTION_COLUMNS,
  EVENT_COLUMNS,
  TASK_COLUMNS,
  actionItemFromRow,
  eventFromRow,
  kpiFromRow,
  taskFromRow,
  type ActionRow,
} from '@/lib/action-center/rows';
import type { KpiTimeframe } from '@/lib/kpis/registry';
import { parseImproveOutcome, type ImproveOutcome } from '@/lib/improve-outcome';
import { SHIP_ROW_EMBEDS, measurementOf } from '@/lib/impact/report';
import { proofOf, proofTagOf, type ActionProof, type ProofTag } from '@/lib/impact/proof';
import {
  changeRevenueFor,
  parseChangeRevenue,
  type AiChangeRevenue,
  type ChangeRevenue,
} from '@/lib/ai-ledger-changes';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { hasFeature } from '@/config/plans';
import {
  cleanTaskDetailsEdit,
  isTaskDetailsEdit,
  type ActionTaskDetails,
  type TaskDetailsEdit,
} from '@/lib/action-center/task-details';
import type { PriorityLevel, PriorityReason } from '@/lib/action-center/priority';
import type { CompetitorFindings } from '@/lib/action-center/competitor-findings';
import type { WinningFindings } from '@/lib/action-center/winning-findings';
import { assertWritable } from '@/lib/subscription-guard';
import { canAccessBrand } from '@/lib/brand-access';
import { logEvent, touchAction, writeTaskStatus } from '@/lib/action-center/task-status';
import { readTaskAttachments, type TaskAttachment } from '@/lib/action-center/chat-attachments';
import { startNowWork } from '@/lib/content/action-drafts';
import {
  NO_DOT_SOURCES,
  actionDotFactsOf,
  readActionDotSources,
} from '@/lib/action-center/action-dot-reads';
import type { ActionDotFacts } from '@/lib/page-dots';
import type { DraftMethod } from '@/lib/content/drafts';
import { readActionRuns, type ActionRun } from '@/lib/action-center/action-runs';

export interface ActionAssignee {
  id: string;
  fullName: string | null;
  avatarUrl: string | null;
  /** What names a member with no full name (most have none); see readAssignees. */
  email?: string | null;
}

export interface ActionItem {
  id: string;
  actionNo: number;
  /** Its number in its brand ("AC-03", 00534); null until its brand is numbered (actionCode). */
  brandNo?: number | null;
  category: ActionCategory;
  /**
   * The server definition's id. Not narrowed to the kinds this build has copy
   * for: the definition registry grows on its own release cycle, and an
   * action we cannot name is still an action someone has to do.
   */
  kind: string;
  impact: ActionImpact;
  status: ActionStatus;
  payload: Record<string, unknown>;
  kpiKeys: string[];
  assignee: ActionAssignee | null;
  /**
   * When a person took it on (00644): accepted from Suggested, or sent by
   * them from another page. Null on the nightly pass's actions until then.
   */
  acceptedAt?: string | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Dismissed by the nightly pass and replaced by a new action from fresh
   * data (00563): refreshed, not closed by anyone.
   */
  replaced?: boolean;
  /**
   * Closed by the nightly pass because every signal behind it had resolved
   * and nobody had started (00754): not closed by anyone either.
   */
  signalsResolved?: boolean;
  taskTotal: number;
  taskCompleted: number;
  signalCount: number;
  /**
   * When the nightly pass found it New with no one's event for a month
   * (00432); null when it isn't stale. Shown only while the action is New.
   */
  staleAt?: string | null;
  /** When it was completed (History moved into Actions, PR 6b). */
  completedAt?: string | null;
  /** What was measured once it closed: the List's Result column. */
  outcome?: ActionOutcome | null;
  /** 0–100 (AC-006); null until the server has scored the action. */
  priorityScore: number | null;
  priorityLevel: PriorityLevel | null;
  priorityReason: PriorityReason | null;
  /**
   * The draft its "Start now" writes (AC-ACTION-PLAN spec §10): a new page or
   * an existing page's, from a writing task still to do; null when its work
   * isn't writing. Read with the list only.
   */
  startNow?: DraftMethod | null;
  /** What lights its dot (lib/page-dots.ts); read with the list only. */
  dotFacts?: ActionDotFacts;
  /**
   * An agent works on it: one of its tasks is an agent's (`mode = 'agent'`).
   * Read with the list only; the Actions filter "Worked by" reads it.
   */
  agentWork?: boolean;
}

export async function getActions(brandId: string): Promise<ActionItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('actions')
    .select(`${ACTION_COLUMNS}, tasks_writing_since`)
    .eq('brand_id', brandId)
    // In the list's default order (lib/action-center/sort.ts): past the cap, the
    // list keeps the most recently updated, and the same ones on every read.
    .order('updated_at', { ascending: false })
    .order('action_no', { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as (ActionRow & { tasks_writing_since?: string | null })[];
  if (rows.length === 0) return [];

  const actionIds = rows.map((row) => row.id);
  const assigneeIds = [...new Set(rows.map((row) => row.assignee_id).filter(Boolean))] as string[];

  const [tasksRes, signalsRes, profiles, entityCounts, dotSources] = await Promise.all([
    supabase
      .from('action_tasks')
      .select('id, action_id, status, task_key, mode')
      .in('action_id', actionIds),
    // The signals that support each action now (AC-007): its open ones.
    supabase
      .from('signals')
      .select('action_id')
      .eq('brand_id', brandId)
      .in('status', OPEN_SIGNAL_STATUSES as SignalStatus[])
      .not('action_id', 'is', null),
    // Other members' profiles are hidden from the user (RLS): read as the team list reads them.
    readAssignees(supabase, brandId, assigneeIds),
    // Each action's list (AC-009): its count less what was removed since.
    readEntityCounts(supabase, actionIds),
    // What lights each row's dot (lib/page-dots.ts); a failed read lights nothing.
    readActionDotSources(supabase, brandId).catch((err) => {
      console.error('[actions] could not read the dots:', err);
      return NO_DOT_SOURCES;
    }),
  ]);
  if (tasksRes.error) throw new Error(tasksRes.error.message);
  if (signalsRes.error) throw new Error(signalsRes.error.message);

  const taskStatuses = new Map<string, string[]>();
  const taskRows = new Map<string, { id: string; taskKey: string | null; status: string }[]>();
  const agentWork = new Set<string>();
  for (const task of tasksRes.data ?? []) {
    if (task.mode === 'agent') agentWork.add(task.action_id);
    const statuses = taskStatuses.get(task.action_id) ?? [];
    statuses.push(task.status);
    taskStatuses.set(task.action_id, statuses);
    const rows = taskRows.get(task.action_id) ?? [];
    rows.push({ id: task.id, taskKey: task.task_key, status: task.status });
    taskRows.set(task.action_id, rows);
  }
  const dotFacts = actionDotFactsOf(
    dotSources,
    rows.map((row) => ({
      id: row.id,
      tasksWritingSince: row.tasks_writing_since ?? null,
      taskStatuses: taskStatuses.get(row.id) ?? [],
    })),
  );
  const signalCounts = new Map<string, number>();
  for (const signal of signalsRes.data ?? []) {
    if (!signal.action_id) continue;
    signalCounts.set(signal.action_id, (signalCounts.get(signal.action_id) ?? 0) + 1);
  }
  return rows.map((row) => {
    const progress = taskProgress(taskStatuses.get(row.id) ?? []);
    const item = actionItemFromRow(row, {
      assignee: row.assignee_id ? (profiles.get(row.assignee_id) ?? null) : null,
      taskTotal: progress.total,
      taskCompleted: progress.completed,
      signalCount: signalCounts.get(row.id) ?? 0,
      entityCounts: entityCounts.get(row.id),
    });
    return {
      ...item,
      startNow: startNowWork(taskRows.get(row.id) ?? [], item.payload)?.method ?? null,
      dotFacts: dotFacts.get(row.id),
      agentWork: agentWork.has(row.id),
    };
  });
}

export interface ActionTask {
  id: string;
  position: number;
  /** Template key for a generated task; null once someone renames or adds one. */
  taskKey: string | null;
  /** User-supplied text. Takes precedence over the template when present. */
  title: string | null;
  status: TaskStatus;
  /**
   * Values the task's text names — the platform, the competitor, the count.
   * Parameters rather than resolved text, so a planned task stays
   * translatable; empty when the task names nothing specific.
   */
  titleParams: Record<string, string | number>;
  /** Task keys within the same action that must finish first. */
  dependsOn: string[];
  /** Why the task was skipped; null for every other status. */
  skipReason: string | null;
  /**
   * What the task carries beyond its title: where, why, how, done-when, type
   * and effort (AC-004), and for a task sent from the Improve tab its body,
   * platform and evidence (PROMPT-004). Null when it carries nothing.
   */
  details: ActionTaskDetails | null;
  /** What Analyze competitor content found, once it ran (learning C1). */
  competitorFindings?: CompetitorFindings | null;
  /** What Find what sets your winning pages apart found, once it ran (learning C4). */
  winningFindings?: WinningFindings | null;
  /** Files and drafts Chat attached to it (CHAT-09 items 13, 16): "Attached from Chat". */
  attachments?: TaskAttachment[];
}

export interface ActionEvent {
  id: string;
  event: string;
  data: Record<string, unknown>;
  actorId: string | null;
  createdAt: string;
}

export interface ActionKpiRef {
  kpiKey: string;
  target: number;
  timeframe: KpiTimeframe;
}

export interface ActionDetail {
  tasks: ActionTask[];
  signals: Signal[];
  /** What it kept when it was created and still has (00244): its Affected rows; null unread. */
  entities?: KeptEntity[] | null;
  events: ActionEvent[];
  kpis: ActionKpiRef[];
  /** Improve actions only: positions now next to the baseline (PROMPT-008). */
  positionOutcome: ImproveOutcome | null;
  /** Sent from Chat: its chat, when the reader may open it (their own, or shared); else null. */
  chatHref?: string | null;
  /** Its newest agent and Run with Chat runs (UX-13), newest first. */
  runs?: ActionRun[];
  /** What the impact ledger measured on the change it shipped (Proof Engine PR 3); null for none. */
  proof?: ActionProof | null;
  /**
   * What AI visits to that change's page brought in the 30 days before it and
   * after it (00620), for the Proof card's line; null without a record there.
   */
  proofRevenue?: { via: AiChangeRevenue['via']; change: ChangeRevenue } | null;
}

/**
 * Every signal the action has taken as evidence (AC-007), kept after a signal
 * moves on to a later cycle: a closed action still shows its own. With where
 * each prompt is tracked and its topic, as the Signals page reads them: the
 * Affected tab's platforms and topics (AC-003).
 */
async function readActionSignals(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  actionId: string,
): Promise<Signal[]> {
  const [signalsRes, places] = await Promise.all([
    supabase
      .from('signals')
      .select(`${SIGNAL_ROW_COLUMNS}, action_signals!inner(action_id)`)
      .eq('brand_id', brandId)
      .eq('action_signals.action_id', actionId)
      .order('detected_at', { ascending: false }),
    readPromptPlaces(supabase, brandId),
  ]);
  if (signalsRes.error) throw new Error(signalsRes.error.message);
  // Without a big group's thousand target ids (AC-009): the drawer names 50.
  return mapSignalRows(
    ((signalsRes.data ?? []) as SignalRow[]).map((row) => withoutTargetIds(row)),
    places,
  );
}

/**
 * An action's evidence alone, for a drawer that already has the rest: the
 * History drawer's goal and what happened (AC-003).
 */
export async function getActionSignals(brandId: string, actionId: string): Promise<Signal[]> {
  const supabase = await createClient();
  return readActionSignals(supabase, brandId, actionId);
}

/**
 * The change an action shipped and what the impact ledger measured on it
 * (ship_events, impact_measurements, 00421), read as the person (brand
 * access, 00424): the action's first ship event, the one the ledger keeps
 * (impact-ledger/manual.js). Null for none, or when it can't be read: the
 * drawer opens without its Proof card.
 */
async function readActionProof(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  actionId: string,
): Promise<ActionProof | null> {
  try {
    return await readFirstShip(supabase, brandId, actionId);
  } catch (error) {
    console.error(
      '[action-center] could not read the action’s proof:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

async function readFirstShip(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  actionId: string,
): Promise<ActionProof | null> {
  const { data, error } = await supabase
    .from('ship_events')
    .select(
      `id, title, kind, source, shipped_at, shipped_by, execution_mode, url, ${SHIP_ROW_EMBEDS}`,
    )
    .eq('brand_id', brandId)
    .eq('action_id', actionId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  const row = (data ?? [])[0] as unknown as
    | {
        id: string;
        title: string;
        kind: string;
        source: string;
        shipped_at: string;
        shipped_by: string | null;
        execution_mode: string;
        url: string | null;
        actions: { action_no: number | null; brand_no: number | null } | null;
        impact_measurements: Record<string, unknown> | Record<string, unknown>[] | null;
      }
    | undefined;
  if (!row) return null;
  return proofOf({
    key: row.id,
    title: row.title,
    kind: row.kind,
    source: row.source,
    shipped_at: row.shipped_at,
    shipped_by: row.shipped_by,
    execution_mode: row.execution_mode,
    url: row.url,
    actionNo: row.actions?.action_no ?? null,
    brandNo: row.actions?.brand_no ?? null,
    measurement: measurementOf(row.impact_measurements),
  });
}

/**
 * The AI orders, forms and deals on the action's changed page in the 30 days
 * before the change and after it (ai_revenue_by_change, 00620), read as the
 * person (can_access_brand), HubSpot's deals with the plan's
 * crm_integrations as the ledger reads them. Null when it can't be read:
 * the Proof card stays as it is.
 */
async function readActionRevenue(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  actionId: string,
): Promise<AiChangeRevenue | null> {
  try {
    const { data: brand, error: brandError } = await supabase
      .from('brands')
      .select('organization_id')
      .eq('id', brandId)
      .maybeSingle();
    if (brandError) throw new Error(brandError.message);
    if (!brand?.organization_id) return null;
    const deals = hasFeature(
      await getOrgPlan(brand.organization_id as string, supabase),
      'crm_integrations',
    );
    const { data, error } = await supabase.rpc('ai_revenue_by_change', {
      p_brand_id: brandId,
      p_action_id: actionId,
      p_deals: deals,
      p_limit: 5,
    });
    if (error) throw new Error(error.message);
    return parseChangeRevenue(data, await readGaCurrency(supabase, brandId));
  } catch (error) {
    console.error(
      '[action-center] could not read the revenue on the action’s page:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/** Most actions one read of the list's proof tags asks for: a page of the list. */
const PROOF_TAGS_MAX = 200;

/**
 * The Actions list's proof tags (Proof Engine PR 3) for the actions in view:
 * Proven with its effect, for a verdict that counts, or Measuring. Read as
 * the person (brand access, 00424); an action with no such tag is left out.
 * Empty when it can't be read: the list shows as it is.
 */
export async function getActionProofTags(
  brandId: string,
  actionIds: string[],
): Promise<Record<string, ProofTag>> {
  const ids = [...new Set(actionIds)].slice(0, PROOF_TAGS_MAX);
  if (ids.length === 0) return {};
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('ship_events')
      .select(
        'action_id, created_at, impact_measurements!impact_measurements_ship_event_id_fkey(outcome, confidence, metrics)',
      )
      .eq('brand_id', brandId)
      .in('action_id', ids)
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    const tags: Record<string, ProofTag> = {};
    const seen = new Set<string>();
    for (const row of (data ?? []) as {
      action_id: string | null;
      impact_measurements: Record<string, unknown> | Record<string, unknown>[] | null;
    }[]) {
      // An action's first ship event is the one the ledger keeps.
      if (!row.action_id || seen.has(row.action_id)) continue;
      seen.add(row.action_id);
      const tag = proofTagOf(measurementOf(row.impact_measurements));
      if (tag) tags[row.action_id] = tag;
    }
    return tags;
  } catch (error) {
    console.error(
      '[action-center] could not read the proof tags:',
      error instanceof Error ? error.message : error,
    );
    return {};
  }
}

/** Everything the drawer's tabs need beyond the list row, in one round trip
 *  per source. `kpis` are the brand's configured definitions among the
 *  action's kpi_keys — evidence of which goals this work serves. */
export async function getActionDetail(brandId: string, actionId: string): Promise<ActionDetail> {
  const supabase = await createClient();
  const [
    tasksRes,
    signals,
    eventsRes,
    kpisRes,
    outcomeRes,
    entityCounts,
    entities,
    proof,
    revenue,
  ] = await Promise.all([
    supabase.from('action_tasks').select(TASK_COLUMNS).eq('action_id', actionId).order('position'),
    readActionSignals(supabase, brandId, actionId),
    supabase
      .from('action_events')
      .select(EVENT_COLUMNS)
      .eq('action_id', actionId)
      .order('created_at'),
    supabase
      .from('kpi_definitions')
      .select('kpi_key, target, timeframe')
      .eq('brand_id', brandId)
      .eq('is_active', true),
    supabase
      .from('actions')
      .select('position_outcome, payload')
      .eq('brand_id', brandId)
      .eq('id', actionId)
      .maybeSingle(),
    readEntityCounts(supabase, [actionId]),
    readKeptEntities(supabase, actionId),
    readActionProof(supabase, brandId, actionId),
    readActionRevenue(supabase, brandId, actionId),
  ]);
  if (tasksRes.error) throw new Error(tasksRes.error.message);
  if (eventsRes.error) throw new Error(eventsRes.error.message);
  if (kpisRes.error) throw new Error(kpisRes.error.message);

  // A planned task that named the action's count names the count left (AC-009).
  const payload = withEntityCounts(
    (outcomeRes.data?.payload ?? {}) as Record<string, unknown>,
    entityCounts.get(actionId),
  );
  const tasks = (tasksRes.data ?? []).map(taskFromRow);
  const [attachments, chatHref, runs] = await Promise.all([
    readTaskAttachments(
      supabase,
      brandId,
      tasks.map((task) => task.id),
    ),
    readableChat(supabase, payload),
    readActionRuns(supabase, brandId, actionId),
  ]);
  return {
    tasks: tasks.map((task) => ({
      ...task,
      titleParams: currentTaskParams(task.titleParams, payload) ?? task.titleParams,
      attachments: attachments.get(task.id) ?? [],
    })),
    signals,
    entities,
    events: (eventsRes.data ?? []).map(eventFromRow),
    kpis: (kpisRes.data ?? []).map(kpiFromRow),
    positionOutcome: parseImproveOutcome(outcomeRes.data?.position_outcome ?? null),
    chatHref,
    runs,
    proof,
    proofRevenue: proofRevenueOf(proof, revenue),
  };
}

/** The Proof card's change, with its page's windows when the page had a record. */
function proofRevenueOf(
  proof: ActionProof | null,
  revenue: AiChangeRevenue | null,
): ActionDetail['proofRevenue'] {
  if (!proof || !revenue) return null;
  const change = changeRevenueFor(revenue, proof.row.key);
  return change ? { via: revenue.via, change } : null;
}

/**
 * The chat a finding was sent from, read as the member (its author, or the
 * team when it is shared): a chat they can't read gets no link. Null for an
 * action not sent from Chat, or when it can't be read.
 */
async function readableChat(
  supabase: Awaited<ReturnType<typeof createClient>>,
  payload: Record<string, unknown>,
): Promise<string | null> {
  const id = payload.source === 'chat' ? payload.conversationId : null;
  if (typeof id !== 'string' || !id) return null;
  const { data, error } = await supabase
    .from('chat_conversations')
    .select('id')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return null;
  return `/dashboard/chat/${data.id as string}`;
}

/**
 * Sets an action's status. A dismissal keeps why, when the person said
 * (learning A5); any other status clears it, as a dismissal it no longer is
 * (00366). A database without dismiss_reason still changes the status.
 */
export async function updateActionStatus(
  brandId: string,
  actionId: string,
  status: ActionStatus,
  reason: ActionDismissReason | null = null,
): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const dismissReason =
    status === 'dismissed' && reason && ACTION_DISMISS_REASONS.includes(reason) ? reason : null;
  const change = {
    status,
    completed_at: status === 'completed' ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  };
  const write = (values: typeof change & { dismiss_reason?: string | null }) =>
    supabase.from('actions').update(values).eq('brand_id', brandId).eq('id', actionId);
  let { error } = await write({ ...change, dismiss_reason: dismissReason });
  // A database without 00366 has no dismiss_reason (PGRST204 from PostgREST's
  // schema cache, 42703 from Postgres): the status changes anyway, a
  // dismissal's reason kept in the event below only. Any other error stands.
  if (missingDismissReason(error)) ({ error } = await write(change));
  if (error) throw new Error(error.message);
  await logEvent(supabase, actionId, 'status_changed', {
    to: status,
    ...(dismissReason ? { reason: dismissReason } : {}),
  });
}

/**
 * Still relevant on a stale action (00432): no longer stale, and its month
 * starts again from this History line, as from anyone's change.
 */
export async function keepActionRelevant(brandId: string, actionId: string): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const { error } = await supabase
    .from('actions')
    .update({ stale_at: null, updated_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .eq('id', actionId);
  if (error) throw new Error(error.message);
  await logEvent(supabase, actionId, 'still_relevant', {});
}

/**
 * Delete an action from its row menu (admins and managers). The server hides
 * it rather than removing it: dismissed, with deleted_at (00168), so it
 * leaves every list while the nightly generator keeps its rest window.
 */
export async function deleteAction(actionId: string): Promise<void> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const res = await fetch(`${API_BASE_URL}/api/action-center/actions/${actionId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${session.access_token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Server error: ${res.status}`);
  }
}

/** The kinds of change the impact ledger names (ship_events.change_type, 00421). */
export type LiveChangeType = 'content' | 'technical' | 'outreach';

/** Why marking a change live didn't go through: the server's code, or ours. */
export type MarkLiveFailure =
  | 'invalid_day'
  | 'invalid_url'
  | 'invalid_change_type'
  | 'not_found'
  | 'demo'
  | 'session'
  | 'failed';

export type MarkLiveResult =
  | {
      ok: true;
      /** False when the action had a shipped change already: that one is measured. */
      created: boolean;
      shippedAt: string;
      /** The prompts its measurement compares: fewer than 3 can't give a verdict. */
      targetPrompts: number;
    }
  | { ok: false; failure: MarkLiveFailure };

const MARK_LIVE_FAILURES: readonly MarkLiveFailure[] = [
  'invalid_day',
  'invalid_url',
  'invalid_change_type',
  'not_found',
  'demo',
];

/**
 * The action's change went live on the brand's own site (Proof Engine PR 2):
 * the server writes a shipped change and its measurement, compared at day 7,
 * 14, 30 and 90 with prompts nothing touched (server
 * lib/impact-ledger/manual.js). `day` is the person's "YYYY-MM-DD", today or
 * up to 30 days back. An action measured already answers with that change
 * (created: false). Tracking data only: no engine query, no AI cost.
 */
export async function markActionLive(
  brandId: string,
  actionId: string,
  input: { day: string; changeType: LiveChangeType; url: string | null },
): Promise<MarkLiveResult> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session' };
  try {
    const res = await fetch(`${API_BASE_URL}/api/action-center/actions/${actionId}/went-live`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ day: input.day, changeType: input.changeType, url: input.url }),
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => ({}))) as {
      created?: boolean;
      shippedAt?: string;
      targetPrompts?: number;
      code?: string | null;
    };
    if (!res.ok) {
      const code = MARK_LIVE_FAILURES.find((failure) => failure === body.code);
      return { ok: false, failure: code ?? (res.status === 404 ? 'not_found' : 'failed') };
    }
    return {
      ok: true,
      created: body.created === true,
      shippedAt: typeof body.shippedAt === 'string' ? body.shippedAt : new Date().toISOString(),
      targetPrompts: typeof body.targetPrompts === 'number' ? body.targetPrompts : 0,
    };
  } catch (error) {
    console.error('[action-center] could not mark the change live:', error);
    return { ok: false, failure: 'failed' };
  }
}

/** What the New action form sends (server from-manual.js). */
export type NewActionInput = {
  brandId: string;
  title: string;
  why?: string;
  category: ActionCategory;
  priority: 'low' | 'medium' | 'high' | 'critical';
  tasks: string[];
  promptIds: string[];
  pages: string[];
  assigneeId: string | null;
  dueDate: string | null;
  /** One per form opening: a retried send finds the action it made. */
  idempotencyKey: string;
};

/**
 * New action from the Actions list (owner's mockup, 7 Dec 2026): admins and
 * managers add work of their own, shaped as Chat's findings with source
 * `manual`, at the level they picked. Returns its number.
 */
export async function createAction(
  input: NewActionInput,
): Promise<{ actionId: string; actionNo: number }> {
  await assertWritable({ brandId: input.brandId });
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const res = await fetch(`${API_BASE_URL}/api/action-center/actions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Server error: ${res.status}`);
  return { actionId: body.actionId, actionNo: body.actionNo };
}

/**
 * Assign an action, or clear its assignee. The assignee must be someone who
 * can see the brand (BRAND-ACCESS §3.1): a teammate it wasn't shared with,
 * or anyone outside the workspace, is refused before anything is written.
 */
export async function assignAction(
  brandId: string,
  actionId: string,
  assigneeId: string | null,
): Promise<void> {
  await assertWritable({ brandId });
  if (assigneeId && !(await canAccessBrand(assigneeId, brandId))) {
    throw new Error("The assignee can't see this brand");
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from('actions')
    .update({ assignee_id: assigneeId, updated_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .eq('id', actionId);
  if (error) throw new Error(error.message);
  await logEvent(supabase, actionId, 'assigned', { assigneeId });
}

/**
 * Take a suggested action on (unified work, PR 3): it moves from Suggested to
 * To do on the Board. The person who accepts it becomes its assignee when it
 * has none. Only a New action can be accepted; the write is scoped to the
 * brand and goes through the user's own client, so RLS keeps it to their
 * workspace.
 */
export async function acceptAction(brandId: string, actionId: string): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) throw new Error('Not signed in');
  const { data: action, error: readError } = await supabase
    .from('actions')
    .select('assignee_id, status')
    .eq('brand_id', brandId)
    .eq('id', actionId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!action || action.status !== 'new') throw new Error('Only a new action can be accepted');
  const now = new Date().toISOString();
  const { error } = await supabase
    .from('actions')
    .update({
      accepted_at: now,
      accepted_by: userId,
      ...(action.assignee_id ? {} : { assignee_id: userId }),
      updated_at: now,
    })
    .eq('brand_id', brandId)
    .eq('id', actionId)
    .eq('status', 'new');
  if (error) throw new Error(error.message);
  await logEvent(supabase, actionId, 'accepted', { assigneeId: action.assignee_id ?? userId });
}

export async function setActionDueDate(
  brandId: string,
  actionId: string,
  dueDate: string | null,
): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const { error } = await supabase
    .from('actions')
    .update({ due_date: dueDate, updated_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .eq('id', actionId);
  if (error) throw new Error(error.message);
  await logEvent(supabase, actionId, 'due_date_set', { dueDate });
}

/**
 * The group a product pages action works on (G21, AC plan P-6): the first
 * 3, 5 or 10 of its products, its pages and count read again
 * (set_product_group_size, 00493). Throws when it can't be changed: a
 * closed or deleted action, or another kind.
 */
export async function setProductGroupSize(
  brandId: string,
  actionId: string,
  size: number,
): Promise<void> {
  await assertWritable({ brandId });
  if (![3, 5, 10].includes(size)) throw new Error('A group is 3, 5 or 10 products');
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('set_product_group_size', {
    p_action_id: actionId,
    p_size: size,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('The group can’t be changed');
}

export async function updateTaskStatus(
  brandId: string,
  actionId: string,
  taskId: string,
  status: TaskStatus,
  skipReason?: string,
): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();

  // A skip records why. "We decided not to" is only useful to the next reader
  // if it says what the decision was; without it a skipped task is
  // indistinguishable from an abandoned one.
  const reason = status === 'skipped' ? (skipReason ?? '').trim().slice(0, 200) : null;
  if (status === 'skipped' && !reason) throw new Error('A skipped task needs a reason');

  await writeTaskStatus(supabase, { brandId, actionId, taskId }, status, { skipReason: reason });
}

/** Longest a task's text may be. Long enough for a real instruction, short
 *  enough to stay one line in the drawer. */
const TASK_TITLE_MAX = 200;

function cleanTaskTitle(raw: string): string {
  const title = raw.trim().slice(0, TASK_TITLE_MAX);
  if (!title) throw new Error('Task text is required');
  return title;
}

/**
 * Append a task of the user's own wording.
 *
 * `task_key` stays null — these have no template — so the renderable check
 * carries the title, and `unique (action_id, task_key)` does not apply to
 * them (Postgres treats nulls as distinct), which is what lets an action hold
 * as many as someone types.
 */
export async function addTask(brandId: string, actionId: string, title: string): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const text = cleanTaskTitle(title);

  // Append after the current last, reading through the caller's own RLS so a
  // position can only ever be computed from tasks they can see.
  const { data: last, error: lastErr } = await supabase
    .from('action_tasks')
    .select('position')
    .eq('action_id', actionId)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastErr) throw new Error(lastErr.message);

  const { error } = await supabase.from('action_tasks').insert({
    action_id: actionId,
    position: (last?.position ?? 0) + 1,
    title: text,
    status: 'todo',
  });
  if (error) throw new Error(error.message);

  await logEvent(supabase, actionId, 'task_added', { title: text });
  await touchAction(supabase, brandId, actionId);
}

/**
 * Edit a task's text and its details (AC-004): where, why, how, done-when,
 * type, effort and role. `title` is null to leave the text as it is, so a
 * library task keeps rendering from its template in the reader's language.
 *
 * The fields are merged into what the task already carries, so a task sent
 * from the Improve tab keeps its body, platform and evidence.
 */
export async function updateTaskDetails(
  brandId: string,
  actionId: string,
  taskId: string,
  edit: TaskDetailsEdit & { title: string | null },
): Promise<void> {
  await assertWritable({ brandId });
  if (!isTaskDetailsEdit(edit) || (edit.title !== null && typeof edit.title !== 'string')) {
    throw new Error('Invalid task details');
  }
  const supabase = await createClient();
  const { data: row, error: readError } = await supabase
    .from('action_tasks')
    .select('details')
    .eq('action_id', actionId)
    .eq('id', taskId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!row) throw new Error('Task not found');

  const stored =
    row.details && typeof row.details === 'object' && !Array.isArray(row.details)
      ? (row.details as Record<string, unknown>)
      : {};
  const merged = { ...stored, ...cleanTaskDetailsEdit(edit) };
  // A template's details, edited, are the person's (AC-010): the task writer
  // reads the task as worked on (task-writer isTouched). An undefined key
  // isn't written.
  const fromTemplate = (stored as { source?: unknown }).source === 'template';
  const details = fromTemplate ? { ...merged, source: undefined } : merged;
  const title = edit.title === null ? null : cleanTaskTitle(edit.title);

  const { error } = await supabase
    .from('action_tasks')
    .update({
      details,
      ...(title === null ? {} : { title }),
      updated_at: new Date().toISOString(),
    })
    .eq('action_id', actionId)
    .eq('id', taskId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, actionId, 'task_edited', { taskId, title });
  await touchAction(supabase, brandId, actionId);
}

/**
 * Remove a task and close the gap in the numbering.
 *
 * The drawer shows `position` to the reader ("1. 2. 3."), so leaving a hole
 * would show one. Renumbering runs row by row rather than in one statement
 * because PostgREST has no bulk conditional update; a handful of tasks per
 * action makes that a non-issue.
 */
export async function deleteTask(brandId: string, actionId: string, taskId: string): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();

  const { error } = await supabase
    .from('action_tasks')
    .delete()
    .eq('action_id', actionId)
    .eq('id', taskId);
  if (error) throw new Error(error.message);

  const { data: remaining, error: readErr } = await supabase
    .from('action_tasks')
    .select('id, position')
    .eq('action_id', actionId)
    .order('position');
  if (readErr) throw new Error(readErr.message);

  await Promise.all(
    (remaining ?? [])
      .map((task, index) => ({ task, wanted: index + 1 }))
      .filter(({ task, wanted }) => task.position !== wanted)
      .map(({ task, wanted }) =>
        supabase.from('action_tasks').update({ position: wanted }).eq('id', task.id),
      ),
  );

  await logEvent(supabase, actionId, 'task_deleted', { taskId });
  await touchAction(supabase, brandId, actionId);
}

/**
 * These prompts' Demand: the bars, the level, and the keywords with their
 * monthly Google searches, for the Affected tab's Demand column (AC-003), the
 * prompt page and the action's exports; see readPromptDemandDetails.
 */
export async function getPromptDemand(
  brandId: string,
  promptIds: string[],
): Promise<Record<string, PromptDemandDetail>> {
  if (promptIds.length === 0) return {};
  const supabase = await createClient();
  return Object.fromEntries(await readPromptDemandDetails(supabase, brandId, promptIds));
}

/** Action ids per request, and signal rows per page, for the list's export. */
const AFFECTED_ID_CHUNK = 100;
const AFFECTED_PAGE_SIZE = 1000;

/**
 * Each action's affected items, for the actions list's Export CSV (AC-005):
 * the count and names the drawer's Affected tab shows, from what the action
 * kept (00244) and the signals it rests on — or, for one a person sent, from
 * what it was sent about. Read page by page, so a brand with many signals is
 * read whole.
 */
export async function getActionsAffected(
  brandId: string,
  actionIds: string[],
): Promise<Record<string, { count: number; items: string[] }>> {
  const ids = [...new Set(actionIds)];
  if (ids.length === 0) return {};
  const supabase = await createClient();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += AFFECTED_ID_CHUNK) {
    chunks.push(ids.slice(i, i + AFFECTED_ID_CHUNK));
  }

  const readSignals = async (chunk: string[]) => {
    const rows: (SignalRow & { action_signals: { action_id: string }[] })[] = [];
    for (let from = 0; ; from += AFFECTED_PAGE_SIZE) {
      const { data, error } = await supabase
        .from('signals')
        .select(`${SIGNAL_ROW_COLUMNS}, action_signals!inner(action_id)`)
        .eq('brand_id', brandId)
        .in('action_signals.action_id', chunk)
        // The drawer's order, made stable so pages don't shuffle.
        .order('detected_at', { ascending: false })
        .order('id')
        .range(from, from + AFFECTED_PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const batch = (data ?? []) as unknown as typeof rows;
      rows.push(...batch);
      if (batch.length < AFFECTED_PAGE_SIZE) return rows;
    }
  };
  const readPayloads = async (chunk: string[]) => {
    const { data, error } = await supabase
      .from('actions')
      .select('id, payload')
      .eq('brand_id', brandId)
      .in('id', chunk);
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; payload: Record<string, unknown> | null }[];
  };

  const [signalChunks, payloadChunks, keptChunks, places, entityCounts] = await Promise.all([
    Promise.all(chunks.map(readSignals)),
    Promise.all(chunks.map(readPayloads)),
    // What each kept (00244): its rows, as in the drawer. Without them (a
    // database before 00244), the signals'.
    Promise.all(chunks.map((chunk) => readKeptEntityLists(supabase, chunk))),
    readPromptPlaces(supabase, brandId),
    // The count each action shows (AC-009), so the CSV's agrees with its title.
    readEntityCounts(supabase, ids),
  ]);

  const rowsByAction = new Map<string, SignalRow[]>();
  for (const row of signalChunks.flat()) {
    for (const link of row.action_signals ?? []) {
      const list = rowsByAction.get(link.action_id) ?? [];
      list.push(row);
      rowsByAction.set(link.action_id, list);
    }
  }
  const keptByAction = new Map<string, KeptEntity[]>();
  for (const lists of keptChunks) {
    for (const [actionId, kept] of lists ?? []) keptByAction.set(actionId, kept);
  }
  const summaries: Record<string, { count: number; items: string[] }> = {};
  for (const action of payloadChunks.flat()) {
    const signals = mapSignalRows(rowsByAction.get(action.id) ?? [], places);
    summaries[action.id] = affectedSummary(
      affectedOf(
        affectedSignals(signals, action.id),
        withEntityCounts(action.payload ?? {}, entityCounts.get(action.id)),
        keptByAction.get(action.id) ?? null,
      ),
    );
  }
  return summaries;
}
