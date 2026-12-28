import supabaseAdmin from '../config/supabase.js';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from './access.js';
import { logContentWritten } from './activity-usage.js';
import { WRITING_STALE_MS } from './content-agent.js';
import { startDraftWriting, writeDraftInput } from './content-writer.js';
import { logger } from './logger.js';
import { PlanLimitError } from './plan-guard.js';
import { runForUser } from './request-scope.js';

/**
 * Content › Plan's bulk Create (content_draft_queue, 00763): the drafts of
 * the rows a person picked, written by the Content Agent one after another,
 * one at a time per workspace, as the agent itself allows (org_writing).
 *
 * The web makes each draft and what the agent is given (it holds the
 * editor's rules and sources), and this worker starts them in turn with
 * Start's own writer (startDraftWriting), so the AI budget, the plan and
 * Stop work as for one draft. All it knows is in the database: how a draft
 * ended is read from the draft, never from memory, so a restart loses
 * nothing and writes nothing twice.
 */

/** Rows one ask may hold: a full Plan list. */
export const MAX_QUEUED = 50;
/** A draft is started twice at most: again only when a server stopped under it. */
export const MAX_ATTEMPTS = 2;
/** How often a draft being written is looked at. */
const POLL_MS = 5_000;
/** The workspace's agent is on another draft: tried again after this. */
const BUSY_MS = 30_000;
/** Taken, but its draft never marked writing: the server stopped in between. */
const START_GRACE_MS = 2 * 60_000;
/** Its draft was never made: the web stopped in between. */
const PREPARE_STALE_MS = 10 * 60_000;
/** Starts one wake makes at most; the next one goes on. */
const MAX_STARTS = 50;
/** How long an item that ended is still shown on its row. */
const SHOWN_MS = 24 * 60 * 60_000;

const OPEN_OPPORTUNITY = new Set(['new', 'reviewed', 'sent', 'in_progress']);
const DRAFT_COLUMNS =
  'id, brand_id, title, body_html, status, agent_state, agent_state_at, archived_at, updated_at';

const ago = (ms) => new Date(Date.now() - ms).toISOString();

async function must(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Whether nobody has written on the draft yet: its body is empty, or the
 * title it was made with.
 */
export function isUntouched(draft) {
  if (draft.status !== 'draft' || draft.agent_state) return false;
  return !String(draft.body_html ?? '')
    .replace(/^\s*<h1>[^<]*<\/h1>/i, '')
    .trim();
}

/** Moves an item on, only from a status it is still in; whether it did. */
async function move(id, from, values, db) {
  const rows = await must(
    db
      .from('content_draft_queue')
      .update({ ...values, updated_at: new Date().toISOString() })
      .eq('id', id)
      .in('status', from)
      .select('id'),
  );
  return (rows ?? []).length > 0;
}

/** Deletes the drafts of items that never started; one a person wrote on stays. */
async function dropDrafts(ids, db) {
  const wanted = ids.filter(Boolean);
  if (!wanted.length) return;
  const drafts = await must(db.from('content_drafts').select(DRAFT_COLUMNS).in('id', wanted));
  for (const draft of (drafts ?? []).filter(isUntouched)) {
    // Only as it was read: a save in between keeps it.
    const { error } = await db
      .from('content_drafts')
      .delete()
      .eq('id', draft.id)
      .eq('updated_at', draft.updated_at);
    if (error) logger.warn({ err: error, draftId: draft.id }, '[draft-queue] draft not dropped');
  }
}

/** Puts a brand's opportunities in the queue, in order: those open, with no draft, not in it yet. */
export async function queueDrafts({ brandId, opportunityIds, userId }, db = supabaseAdmin) {
  const rows = await must(
    db.rpc('queue_content_drafts', {
      p_brand_id: brandId,
      p_opportunity_ids: opportunityIds,
      p_user_id: userId,
    }),
  );
  return [...(rows ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((row) => ({ id: row.id, opportunityId: row.opportunity_id }));
}

/**
 * An item's draft is made: it waits for its turn. False when the item was
 * cancelled meanwhile, or the draft isn't this brand's for this opportunity.
 */
export async function setQueuedDraft({ brandId, id, draftId, input }, db = supabaseAdmin) {
  const item = await must(
    db
      .from('content_draft_queue')
      .select('id, opportunity_id')
      .eq('id', id)
      .eq('brand_id', brandId)
      .maybeSingle(),
  );
  const draft = await must(
    db
      .from('content_drafts')
      .select('id, opportunity_id')
      .eq('id', draftId)
      .eq('brand_id', brandId)
      .maybeSingle(),
  );
  if (!item || !draft || draft.opportunity_id !== item.opportunity_id) return false;
  return move(id, ['preparing'], { status: 'waiting', draft_id: draftId, input }, db);
}

/** An item whose draft couldn't be made. */
export async function failQueuedDraft({ brandId, id }, db = supabaseAdmin) {
  const item = await must(
    db.from('content_draft_queue').select('id').eq('id', id).eq('brand_id', brandId).maybeSingle(),
  );
  return item ? move(id, ['preparing'], { status: 'failed', error: 'prepare' }, db) : false;
}

/** Cancels what hasn't started: the brand's, or the ids given. The one being written goes on. */
export async function cancelQueued({ brandId, ids = null }, db = supabaseAdmin) {
  let query = db
    .from('content_draft_queue')
    .update({ status: 'cancelled', error: null, updated_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .in('status', ['preparing', 'waiting']);
  if (ids) query = query.in('id', ids);
  const rows = (await must(query.select('id, draft_id'))) ?? [];
  await dropDrafts(
    rows.map((row) => row.draft_id),
    db,
  );
  return rows.length;
}

/** The brand's items under way, and the last end of each opportunity's in the past day. */
export async function readQueue(brandId, db = supabaseAdmin) {
  const rows =
    (await must(
      db
        .from('content_draft_queue')
        .select('id, opportunity_id, draft_id, status, error, created_at, position')
        .eq('brand_id', brandId)
        .or(`status.in.(preparing,waiting,writing),updated_at.gt."${ago(SHOWN_MS)}"`)
        .order('created_at', { ascending: false })
        .order('position', { ascending: true })
        .limit(500),
    )) ?? [];
  const seen = new Set();
  const latest = [];
  for (const row of rows) {
    if (seen.has(row.opportunity_id)) continue;
    seen.add(row.opportunity_id);
    if (row.status === 'cancelled') continue;
    latest.push({
      id: row.id,
      opportunityId: row.opportunity_id,
      draftId: row.draft_id,
      // Being made or waiting: one thing to the person.
      status: row.status === 'preparing' ? 'waiting' : row.status,
      error: row.error,
    });
  }
  return latest;
}

/**
 * How an item marked writing stands, from its draft and the draft's last
 * run: null while it is written, else where it goes.
 */
export function outcomeOf(item, draft, run, now = Date.now()) {
  if (!draft || draft.archived_at) return { status: 'cancelled', error: 'taken' };
  const again =
    item.attempts < MAX_ATTEMPTS
      ? { status: 'waiting', error: null }
      : { status: 'failed', error: 'interrupted' };
  if (draft.agent_state === 'writing') {
    const since = new Date(draft.agent_state_at).getTime();
    return since > now - WRITING_STALE_MS ? null : again;
  }
  if (draft.agent_state === 'failed') return { status: 'failed', error: 'failed' };
  if (!isUntouched(draft)) return { status: 'done', error: null };
  // The agent let go of an empty draft: a person's Stop, or a start that never came.
  if (run?.stopped_at) return { status: 'cancelled', error: 'stopped' };
  return new Date(item.started_at).getTime() > now - START_GRACE_MS ? null : again;
}

/** Ends what has ended. */
async function settleWriting(db) {
  const items =
    (await must(
      db
        .from('content_draft_queue')
        .select('id, draft_id, attempts, started_at')
        .eq('status', 'writing')
        .limit(500),
    )) ?? [];
  if (!items.length) return;
  const ids = items.map((item) => item.draft_id).filter(Boolean);
  const drafts = ids.length
    ? await must(db.from('content_drafts').select(DRAFT_COLUMNS).in('id', ids))
    : [];
  const draftOf = new Map((drafts ?? []).map((draft) => [draft.id, draft]));
  for (const item of items) {
    const draft = draftOf.get(item.draft_id);
    const run =
      draft && !draft.agent_state
        ? await must(
            db
              .from('content_agent_runs')
              .select('stopped_at')
              .eq('draft_id', draft.id)
              .gte('started_at', item.started_at)
              .order('started_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
          )
        : null;
    const end = outcomeOf(item, draft, run);
    if (!end) continue;
    // Written again by a stopped server's claim: the draft is let go of first.
    if (end.status === 'waiting' && draft.agent_state === 'writing') {
      await must(
        db
          .from('content_drafts')
          .update({ agent_state: null })
          .eq('id', draft.id)
          .eq('agent_state', 'writing')
          .eq('agent_state_at', draft.agent_state_at),
      );
    }
    await move(item.id, ['writing'], end, db);
  }
}

/** Items whose draft was never made: the web stopped in between. */
async function failUnprepared(db) {
  await must(
    db
      .from('content_draft_queue')
      .update({ status: 'failed', error: 'prepare', updated_at: new Date().toISOString() })
      .eq('status', 'preparing')
      .lt('created_at', ago(PREPARE_STALE_MS)),
  );
}

/**
 * The AI usage or the plan ended: this item and everything of the workspace
 * still waiting stop, and nothing is charged for them. A team's share stops
 * only what its person asked for.
 */
async function stopRest(item, orgId, error, db) {
  await move(item.id, ['writing'], { status: 'stopped', error }, db);
  const brands = (await must(db.from('brands').select('id').eq('organization_id', orgId))) ?? [];
  let query = db
    .from('content_draft_queue')
    .update({ status: 'stopped', error, updated_at: new Date().toISOString() })
    .in(
      'brand_id',
      brands.map((brand) => brand.id),
    )
    .eq('status', 'waiting');
  if (error === 'team_ai_share') query = query.eq('requested_by', item.requested_by);
  const rows = (await must(query.select('id, draft_id'))) ?? [];
  await dropDrafts([item.draft_id, ...rows.map((row) => row.draft_id)], db);
}

const limitCode = (err) => {
  if (err.statusCode === 402) return 'no_subscription';
  return err.code === 'team_ai_share' ? 'team_ai_share' : 'ai_budget';
};

/** Starts the item just taken, or ends it saying why it can't be. */
async function startItem(item, { db, start }) {
  const end = async (status, error) => {
    await move(item.id, ['writing'], { status, error }, db);
    if (status !== 'failed') await dropDrafts([item.draft_id], db);
  };

  let orgId;
  try {
    // Whoever asked may have left, or lost the brand, while it waited.
    if (!item.requested_by) return await end('stopped', 'no_access');
    ({ orgId } = await assertBrandAccess(item.brand_id, item.requested_by));
    await assertRole(item.requested_by, MANAGER_ROLES, 'forbidden', 'drafts');
  } catch (err) {
    if (err?.status === 403 || err?.status === 404) return end('stopped', 'no_access');
    throw err;
  }

  const [draft, opportunity] = await Promise.all([
    must(db.from('content_drafts').select(DRAFT_COLUMNS).eq('id', item.draft_id).maybeSingle()),
    must(
      db
        .from('content_opportunities')
        .select('status')
        .eq('id', item.opportunity_id)
        .eq('brand_id', item.brand_id)
        .maybeSingle(),
    ),
  ]);
  // Its row was hidden while it waited.
  if (!OPEN_OPPORTUNITY.has(opportunity?.status)) return end('cancelled', 'taken');
  // A person started on it: never written over. One the last try left failed or half-claimed goes on.
  if (!draft || draft.archived_at || !isUntouched(draft)) return end('cancelled', 'taken');
  const input = writeDraftInput.safeParse(item.input);
  if (!input.success) return end('failed', 'prepare');

  try {
    const { kind } = await start({
      draftId: item.draft_id,
      brandId: item.brand_id,
      input: input.data,
    });
    void logContentWritten({
      orgId,
      brandId: item.brand_id,
      draftId: item.draft_id,
      actorId: item.requested_by,
      kind,
    });
  } catch (err) {
    if (err instanceof PlanLimitError) return stopRest(item, orgId, limitCode(err), db);
    if (err?.code === 'org_writing') {
      // The agent is on a draft someone started by hand: the same place in line, a little later.
      await move(
        item.id,
        ['writing'],
        {
          status: 'waiting',
          attempts: Math.max(0, item.attempts - 1),
          not_before: new Date(Date.now() + BUSY_MS).toISOString(),
        },
        db,
      );
      return undefined;
    }
    if (err?.status === 404 || err?.status === 409) return end('cancelled', 'taken');
    logger.error({ err, draftId: item.draft_id }, '[draft-queue] could not start a draft');
    // One that can't start doesn't hold up the others.
    return end('failed', 'failed');
  }
  return undefined;
}

let busy = false;
let again = false;
let timer = null;

/** One look at the queue: ends what ended, starts what may start. Answers whether some is under way. */
export async function runDraftQueue({ db = supabaseAdmin, start = startDraftWriting } = {}) {
  await failUnprepared(db);
  await settleWriting(db);
  for (let n = 0; n < MAX_STARTS; n += 1) {
    const [item] = (await must(db.rpc('claim_queued_content_draft'))) ?? [];
    if (!item) break;
    try {
      // For the person who asked, not whoever's request woke the worker.
      await runForUser(item.requested_by, () => startItem(item, { db, start }));
    } catch (err) {
      // Left writing with no run: taken up again after START_GRACE_MS.
      logger.error({ err, itemId: item.id }, '[draft-queue] an item crashed');
    }
  }
  // One waiting counts too: the workspace's agent may be on another draft, or an earlier one is being made.
  const live = await must(
    db.from('content_draft_queue').select('id').in('status', ['waiting', 'writing']).limit(1),
  );
  return (live ?? []).length > 0;
}

/**
 * Wakes the queue without waiting for it. While a draft is being written it
 * looks again every few seconds, so the next one starts as soon as it ends;
 * the server's cron wakes it every minute besides.
 */
export function wakeDraftQueue() {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  clearTimeout(timer);
  runDraftQueue()
    .then((underWay) => {
      if (underWay) {
        timer = setTimeout(wakeDraftQueue, POLL_MS);
        timer.unref?.();
      }
    })
    .catch((err) => logger.error({ err }, '[draft-queue] worker crashed'))
    .finally(() => {
      busy = false;
      if (again) {
        again = false;
        wakeDraftQueue();
      }
    });
}
