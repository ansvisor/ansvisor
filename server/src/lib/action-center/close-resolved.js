/**
 * Actions whose problem went away before anyone started.
 *
 * The nightly pass opens an action from signals; when all of them resolve,
 * the action used to stay New for good with "Signal resolved, review", and a
 * list filled up with problems that no longer exist. Each night an action
 * the engine opened, that is still New and that nobody touched, is closed
 * once the last of its signals has been resolved for closeResolvedAfterDays.
 * A signal a newer open action has taken over (signals.action_id) doesn't
 * keep it either: the problem is worked on there, and the older action only
 * said it had nothing left behind it.
 *
 * It is stored as the nightly pass's other closing is (`replaced`, 00563):
 * dismissed, with a reason of its own, `signals_resolved` (00754), and a
 * History line. Not completed: nobody did the work, so it must not be
 * measured, counted as done or read as a kind's past success. Not a
 * person's dismissal either: the scorecard, the learning reads and the rest
 * window (generate.js) leave it out, so a problem that comes back opens a
 * new action.
 *
 * "Touched" is read widely, and what can't be told counts as touched: a
 * wrongly kept action costs a row, a wrongly closed one costs someone's work.
 * Never on a demo brand (00380): its data is a sample.
 */

import supabaseAdmin from '../../config/supabase.js';
import { resolve } from '../../config/action-engine.js';
import { chunkIds } from '../chunked-in.js';
import { EXCLUSIVE_KIND_GROUPS } from '../signals/library/kinds.js';
import { SIGNALS_RESOLVED } from './closed-by-pass.js';
import { loadDefinitions } from './definitions/index.js';

/** Untouched New actions one brand's nightly pass looks at, oldest first. */
export const RESOLVED_CHECKS_PER_BRAND = 500;

/** Rows per read: under PostgREST's cap, so a full page always means "read on". */
const PAGE = 500;

/** Signal keys hold page addresses: fewer per request than ids (chunked-in.js). */
const KEYS_PER_READ = 20;

const DAY_MS = 86_400_000;

/**
 * History lines the engine writes on its own. Any other line, or any line
 * with a person's name on it, means someone or an agent was here. A deleted
 * member's lines lose their name (actor_id is set null), which is why the
 * line itself is read too.
 */
const ENGINE_EVENTS = [
  'created',
  'reopened',
  'replaces',
  'signals_linked',
  'tasks_generated',
  'task_ran',
  'task_run_failed',
  'task_awaiting_approval',
];

/** Task statuses the engine itself leaves behind; `completed` only by its own run. */
const UNTOUCHED_TASKS = new Set(['todo', 'failed', 'waiting_approval']);

/** An action in one of these can take a signal over. */
const ACTIVE_STATUSES = ['new', 'in_progress', 'on_hold'];

const isOpen = (signal) => signal.status === 'new' || signal.status === 'acknowledged';

/** Where a signal's subject may stand under another kind: `topic_drop:<id>` and its group. */
function relativeKeys(signal) {
  const key = signal.dedup_key ?? '';
  const at = key.indexOf(':');
  if (at < 0) return [];
  const group = EXCLUSIVE_KIND_GROUPS.find((kinds) => kinds.includes(signal.superseded_by));
  return (group ?? [signal.superseded_by])
    .filter((kind) => kind !== signal.kind)
    .map((kind) => `${kind}${key.slice(at)}`);
}

/**
 * When the last of an action's signals resolved (ms), or null while its
 * problem isn't known to be over: a signal is open, none resolved (a person
 * dismissed them all), or one turned into another kind of the same subject
 * (`supersededBy`) that is still open or can't be found. An open signal
 * another open action has taken over counts as over from the day that action
 * was opened.
 *
 * @param {object[]} signals - every signal linked to the action
 * @param {Map<string, object>} relatives - the brand's signals by dedup key
 * @param {(signal: object) => string | null} movedAt - when the other open
 *   action holding a signal was opened, null when none does
 * @returns {number | null}
 */
export function resolvedAt(signals, relatives = new Map(), movedAt = () => null) {
  const holds = (signal) => isOpen(signal) && !movedAt(signal);
  const moved = (signal) => isOpen(signal) && movedAt(signal);
  if (signals.some(holds)) return null;
  const resolved = signals.filter((signal) => signal.status === 'resolved');
  const ends = [...resolved, ...signals.filter(moved)];
  if (!ends.length) return null;
  for (const signal of resolved) {
    if (!signal.superseded_by) continue;
    const found = relativeKeys(signal)
      .map((key) => relatives.get(key))
      .filter(Boolean);
    if (!found.some((other) => other.kind === signal.superseded_by) || found.some(holds)) {
      return null;
    }
    ends.push(...found.filter((other) => other.status === 'resolved' || moved(other)));
  }
  const times = ends.map((signal) =>
    Date.parse(isOpen(signal) ? movedAt(signal) : (signal.resolved_at ?? signal.updated_at ?? '')),
  );
  return times.some(Number.isNaN) ? null : Math.max(...times);
}

/** Every row of a read keyed by ids: in chunks, each read page by page. */
async function readAll(ids, buildQuery, chunkSize) {
  const rows = [];
  for (const chunk of chunkIds(ids, chunkSize)) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await buildQuery(chunk).range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      rows.push(...(data ?? []));
      if ((data ?? []).length < PAGE) break;
    }
  }
  return rows;
}

/** The engine's own New actions no one is assigned to, accepted or dated. */
async function untouchedNew(brandId) {
  const kinds = (await loadDefinitions()).map((definition) => definition.id);
  const { data, error } = await supabaseAdmin
    .from('actions')
    .select('id')
    .eq('brand_id', brandId)
    .is('deleted_at', null)
    .eq('status', 'new')
    // Only kinds a definition raises: never one a person sent or wrote, nor
    // Business Hub's or the catalog check's.
    .in('kind', kinds)
    .is('assignee_id', null)
    .is('accepted_at', null)
    .is('due_date', null)
    .order('created_at', { ascending: true })
    .limit(RESOLVED_CHECKS_PER_BRAND);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.id);
}

/** The actions among `ids` whose signals have all been resolved since before `cutoff`. */
async function quietlyResolved(brandId, ids, cutoff) {
  const links = await readAll(ids, (chunk) =>
    supabaseAdmin
      .from('action_signals')
      .select(
        'action_id, signal_id, signals!inner(id, kind, status, action_id, dedup_key, resolved_at, updated_at, superseded_by:payload->>supersededBy)',
      )
      .in('action_id', chunk)
      .order('action_id')
      .order('signal_id'),
  );
  const byAction = new Map();
  for (const link of links) {
    byAction.set(link.action_id, [...(byAction.get(link.action_id) ?? []), link.signals]);
  }
  const keys = [...byAction].flatMap(([, signals]) =>
    signals.filter((signal) => signal.superseded_by).flatMap(relativeKeys),
  );
  const relatives = await readAll(
    keys,
    (chunk) =>
      supabaseAdmin
        .from('signals')
        .select('id, kind, status, action_id, dedup_key, resolved_at, updated_at')
        .eq('brand_id', brandId)
        .in('dedup_key', chunk)
        .order('id'),
    KEYS_PER_READ,
  );
  const byKey = new Map(relatives.map((signal) => [signal.dedup_key, signal]));

  // The open actions that hold an open signal now.
  const holders = await readAll(
    [...links.map((link) => link.signals), ...relatives]
      .filter((signal) => isOpen(signal) && signal.action_id)
      .map((signal) => signal.action_id),
    (chunk) =>
      supabaseAdmin
        .from('actions')
        .select('id, created_at')
        .eq('brand_id', brandId)
        .in('status', ACTIVE_STATUSES)
        .is('deleted_at', null)
        .in('id', chunk)
        .order('id'),
  );
  const openedAt = new Map(holders.map((row) => [row.id, row.created_at]));

  return [...byAction]
    .filter(([actionId, signals]) => {
      const movedAt = (signal) =>
        signal.action_id === actionId ? null : (openedAt.get(signal.action_id) ?? null);
      const at = resolvedAt(signals, byKey, movedAt);
      return at !== null && at <= cutoff;
    })
    .map(([id]) => id);
}

/** The actions among `ids` a person or an agent did anything on. */
async function touchedActions(ids) {
  const [events, tasks, taskRuns, drafts, agentRuns] = await Promise.all([
    readAll(ids, (chunk) =>
      supabaseAdmin
        .from('action_events')
        .select('id, action_id')
        .in('action_id', chunk)
        .or(`actor_id.not.is.null,event.not.in.(${ENGINE_EVENTS.join(',')})`)
        .order('id'),
    ),
    readAll(ids, (chunk) =>
      supabaseAdmin
        .from('action_tasks')
        .select('id, action_id, status, approved_by')
        .in('action_id', chunk)
        .order('id'),
    ),
    // What the engine's own tools carried out: such a task is nobody's work.
    readAll(ids, (chunk) =>
      supabaseAdmin
        .from('action_task_runs')
        .select('id, task_id')
        .in('action_id', chunk)
        .eq('status', 'succeeded')
        .order('id'),
    ),
    readAll(ids, (chunk) =>
      supabaseAdmin
        .from('content_drafts')
        .select('id, action_id')
        .in('action_id', chunk)
        .order('id'),
    ),
    readAll(ids, (chunk) =>
      supabaseAdmin
        .from('chat_agent_runs')
        .select('id, action_id')
        .in('action_id', chunk)
        .order('id'),
    ),
  ]);
  const ranByEngine = new Set(taskRuns.map((run) => run.task_id));
  const moved = tasks.filter(
    (task) =>
      task.approved_by ||
      !(
        UNTOUCHED_TASKS.has(task.status) ||
        (task.status === 'completed' && ranByEngine.has(task.id))
      ),
  );
  return new Set([...events, ...moved, ...drafts, ...agentRuns].map((row) => row.action_id));
}

/**
 * Closes the brand's untouched New actions whose signals have all resolved.
 * Part of the nightly pass (signals/pass.js), before the night's actions are
 * generated: a new problem of the same kind then opens its own action rather
 * than being filed under one that is over.
 *
 * @returns {Promise<{ closed: number, skipped?: 'demo_brand' }>}
 */
export async function closeResolvedActions(
  brandId,
  { now = new Date(), thresholds = resolve() } = {},
) {
  const { data: brand, error: brandError } = await supabaseAdmin
    .from('brands')
    .select('is_demo')
    .eq('id', brandId)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (brand?.is_demo) return { closed: 0, skipped: 'demo_brand' };

  // Anything changed on an action from here on is someone's change.
  const readFrom = new Date().toISOString();
  const cutoff = now.getTime() - thresholds.noise.closeResolvedAfterDays * DAY_MS;
  const quiet = await quietlyResolved(brandId, await untouchedNew(brandId), cutoff);
  const touched = await touchedActions(quiet);
  const nowIso = now.toISOString();

  let closed = 0;
  for (const chunk of chunkIds(quiet.filter((id) => !touched.has(id)))) {
    // A person who starts it, or takes it on, at the same moment wins.
    const { data, error } = await supabaseAdmin
      .from('actions')
      .update({
        status: 'dismissed',
        dismiss_reason: SIGNALS_RESOLVED,
        completed_at: null,
        stale_at: null,
        updated_at: nowIso,
      })
      .in('id', chunk)
      .eq('status', 'new')
      .is('assignee_id', null)
      .is('accepted_at', null)
      .is('due_date', null)
      .lte('updated_at', readFrom)
      .select('id');
    if (error) throw new Error(error.message);
    const ids = (data ?? []).map((row) => row.id);
    if (!ids.length) continue;
    closed += ids.length;
    const { error: eventError } = await supabaseAdmin
      .from('action_events')
      .insert(ids.map((id) => ({ action_id: id, event: SIGNALS_RESOLVED, data: {} })));
    if (eventError) throw new Error(eventError.message);
  }
  return { closed };
}
