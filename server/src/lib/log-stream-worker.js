import supabaseAdmin from '../config/supabase.js';
import { getPlan, hasFeature, isSubscriptionActive } from '../config/plans.js';
import { credentialsConfigured, openCredentials, sealCredentials } from './catalog/credentials.js';
import { logger } from './logger.js';
import { applyPlanOverrides } from './plan-guard.js';
import { postJson } from './safe-post.js';
import {
  BATCHES_PER_PASS,
  BATCH_MAX,
  DELIVERIES_KEEP_DAYS,
  SETTLE_MS,
  answerError,
  backoffMinutes,
  buildRequest,
  mergeRows,
  testEvent,
  thrownError,
} from './log-stream.js';

/**
 * Stream to your SIEM (00681, #3488): the sends. The server's cron calls
 * runLogStreams every minute; the app asks for a pass at once after a save
 * or a "Try again now" (routes/internal-log-streams.js).
 *
 *   - claim_log_streams() takes the streams that are due, so two servers
 *     never send the same rows. A stream is sent only while its workspace's
 *     plan has `log_stream` and its subscription is on; otherwise it waits,
 *     its place kept.
 *   - Each log's rows after the stream's place, written more than SETTLE_MS
 *     ago, at most BATCH_MAX a request and BATCHES_PER_PASS requests a pass,
 *     over the logs' own indexes. Nothing is read or sent per change: a
 *     change never waits on its stream.
 *   - A 2xx moves the place past what went. Anything else keeps the place and
 *     waits 1, 2, 4… at most 60 minutes before the next try; the rows wait in
 *     the logs, so nothing is lost.
 *   - The token is opened only here, for the request: never logged, never
 *     answered. The workspace is the stream row's own.
 *
 * Logs carry ids and codes, never a token or an address.
 */

/** The token is sealed with the stream's id, so a copied envelope opens nowhere else. */
const sealId = (streamId) => `log_stream:${streamId}`;

export function sealToken(streamId, token) {
  return sealCredentials(sealId(streamId), { token });
}

/** The stream's token, or null when it can't be opened (the key changed). */
export function openToken(stream) {
  const opened = openCredentials(sealId(stream.id), stream.secret);
  return typeof opened?.token === 'string' ? opened.token : null;
}

export { credentialsConfigured };

/** The workspace may stream now: its plan has it and its subscription is on. */
export function orgAllowed(org) {
  if (!org || !isSubscriptionActive(org.subscription_status)) return false;
  return hasFeature(applyPlanOverrides(getPlan(org.plan), org), 'log_stream');
}

async function loadOrg(organizationId, db) {
  const { data, error } = await db
    .from('organizations')
    .select('id, plan, plan_overrides, subscription_status')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(`organizations: ${error.message}`);
  return data;
}

/** Each log's next rows after the stream's place, settled before `until`. */
export async function readRows(stream, until, db = supabaseAdmin) {
  const read = async (source, fn) => {
    if (!stream.sources.includes(source)) return [];
    const { data, error } = await db.rpc(fn, {
      p_organization: stream.organization_id,
      p_after_at: stream[`${source}_after_at`],
      p_after_id: stream[`${source}_after_id`],
      p_until: until.toISOString(),
      p_limit: BATCH_MAX,
    });
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data ?? [];
  };
  const [activity, scim] = await Promise.all([
    read('activity', 'log_stream_activity_rows'),
    read('scim', 'log_stream_scim_rows'),
  ]);
  return { activity, scim };
}

/**
 * Posts events to the stream. Never throws.
 * @returns {Promise<{ ok: boolean, status: number | null, error: string | null, ms: number }>}
 */
export async function deliver(stream, token, events, { now = new Date(), post = postJson } = {}) {
  const started = Date.now();
  const request = buildRequest(stream, token, events, now);
  try {
    const res = await post(request.url, request.body, { headers: request.headers });
    const error = answerError(stream, res.status, res.answer);
    return { ok: !error, status: res.status, error, ms: Date.now() - started };
  } catch (err) {
    return { ok: false, status: null, error: thrownError(err), ms: Date.now() - started };
  }
}

async function recordDelivery(stream, kind, events, result, db) {
  const { error } = await db.from('log_stream_deliveries').insert({
    stream_id: stream.id,
    organization_id: stream.organization_id,
    kind,
    events,
    ok: result.ok,
    http_status: result.status,
    error: result.error,
    duration_ms: result.ms,
  });
  if (error) logger.warn({ streamId: stream.id, err: error.message }, '[log-stream] delivery row');
}

/** Gives the stream back with what changed, if this pass still holds it. */
async function release(stream, changes, db) {
  const { error } = await db
    .from('log_streams')
    .update({ ...changes, claim: null, claimed_until: null })
    .eq('id', stream.id)
    .eq('claim', stream.claim);
  if (error) throw new Error(`log_streams release: ${error.message}`);
}

/**
 * One stream's pass: up to BATCHES_PER_PASS requests while full ones are
 * waiting. Returns what it sent.
 */
export async function processStream(stream, { now = new Date(), db = supabaseAdmin, post } = {}) {
  const stats = { sent: 0, batches: 0, error: null };
  const org = await loadOrg(stream.organization_id, db);
  if (!orgAllowed(org)) {
    // Kept as it is; looked at again in an hour.
    await release(
      stream,
      { next_attempt_at: new Date(now.getTime() + 3_600_000).toISOString() },
      db,
    );
    return stats;
  }
  const token = credentialsConfigured() ? openToken(stream) : null;
  if (!token) {
    const error = credentialsConfigured() ? 'token_unreadable' : 'not_configured';
    await fail(stream, { ok: false, status: null, error, ms: 0 }, now, db);
    stats.error = error;
    return stats;
  }

  const until = new Date(now.getTime() - SETTLE_MS);
  let place = stream;
  const changes = {};
  for (let i = 0; i < BATCHES_PER_PASS; i += 1) {
    const rows = await readRows(place, until, db);
    const { events, after } = mergeRows(rows.activity, rows.scim, BATCH_MAX);
    if (events.length === 0) break;
    const result = await deliver(place, token, events, { now, post });
    await recordDelivery(place, 'batch', events.length, result, db);
    if (!result.ok) {
      await fail(place, result, now, db, changes);
      stats.error = result.error;
      return stats;
    }
    for (const source of ['activity', 'scim']) {
      if (after[source]) {
        changes[`${source}_after_at`] = after[source].at;
        changes[`${source}_after_id`] = after[source].id;
      }
    }
    place = { ...place, ...changes };
    stats.sent += events.length;
    stats.batches += 1;
    if (events.length < BATCH_MAX) break;
  }
  await release(
    stream,
    {
      ...changes,
      status: stream.status === 'paused' ? 'paused' : 'streaming',
      failures: 0,
      failing_since: null,
      last_error: null,
      last_error_status: null,
      next_attempt_at: now.toISOString(),
      ...(stats.batches > 0 ? { last_success_at: now.toISOString() } : {}),
      updated_at: now.toISOString(),
    },
    db,
  );
  return stats;
}

/** A failed request: the place kept (with what went before it), the next try later. */
async function fail(stream, result, now, db, changes = {}) {
  const failures = (stream.failures ?? 0) + 1;
  await release(
    stream,
    {
      ...changes,
      status: stream.status === 'paused' ? 'paused' : 'retrying',
      failures,
      failing_since: stream.failing_since ?? now.toISOString(),
      last_error: result.error,
      last_error_status: result.status,
      next_attempt_at: new Date(now.getTime() + backoffMinutes(failures) * 60_000).toISOString(),
      updated_at: now.toISOString(),
    },
    db,
  );
  logger.warn(
    { streamId: stream.id, error: result.error, status: result.status, failures },
    '[log-stream] delivery failed',
  );
}

/**
 * Sends one test event to a stream as typed (the token given, or the saved
 * one) and answers how it went. Recorded on the saved stream when it is the
 * one tried.
 */
export async function sendTestEvent(
  { organizationId, stream, token, saved = null },
  { now = new Date(), db = supabaseAdmin, post } = {},
) {
  const result = await deliver(stream, token, [testEvent(organizationId, now)], { now, post });
  if (saved) await recordDelivery(saved, 'test', 1, result, db);
  return result;
}

let busy = false;
let again = null;

/**
 * A pass over the streams that are due (or one workspace's). One at a time
 * in this process; an ask while one runs is done right after it.
 */
export async function runLogStreams({ now, organizationId = null, db = supabaseAdmin } = {}) {
  if (busy) {
    again =
      again && again.organizationId !== organizationId
        ? { organizationId: null }
        : { organizationId };
    return { skipped: true };
  }
  busy = true;
  const totals = { streams: 0, sent: 0, failed: 0 };
  try {
    const { data, error } = await db.rpc('claim_log_streams', {
      p_limit: 20,
      p_hold_seconds: 120,
      p_organization: organizationId,
    });
    if (error) throw new Error(`claim_log_streams: ${error.message}`);
    for (const stream of data ?? []) {
      totals.streams += 1;
      try {
        const s = await processStream(stream, { now: now ?? new Date(), db });
        totals.sent += s.sent;
        if (s.error) totals.failed += 1;
      } catch (err) {
        totals.failed += 1;
        logger.error({ err, streamId: stream.id }, '[log-stream] stream pass crashed');
      }
    }
  } finally {
    busy = false;
  }
  if (again) {
    const next = again;
    again = null;
    await runLogStreams({ organizationId: next.organizationId, db });
  }
  return totals;
}

/** Deletes the requests the panel no longer shows (older than DELIVERIES_KEEP_DAYS). */
export async function purgeLogStreamDeliveries({ now = new Date(), db = supabaseAdmin } = {}) {
  const before = new Date(now.getTime() - DELIVERIES_KEEP_DAYS * 86_400_000).toISOString();
  const { error } = await db.from('log_stream_deliveries').delete().lt('at', before);
  if (error) throw new Error(`log_stream_deliveries purge: ${error.message}`);
}
