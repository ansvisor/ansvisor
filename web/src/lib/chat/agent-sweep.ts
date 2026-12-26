import { logAgentRun } from '@/lib/activity-log/usage';
import { isAiProvider } from '@/lib/agent/providers';
import { getAiUsageFor } from '@/lib/mcp/account';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  FAILURES_TO_PAUSE,
  endUnansweredPlan,
  settleAgentRun,
  startNextAgentRuns,
} from './agent-driver';
import type { AgentRunDriver } from './agent-runs';
import { readAgentShares } from './agent-shares';
import { isTriggered, readArmedOrgs } from './agent-triggers';
import { pauseAgentForSystem } from './agents';
import { endHeldRun, sweepChatRuns } from './engine';
import {
  chatAgenticEnabled,
  chatAgenticOrgScope,
  chatOperatorEnabled,
  chatOperatorOrgScope,
} from './flag';
import { chatRunsOnOwnKey } from './key';
import { ownKeyFailure, resumeOwnKeyAgents } from './key-health';
import { notifyOwnKeyFailure } from './key-notice';
import { dispatchedPlans, proposedPlansThrough, type PlanView } from './operator/plan-store';
import {
  SUMMARY_STALE_MS,
  ageOf,
  partialPlanSummary,
  readPlanSummary,
  sendPlanSummary,
  summaryDue,
  type ReadSummary,
} from './operator/summary';
import { readOwnKeyCap } from './own-key-cap';
import { dayIn } from '@/lib/time-zone';

/**
 * The agents' sweep (CHAT-21 §G, §H, §M; W2-16), on the server's minute
 * cron after the triggers: what no request picks up again.
 *   - Chat's own sweep first (sweepChatRuns): a card left 7 days stops its
 *     run, "No answer in 7 days"; a run with no sign of life for 10 minutes
 *     (its driver was lost) times out.
 *   - An AEO Operator's plan unanswered at the end of its local day
 *     expires: the Chat run waiting on its card stops as expired, its
 *     agent run stops (no_answer), so the next morning's run isn't held
 *     back by it (AEO Operator plan §4.2 step 8).
 *   - An AEO Operator's plan whose agents are done (each ended, or waits
 *     for its person) gets its summary, once: in the Operator's chat, the
 *     Inbox, and by e-mail or Slack; 8 hours after they started, whoever
 *     is still working (§4.2 step 7, operator/summary.ts). After the
 *     settle pass, so it reads their runs as they are now.
 *   - Every agent run still running, waiting on a person or at its limit
 *     follows its Chat run (settleAgentRun): an approval made in a chat
 *     carries the agent run on, a lost one fails, one started 5 minutes ago
 *     with no chat fails.
 *   - Runs queued longer than STALE_QUEUE_MS stop: nothing catches up later.
 *   - An active agent with 3 failed runs in a row pauses (failures).
 *   - An agent paused for the AI limit (cap) resumes by itself once the
 *     month's limit, and its own monthly cap, have room again (§G item 35);
 *     its triggered runs held at the limit stop then: the next trigger runs,
 *     not the stopped run (edge case 10).
 *   - Each workspace with runs waiting starts what it has room for: the
 *     only place a run starts after another ends, in this request.
 * Each part runs on its own: one that fails doesn't stop the others. Only
 * in workspaces where Chat is on. Safe to run at any time, and twice.
 * Server only.
 */

/** A queued run older than this never starts: it stops (no catch-up, §G item 33). */
export const STALE_QUEUE_MS = 6 * 60 * 60_000;
/** Most rows each part reads a sweep. */
const SWEEP_ROWS = 500;
/** Pages of open runs the settle pass reads past the demo brands' runs, at most. */
const SETTLE_PAGES = 10;

export interface AgentSweep {
  expired: number;
  lost: number;
  settled: number;
  staleQueued: number;
  pausedForFailures: number;
  resumed: number;
  started: number;
  /** Own keys whose Admins got the 3-day reminder. */
  reminded: number;
  /** AEO Operators' plans unanswered at the end of their day, expired. */
  plansExpired: number;
  /** AEO Operators' plans whose summary this sweep sent. */
  plansSummarized: number;
  /** The parts that failed; the others ran. */
  failed: string[];
}

/** Agents paused for the AI limit whose workspace and own cap have room again resume. */
async function resumeCapPausedAgents(now: Date): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('chat_agents')
    .select('id, organization_id, max_month_share')
    .eq('status', 'paused')
    .eq('paused_reason', 'cap')
    .limit(SWEEP_ROWS);
  if (error) throw new Error(`Could not read the paused agents: ${error.message}`);
  const rows = (data ?? []) as {
    id: string;
    organization_id: string;
    max_month_share: number | null;
  }[];
  const armed = await readArmedOrgs(rows.map((r) => r.organization_id));
  let resumed = 0;
  for (const orgId of armed.keys()) {
    const agents = rows.filter((r) => r.organization_id === orgId);
    let usage;
    try {
      usage = await getAiUsageFor({
        userId: '',
        email: null,
        organizationId: orgId,
        role: 'admin',
        apiKeyId: 'chat-agents',
      });
    } catch (err) {
      console.error('[chat/agents] could not read the AI limit:', err);
      continue;
    }
    if (!usage || (!usage.unlimited && (usage.percent_used ?? 0) >= 100)) continue;
    const shares = agents.some((a) => a.max_month_share !== null)
      ? await readAgentShares(orgId, 'period')
      : null;
    for (const agent of agents) {
      if (agent.max_month_share !== null) {
        const mine = shares?.byAgent.get(agent.id);
        // Unread shares wait for the next sweep rather than resume past the cap.
        // As agentMonthCapReached: a hair under (floating point) counts as reached.
        const used = mine ? mine.share + mine.ownKeyShare : 0;
        if (!shares || used >= Number(agent.max_month_share) - 1e-9) {
          continue;
        }
      }
      const { data: moved, error: moveError } = await supabaseAdmin
        .from('chat_agents')
        .update({ status: 'active', paused_reason: null, activated_at: now.toISOString() })
        .eq('id', agent.id)
        .eq('status', 'paused')
        .eq('paused_reason', 'cap')
        .select('id');
      if (moveError) throw new Error(`Could not resume the agent: ${moveError.message}`);
      if ((moved ?? []).length === 0) continue;
      resumed += 1;
      await stopHeldTriggeredRuns(agent.id, now);
    }
  }
  return resumed;
}

/**
 * Agents paused because the workspace's own key failed start again once it
 * works, or once Chat no longer runs on it (removed, or the plan no longer
 * includes own keys): AGENT-OWN-KEY §5.4's backstop for the settings route.
 * A workspace whose key can't be read now waits for the next sweep.
 */
async function resumeOwnKeyPausedAgents(now: Date): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('chat_agents')
    .select('organization_id')
    .eq('status', 'paused')
    .eq('paused_reason', 'own_key')
    .limit(SWEEP_ROWS);
  if (error) throw new Error(`Could not read the paused agents: ${error.message}`);
  const orgs = new Set(
    ((data ?? []) as { organization_id: string }[]).map((r) => r.organization_id),
  );
  let resumed = 0;
  for (const orgId of orgs) {
    try {
      const failing = (await chatRunsOnOwnKey(orgId)) && (await ownKeyFailure(orgId)) !== null;
      if (!failing) resumed += await resumeOwnKeyAgents(orgId, now);
    } catch (err) {
      console.error("[chat/agents] could not read the AI key's health:", err);
    }
  }
  return resumed;
}

/** How long an own key fails before its Admins get the one reminder (00441). */
export const OWN_KEY_REMINDER_MS = 3 * 24 * 60 * 60_000;

/**
 * Own keys still failing 3 days into their episode: the workspace's Admins
 * get the one reminder (AGENT-OWN-KEY §5.3). The server takes it once per
 * episode, so a sweep that asks again changes nothing; a key already
 * reminded isn't asked for. The number of keys whose reminder went out.
 */
async function remindFailingOwnKeys(now: Date): Promise<number> {
  const due = new Date(now.getTime() - OWN_KEY_REMINDER_MS).toISOString();
  const { data, error } = await supabaseAdmin
    .from('organization_ai_keys')
    .select('organization_id, provider, failing_since, notified_at')
    .not('failing_since', 'is', null)
    .lt('failing_since', due)
    .limit(SWEEP_ROWS);
  if (error) throw new Error(`Could not read the failing keys: ${error.message}`);
  let reminded = 0;
  for (const key of (data ?? []) as {
    organization_id: string;
    provider: string;
    failing_since: string;
    notified_at: string | null;
  }[]) {
    if (!chatAgenticEnabled(key.organization_id) || !isAiProvider(key.provider)) continue;
    // Told 3 days or more into the episode: the reminder went out.
    const remindAt = Date.parse(key.failing_since) + OWN_KEY_REMINDER_MS;
    if (key.notified_at && Date.parse(key.notified_at) >= remindAt) continue;
    const told = await notifyOwnKeyFailure(key.organization_id, key.provider, key.failing_since, {
      reminder: true,
    });
    if (told) reminded += 1;
  }
  return reminded;
}

/** A resumed agent's triggered runs held at the limit stop: the next trigger runs instead. */
async function stopHeldTriggeredRuns(agentId: string, now: Date): Promise<void> {
  const { data, error } = await supabaseAdmin
    .from('chat_agent_runs')
    .select('id, trigger_kind')
    .eq('agent_id', agentId)
    .eq('status', 'paused_cap');
  if (error) throw new Error(`Could not read the agent's runs: ${error.message}`);
  for (const run of (data ?? []) as { id: string; trigger_kind: string }[]) {
    if (!isTriggered(run.trigger_kind)) continue;
    const { data: moved, error: moveError } = await supabaseAdmin
      .from('chat_agent_runs')
      .update({ status: 'stopped', stop_reason: null, finished_at: now.toISOString() })
      .eq('id', run.id)
      .eq('status', 'paused_cap')
      .select('organization_id, brand_id, agent_id, acting_user_id, trigger_kind');
    if (moveError) throw new Error(`Could not stop the agent's run: ${moveError.message}`);
    if ((moved ?? []).length === 0) continue;
    await logAgentRun(moved![0], { status: 'stopped', reason: 'run_cap' });
    const { data: convo } = await supabaseAdmin
      .from('chat_conversations')
      .select('id')
      .eq('agent_run_id', run.id)
      .maybeSingle();
    if (!convo) continue;
    const { data: chatRuns } = await supabaseAdmin
      .from('chat_runs')
      .select('id')
      .eq('conversation_id', (convo as { id: string }).id)
      .eq('status', 'paused_cap');
    for (const chatRun of (chatRuns ?? []) as { id: string }[]) {
      await endHeldRun(chatRun.id, 'paused_cap', 'limit');
    }
  }
}

/**
 * Agents paused because all agents reached the month's limit on the
 * workspace's own key (own_key_cap, AGENT-OWN-KEY §4.2) start again once
 * there is room: the period renewed, or an Admin raised the limit; also
 * once Chat no longer runs on the key. Each workspace's guard is read fresh;
 * one that can't be read waits for the next sweep.
 */
async function resumeKeyCapPausedAgents(now: Date): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('chat_agents')
    .select('id, organization_id')
    .eq('status', 'paused')
    .eq('paused_reason', 'own_key_cap')
    .limit(SWEEP_ROWS);
  if (error) throw new Error(`Could not read the paused agents: ${error.message}`);
  const rows = (data ?? []) as { id: string; organization_id: string }[];
  let resumed = 0;
  for (const orgId of new Set(rows.map((r) => r.organization_id))) {
    if (
      (await chatRunsOnOwnKey(orgId)) &&
      (await readOwnKeyCap(orgId, { fresh: true }))?.reached !== false
    ) {
      continue;
    }
    const { data: moved, error: moveError } = await supabaseAdmin
      .from('chat_agents')
      .update({ status: 'active', paused_reason: null, activated_at: now.toISOString() })
      .eq('organization_id', orgId)
      .eq('status', 'paused')
      .eq('paused_reason', 'own_key_cap')
      .select('id');
    if (moveError) throw new Error(`Could not resume the agents: ${moveError.message}`);
    resumed += (moved ?? []).length;
  }
  return resumed;
}

/**
 * The open runs the settle pass brings in step, oldest first: never a demo
 * brand's sample runs (00475), which stay as built, so they can't fill the
 * window ahead of real ones. Read a page at a time, the demo brands' left out.
 */
async function openRunsToSettle(): Promise<OpenRun[]> {
  const runs: OpenRun[] = [];
  for (let page = 0; page < SETTLE_PAGES && runs.length < SWEEP_ROWS; page += 1) {
    const { data, error } = await supabaseAdmin
      .from('chat_agent_runs')
      .select('id, organization_id, status, brand_id')
      .in('status', ['running', 'needs_you', 'paused_cap'])
      .order('queued_at', { ascending: true })
      .range(page * SWEEP_ROWS, (page + 1) * SWEEP_ROWS - 1);
    if (error) throw new Error(`Could not read the agent runs: ${error.message}`);
    const open = (data ?? []) as OpenRun[];
    const brandIds = [...new Set(open.map((run) => run.brand_id).filter((id) => id !== null))];
    const demo = new Set<string>();
    if (brandIds.length > 0) {
      const brands = await supabaseAdmin
        .from('brands')
        .select('id')
        .in('id', brandIds)
        .eq('is_demo', true);
      if (brands.error) throw new Error(`Could not read the runs' brands: ${brands.error.message}`);
      for (const brand of (brands.data ?? []) as { id: string }[]) demo.add(brand.id);
    }
    runs.push(...open.filter((run) => run.brand_id === null || !demo.has(run.brand_id)));
    if (open.length < SWEEP_ROWS) break;
  }
  return runs.slice(0, SWEEP_ROWS);
}

/**
 * AEO Operators' plans unanswered at the end of their local day (above):
 * those whose day may have ended anywhere (on or before today in UTC, the
 * zones ahead of it closing theirs first), each checked in its own zone.
 */
async function expireUnansweredPlans(now: Date): Promise<number> {
  let expired = 0;
  const lastDay = dayIn(now.getTime(), 'UTC');
  for (const plan of await proposedPlansThrough(lastDay, SWEEP_ROWS, chatAgenticOrgScope())) {
    if (!chatAgenticEnabled(plan.organizationId)) continue;
    try {
      if (await endUnansweredPlan(plan, now)) expired += 1;
    } catch (err) {
      console.error('[chat/agents] could not expire an Operator’s plan:', err);
    }
  }
  return expired;
}

/**
 * The statuses of the runs each dispatched plan started, by plan: one read
 * per workspace, held to its organization, and each run to its plan's brand.
 */
async function childStatuses(
  plans: readonly PlanView[],
): Promise<Map<string, Map<string, string>>> {
  const byPlan = new Map(plans.map((plan) => [plan.id, new Map<string, string>()]));
  const byOrg = new Map<string, PlanView[]>();
  for (const plan of plans)
    byOrg.set(plan.organizationId, [...(byOrg.get(plan.organizationId) ?? []), plan]);
  for (const [orgId, own] of byOrg) {
    const planOfRun = new Map(own.map((plan) => [plan.runId, plan]));
    const { data, error } = await supabaseAdmin
      .from('chat_agent_runs')
      .select('id, called_by_run_id, brand_id, status')
      .eq('organization_id', orgId)
      .in('called_by_run_id', [...planOfRun.keys()]);
    if (error) throw new Error(`Could not read the Operators' runs: ${error.message}`);
    for (const run of (data ?? []) as {
      id: string;
      called_by_run_id: string;
      brand_id: string | null;
      status: string;
    }[]) {
      const plan = planOfRun.get(run.called_by_run_id);
      if (plan && run.brand_id === plan.brandId) byPlan.get(plan.id)?.set(run.id, run.status);
    }
  }
  return byPlan;
}

/**
 * The plan's summary when it can't be read in full 48 hours on: from its
 * own row and its runs' statuses, posted in its chat if that can be found.
 */
async function partialRead(
  plan: PlanView,
  why: 'done' | 'deadline',
  statuses: ReadonlyMap<string, string>,
): Promise<ReadSummary> {
  let operatorChatId: string | null = null;
  try {
    const { data } = await supabaseAdmin
      .from('chat_conversations')
      .select('id')
      .eq('agent_run_id', plan.runId)
      .eq('organization_id', plan.organizationId)
      .maybeSingle();
    operatorChatId = (data as { id: string } | null)?.id ?? null;
  } catch {
    // No chat to post in: the notice still goes.
  }
  return {
    summary: partialPlanSummary(plan, why, statuses),
    person: null,
    operator: '',
    operatorChatId,
  };
}

/**
 * AEO Operators' plans whose summary is due (above), longest started
 * first: each read and sent once. One whose summary can't be read waits for
 * the next sweep, until 48 hours after its agents started: then it is
 * summarized anyway, from its own row. Only where the AEO Operator is on.
 */
async function summarizeDispatchedPlans(now: Date): Promise<number> {
  const plans = (await dispatchedPlans(SWEEP_ROWS, chatOperatorOrgScope())).filter((plan) =>
    chatOperatorEnabled(plan.organizationId),
  );
  if (plans.length === 0) return 0;
  const statuses = await childStatuses(plans);
  let sent = 0;
  for (const plan of plans) {
    const runs = statuses.get(plan.id) ?? new Map<string, string>();
    const why = summaryDue(plan, [...runs.values()], now);
    if (!why) continue;
    try {
      let read: ReadSummary;
      try {
        read = await readPlanSummary(plan, why);
      } catch (err) {
        if (ageOf(plan, now) < SUMMARY_STALE_MS) throw err;
        console.error('[chat/agents] an Operator’s summary read only in part:', err);
        read = await partialRead(plan, why, runs);
      }
      if (await sendPlanSummary(plan, read, now)) sent += 1;
    } catch (err) {
      console.error('[chat/agents] could not send an Operator’s summary:', err);
    }
  }
  return sent;
}

interface OpenRun {
  id: string;
  organization_id: string;
  status: string;
  brand_id: string | null;
}

/** One sweep (above); answers what each part did, for the cron's log. */
export async function sweepAgents(now: Date, driver: AgentRunDriver | null): Promise<AgentSweep> {
  const counts: AgentSweep = {
    expired: 0,
    lost: 0,
    settled: 0,
    staleQueued: 0,
    pausedForFailures: 0,
    resumed: 0,
    started: 0,
    reminded: 0,
    plansExpired: 0,
    plansSummarized: 0,
    failed: [],
  };
  // Each part on its own: one that fails is named in `failed`, and the rest still run.
  const part = async (name: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (err) {
      counts.failed.push(name);
      console.error(`[chat/agents] the sweep's ${name} failed:`, err);
    }
  };

  await part('chat', async () => {
    const chat = await sweepChatRuns(now);
    counts.expired = chat.expired;
    counts.lost = chat.lost;
  });

  // Operators' plans past their day: before the settle pass, which then finds their runs ended.
  await part('plans', async () => {
    counts.plansExpired = await expireUnansweredPlans(now);
  });

  // Agent runs follow their Chat runs; the slots they free are filled below.
  await part('settle', async () => {
    for (const run of await openRunsToSettle()) {
      if (!chatAgenticEnabled(run.organization_id)) continue;
      try {
        const after = await settleAgentRun(run.id, { now });
        if (after !== run.status) counts.settled += 1;
      } catch (err) {
        console.error('[chat/agents] could not settle an agent run:', err);
      }
    }
  });

  // Runs that waited too long to start never will.
  await part('stale', async () => {
    const { data: stale, error } = await supabaseAdmin
      .from('chat_agent_runs')
      .update({ status: 'stopped', stop_reason: null, finished_at: now.toISOString() })
      .eq('status', 'queued')
      .lt('queued_at', new Date(now.getTime() - STALE_QUEUE_MS).toISOString())
      .select('id');
    if (error) throw new Error(`Could not stop the stale runs: ${error.message}`);
    counts.staleQueued = (stale ?? []).length;
  });

  // Operators' plans whose agents are done, or at their deadline: after the settle pass
  // and the stale queue, so their runs are read as they are now.
  await part('planSummaries', async () => {
    counts.plansSummarized = await summarizeDispatchedPlans(now);
  });

  // The failures rule's backstop: an ended run counts itself (settleAgentRun).
  await part('failures', async () => {
    const { data: failing, error } = await supabaseAdmin
      .from('chat_agents')
      .select('id, organization_id, fail_count')
      .eq('status', 'active')
      .is('demo_brand_id', null)
      .gt('fail_count', FAILURES_TO_PAUSE - 1)
      .limit(SWEEP_ROWS);
    if (error) throw new Error(`Could not read the agents: ${error.message}`);
    for (const agent of (failing ?? []) as { id: string; organization_id: string }[]) {
      if (!chatAgenticEnabled(agent.organization_id)) continue;
      if (await pauseAgentForSystem(agent.organization_id, agent.id, 'failures')) {
        counts.pausedForFailures += 1;
      }
    }
  });

  await part('resume', async () => {
    counts.resumed = await resumeCapPausedAgents(now);
  });

  await part('ownKey', async () => {
    counts.resumed += await resumeOwnKeyPausedAgents(now);
  });

  await part('ownKeyReminder', async () => {
    counts.reminded = await remindFailingOwnKeys(now);
  });

  // The workspaces' waiting runs start here, in this request of their own (not chained).
  await part('start', async () => {
    const { data: queued, error } = await supabaseAdmin
      .from('chat_agent_runs')
      .select('organization_id')
      .eq('status', 'queued')
      .limit(SWEEP_ROWS);
    if (error) throw new Error(`Could not read the queue: ${error.message}`);
    const orgs = new Set(
      ((queued ?? []) as { organization_id: string }[]).map((r) => r.organization_id),
    );
    for (const orgId of orgs) {
      try {
        counts.started += (await startNextAgentRuns(orgId, driver)).length;
      } catch (err) {
        console.error('[chat/agents] could not start a workspace’s runs:', err);
      }
    }
  });

  // After the start: an agent resumed here runs on its next fire.
  await part('keyCap', async () => {
    counts.resumed += await resumeKeyCapPausedAgents(now);
  });
  return counts;
}
