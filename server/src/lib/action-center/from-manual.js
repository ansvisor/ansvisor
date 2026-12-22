/**
 * New action from the Actions list (owner's mockup, 7 Dec 2026): work a
 * person wants tracked beside the actions Ansvisor finds, in their own words.
 *
 *  - Shaped as a finding sent from Chat (kind `chat_finding`, payload
 *    `source: 'manual'`): its title and why show as Chat's do, and the
 *    prompts and pages it is about, when given, are its targets, measured
 *    once it is done (validate.js), with a baseline read now.
 *  - Its priority is the level the person picked, at a fixed score inside
 *    that level (priority.js manualPriority): it has no signals to score,
 *    and the nightly pass keeps it.
 *  - Its own dedup key, so it never collides with another action, and an
 *    idempotency key, so a retried send finds what it made.
 *  - The tasks are titles only, done by hand; none is needed.
 *  - The assignee must be someone who can open the brand (assertBrandAccess),
 *    never an id taken on trust.
 */

import { z } from 'zod';
import supabaseAdmin from '../../config/supabase.js';
import { assertBrandAccess } from '../access.js';
import { logger } from '../logger.js';
import { captureWorkspaceEvent } from '../core-loop-events.js';
import {
  CHAT_ACTION_KIND,
  CHAT_CATEGORIES,
  KPI_KEYS,
  brandHosts,
  brandPrompts,
  pageUrl,
  readBaseline,
} from './from-chat.js';
import { MANUAL_PRIORITY_LEVELS, manualPriority } from './priority.js';
import { acceptedOnCreate } from './accepted.js';

export const MANUAL_SOURCE = 'manual';
export const MAX_MANUAL_TASKS = 8;
export const MAX_MANUAL_TARGETS = 20;

const id = z.guid();

export const manualActionSchema = z.object({
  brandId: id,
  title: z.string().trim().min(3).max(120),
  why: z.string().trim().max(600).optional(),
  category: z.enum(CHAT_CATEGORIES),
  priority: z.enum(MANUAL_PRIORITY_LEVELS),
  tasks: z.array(z.string().trim().min(3).max(200)).max(MAX_MANUAL_TASKS).default([]),
  promptIds: z.array(id).max(MAX_MANUAL_TARGETS).default([]),
  pages: z.array(z.string().trim().min(1).max(500)).max(MAX_MANUAL_TARGETS).default([]),
  assigneeId: id.nullable().default(null),
  dueDate: z.iso.date().nullable().default(null),
  idempotencyKey: z.string().trim().min(8).max(200),
});

function httpError(message, status, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

/** The action this idempotency key made already, if any (a retried send). */
async function madeWithKey(brandId, idempotencyKey) {
  const { data, error } = await supabaseAdmin
    .from('actions')
    .select('id, action_no, brand_no')
    .eq('brand_id', brandId)
    .eq('kind', CHAT_ACTION_KIND)
    .eq('payload->>source', MANUAL_SOURCE)
    .eq('payload->>idempotencyKey', idempotencyKey)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`actions: ${error.message}`);
  return data;
}

/** The priority columns of a hand-made action: the picked level's fixed score. */
function manualPriorityColumns(level, payload, nowIso) {
  const { score, level: picked, reason } = manualPriority(level, payload);
  return {
    priority_score: score,
    priority_level: picked,
    priority_reason: reason,
    priority_updated_at: nowIso,
  };
}

/** One task row per title, in its order, done by hand. */
export function manualTaskRows(actionId, titles) {
  return titles.map((title, i) => ({
    action_id: actionId,
    position: i + 1,
    task_key: null,
    title,
    status: 'todo',
    mode: 'human',
    permission: 'read',
    details: { how: [], check: 'manual', source: MANUAL_SOURCE },
  }));
}

/**
 * @param {string} brandId - checked against the caller's org and role by the route
 * @param {Omit<z.infer<typeof manualActionSchema>, 'brandId'> & { userId: string, now?: Date }} opts
 * @returns {Promise<{ actionId: string, actionNo: number, brandNo: number|null, created: boolean }>}
 */
export async function createManualAction(brandId, opts) {
  const { userId, idempotencyKey, now = new Date() } = opts;
  const again = await madeWithKey(brandId, idempotencyKey);
  if (again) {
    return {
      actionId: again.id,
      actionNo: Number(again.action_no),
      brandNo: again.brand_no ?? null,
      created: false,
    };
  }

  if (opts.assigneeId) {
    try {
      await assertBrandAccess(brandId, opts.assigneeId);
    } catch {
      throw httpError("This person can't open the brand.", 400, 'invalid');
    }
  }

  const promptKeys = [...new Set(opts.promptIds.map((p) => p.toLowerCase()))];
  const prompts = await brandPrompts(brandId, promptKeys);
  if (prompts.length !== promptKeys.length) {
    throw httpError("Some of these prompts aren't the brand's.", 400, 'invalid');
  }
  const hosts = opts.pages.length ? await brandHosts(brandId) : [];
  const pages = [...new Set(opts.pages.map((page) => pageUrl(page, hosts[0])).filter(Boolean))];
  const promptIds = prompts.map((p) => p.id);

  const targetEntity = promptIds.length ? 'prompts' : pages.length ? 'pages' : null;
  const targets =
    targetEntity === 'prompts'
      ? prompts.map((p) => ({ id: p.id, label: p.text }))
      : targetEntity === 'pages'
        ? pages.map((url) => ({ id: url, label: url }))
        : [];

  const payload = {
    source: MANUAL_SOURCE,
    title: opts.title,
    ...(opts.why ? { why: opts.why } : {}),
    priority: opts.priority,
    promptIds,
    pages,
    competitorIds: [],
    platforms: [],
    entities: {
      prompts: prompts.map((p) => ({ id: p.id, label: p.text })),
      pages,
      competitors: [],
      platforms: [],
    },
    ...(targetEntity ? { targetEntity, targetCount: targets.length, targets } : {}),
    idempotencyKey,
  };

  const baseline =
    promptIds.length || pages.length
      ? await readBaseline(brandId, { promptIds, pages, platforms: [] }, now)
      : {};
  const nowIso = now.toISOString();
  const { data: action, error } = await supabaseAdmin
    .from('actions')
    .insert({
      ...acceptedOnCreate(userId),
      brand_id: brandId,
      category: opts.category,
      kind: CHAT_ACTION_KIND,
      definition_version: 1,
      impact: opts.priority === 'low' ? 'low' : opts.priority === 'medium' ? 'medium' : 'high',
      payload,
      kpi_keys: targetEntity ? KPI_KEYS : [],
      baseline,
      assignee_id: opts.assigneeId,
      due_date: opts.dueDate,
      // Its own: a hand-made action never takes another's slot.
      dedup_key: `manual:${idempotencyKey}`,
      // Its tasks are the person's: the task writer's sweep never writes any.
      tasks_generated_at: nowIso,
      ...manualPriorityColumns(opts.priority, payload, nowIso),
    })
    .select('id, action_no, brand_no')
    .single();
  if (error) {
    // The same send twice at once: the dedup key let one in.
    if (error.code === '23505') {
      const made = await madeWithKey(brandId, idempotencyKey);
      if (made) {
        return {
          actionId: made.id,
          actionNo: Number(made.action_no),
          brandNo: made.brand_no ?? null,
          created: false,
        };
      }
    }
    throw new Error(error.message);
  }

  if (opts.tasks.length) {
    const { error: tasksError } = await supabaseAdmin
      .from('action_tasks')
      .insert(manualTaskRows(action.id, opts.tasks));
    if (tasksError) {
      // Never an action without the tasks the person wrote: the same send again makes it whole.
      const { error: undoError } = await supabaseAdmin.from('actions').delete().eq('id', action.id);
      if (undoError) {
        logger.error(
          { err: undoError.message, actionId: action.id },
          '[manual-action] an action without its tasks was left',
        );
      }
      throw new Error(`The action's tasks couldn't be kept: ${tasksError.message}`);
    }
  }

  const { error: eventError } = await supabaseAdmin.from('action_events').insert({
    action_id: action.id,
    event: 'created',
    actor_id: userId,
    data: {
      source: MANUAL_SOURCE,
      taskCount: opts.tasks.length,
      prompts: promptIds.length,
      pages: pages.length,
    },
  });
  if (eventError)
    logger.warn({ err: eventError.message }, '[manual-action] created event not kept');
  void captureWorkspaceEvent(
    brandId,
    'action_created',
    { source: MANUAL_SOURCE, kind: CHAT_ACTION_KIND, task_count: opts.tasks.length },
    { userId },
  );

  return {
    actionId: action.id,
    actionNo: Number(action.action_no),
    brandNo: action.brand_no ?? null,
    created: true,
  };
}
