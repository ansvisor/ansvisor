/**
 * "Add" on AI Traffic's Where AI bots get stuck (#3834): one page a type of
 * AI bot got an error on, as a Fix action with one task.
 *
 * The person sends the row; it is read again here (ai_bot_errors, 00704), so
 * the page must still be on the list and its figures are the database's, not
 * a client's. One open action per page, bot type and kind of error.
 *
 * Its check reads the bot requests already stored, never the page: once a
 * bot of the same type reads it after its last error, the task is completed
 * as checked automatically (task-checks.js: the nightly sweep, or Check
 * now), and the action too unless someone added work to it. For a missing
 * page a redirect counts, since that is the fix. Nothing is measured
 * afterwards (no KPI): the bot reads the page or it doesn't.
 */

import { createHash } from 'node:crypto';
import supabaseAdmin from '../../config/supabase.js';
import { AI_BOTS } from '../ai-bots.js';
import { acceptedOnCreate } from './accepted.js';
import { brandNoOf } from './action-code.js';
import { botErrorTaskText } from './bot-error-copy.js';
import { brandLanguage } from './brand-language.js';
import { priorityOnCreate } from './priority-data.js';

export const BOT_ERRORS_ACTION_KIND = 'bot_errors';
/** The task this module writes, by its details' source: the one its check reads. */
export const BOT_ERRORS_SOURCE = 'bot_errors';

export const BOT_ERROR_TYPES = ['user', 'search', 'training'];
export const BOT_ERROR_KINDS = ['blocked', 'missing', 'server'];

const ACTIVE = ['new', 'in_progress', 'on_hold'];
const OPEN_TASKS = ['todo', 'in_progress'];
/** Every row of one page: three types by three kinds. */
const PAGE_ROWS = 9;

const BOT_NAMES = new Map(AI_BOTS.map((bot) => [bot.key, bot.name]));

/** The statuses of each kind of error, as 00704 groups them, as a PostgREST filter. */
const KIND_FILTER = {
  blocked: 'status.in.(401,403,429)',
  missing: 'status.in.(404,410)',
  server: 'status.gte.500',
};
/** A read that got the page; for a missing one, its redirect too. */
const READ_FILTER = 'and(status.gte.200,status.lt.300),status.eq.304';
const READ_OR_REDIRECT_FILTER = 'and(status.gte.200,status.lt.400)';

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** One open action per page, bot type and kind of error. */
export function botErrorDedupKey({ page, type, kind }) {
  const digest = createHash('sha1').update(page).digest('hex').slice(0, 20);
  return `${BOT_ERRORS_ACTION_KIND}:${kind}:${type}:${digest}`;
}

/** The brand's primary host, for the page's full URL. */
async function primaryHost(brandId) {
  const { data, error } = await supabaseAdmin
    .from('brand_domains')
    .select('domain')
    .eq('brand_id', brandId)
    .order('is_primary', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  return (
    String(data?.[0]?.domain ?? '')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/.*$/, '')
      .toLowerCase() || null
  );
}

/** The row as the list has it now, over the days requests are kept; null once it left the list. */
async function readRow(brandId, { page, type, kind }) {
  const { data, error } = await supabaseAdmin.rpc('ai_bot_errors', {
    p_brand_id: brandId,
    p_since: null,
    p_until: null,
    p_limit: PAGE_ROWS,
    p_page: page,
  });
  if (error) throw new Error(error.message);
  const row = (data?.rows ?? []).find((r) => r.page === page && r.type === type && r.kind === kind);
  if (!row) return null;
  return {
    page,
    type,
    kind,
    status: Number(row.status),
    hits: Number(row.hits) || 0,
    lastAt: String(row.last_at),
    bots: (Array.isArray(row.bots) ? row.bots : []).map((key) => BOT_NAMES.get(key) ?? key),
  };
}

/**
 * Creates the action, or returns the open one for the same page, bot type
 * and kind of error.
 *
 * @param {string} brandId - checked against the caller's access by the route
 * @param {{ page: string, type: string, kind: string, userId: string }} opts
 * @returns {Promise<{ actionId: string, actionNo: number, created: boolean }>}
 */
export async function sendBotErrorToActionCenter(brandId, { page, type, kind, userId }) {
  const dedupKey = botErrorDedupKey({ page, type, kind });
  const openAction = async () => {
    const { data, error } = await supabaseAdmin
      .from('actions')
      .select('id, action_no, brand_no')
      .eq('brand_id', brandId)
      .eq('dedup_key', dedupKey)
      .in('status', ACTIVE)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  };
  const sent = (action, created) => ({
    actionId: action.id,
    actionNo: Number(action.action_no),
    ...brandNoOf(action),
    created,
  });

  const open = await openAction();
  if (open) return sent(open, false);

  const found = await readRow(brandId, { page, type, kind });
  if (!found) throw httpError('AI bots read this page again: it left the list', 404);

  const [host, language] = await Promise.all([primaryHost(brandId), brandLanguage(brandId)]);
  const url = host ? `https://${host}${page}` : page;
  const category = 'fix';
  // A person was waiting for that answer: the most urgent of the three.
  const impact = type === 'user' ? 'high' : type === 'search' ? 'medium' : 'low';
  const payload = {
    source: BOT_ERRORS_SOURCE,
    page,
    botType: type,
    errorKind: kind,
    status: found.status,
    hits: found.hits,
    lastAt: found.lastAt,
    bots: found.bots,
    pages: host ? [url] : [],
    targetEntity: 'pages',
    targetCount: 1,
    targetIds: [page],
    targets: [{ id: page, label: page }],
  };

  const { data: action, error } = await supabaseAdmin
    .from('actions')
    .insert({
      ...acceptedOnCreate(userId),
      brand_id: brandId,
      category,
      kind: BOT_ERRORS_ACTION_KIND,
      definition_version: 1,
      impact,
      payload,
      kpi_keys: [],
      baseline: { hits: found.hits },
      dedup_key: dedupKey,
      ...(await priorityOnCreate({
        brand_id: brandId,
        kind: BOT_ERRORS_ACTION_KIND,
        category,
        impact,
        payload,
      })),
    })
    .select('id, action_no, brand_no')
    .single();
  if (error) {
    // Two adds at once: the other one opened it (the open-action dedup index, 00084).
    const winner = error.code === '23505' ? await openAction() : null;
    if (winner) return sent(winner, false);
    throw new Error(error.message);
  }

  const { title, ...text } = botErrorTaskText(found, language);
  const { error: taskErr } = await supabaseAdmin.from('action_tasks').insert({
    action_id: action.id,
    position: 1,
    title,
    status: 'todo',
    details: {
      ...text,
      source: BOT_ERRORS_SOURCE,
      url,
      where: url,
      check: 'auto',
      type: 'technical',
      effort: '~30m',
      // What its check reads, kept apart from the texts a person may edit.
      botError: { page, type, kind, since: found.lastAt },
    },
  });
  if (taskErr) throw new Error(taskErr.message);

  await supabaseAdmin.from('action_events').insert({
    action_id: action.id,
    event: 'created',
    actor_id: userId,
    data: { source: BOT_ERRORS_SOURCE, page, botType: type, errorKind: kind, taskCount: 1 },
  });
  return sent(action, true);
}

/** The error a task's check reads, or null when it names none. */
export function botErrorOf(details) {
  const e = details?.source === BOT_ERRORS_SOURCE ? details.botError : null;
  return e &&
    typeof e.page === 'string' &&
    BOT_ERROR_TYPES.includes(e.type) &&
    BOT_ERROR_KINDS.includes(e.kind) &&
    Number.isFinite(Date.parse(e.since))
    ? e
    : null;
}

/** The newest stored request of the error's page and bot type after `since` that matches. */
async function lastRequest(brandId, { page, type }, since, filter) {
  const { data, error } = await supabaseAdmin
    .from('ai_bot_events')
    .select('occurred_at')
    .eq('brand_id', brandId)
    .eq('page', page)
    .eq('bot_type', type)
    .gt('occurred_at', since)
    .or(filter)
    .order('occurred_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`ai_bot_events read: ${error.message}`);
  return data?.occurred_at ?? null;
}

/**
 * Whether a bot of the same type read the page since its error, and got no
 * such error after that: what takes the row off the list too. Read from the
 * brand's own stored requests; no page is fetched.
 */
export async function botReadAgain(brandId, error) {
  const read = await lastRequest(
    brandId,
    error,
    error.since,
    error.kind === 'missing' ? READ_OR_REDIRECT_FILTER : READ_FILTER,
  );
  if (!read) return false;
  return (await lastRequest(brandId, error, read, KIND_FILTER[error.kind])) === null;
}

/**
 * Its task done, the action is too, with its line in the History, unless
 * other work is open on it or someone moved it meanwhile.
 */
export async function closeBotErrorAction(actionId, now) {
  const { data: tasks, error } = await supabaseAdmin
    .from('action_tasks')
    .select('id')
    .eq('action_id', actionId)
    .in('status', OPEN_TASKS)
    .limit(1);
  if (error) throw new Error(`action_tasks read: ${error.message}`);
  if (tasks?.length) return false;
  const at = now.toISOString();
  const { data: closed, error: closeErr } = await supabaseAdmin
    .from('actions')
    .update({ status: 'completed', completed_at: at, updated_at: at })
    .eq('id', actionId)
    .eq('kind', BOT_ERRORS_ACTION_KIND)
    .in('status', ACTIVE)
    .select('id');
  if (closeErr) throw new Error(`actions write: ${closeErr.message}`);
  if (!closed?.length) return false;
  await supabaseAdmin.from('action_events').insert({
    action_id: actionId,
    event: 'status_changed',
    data: { to: 'completed', source: BOT_ERRORS_SOURCE },
    actor_id: null,
  });
  return true;
}
