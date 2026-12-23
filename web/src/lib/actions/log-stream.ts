'use server';

import { z } from 'zod';
import { API_BASE_URL } from '@/config/api';
import { getMinimumPlanForFeature, hasFeature, type PlanId } from '@/config/plans';
import { recordActivity } from '@/lib/activity-log/record';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { assertWritable } from '@/lib/subscription-guard';
import {
  DATADOG_SITES,
  LOG_STREAM_DELIVERIES_SHOWN,
  LOG_STREAM_DESTINATIONS,
  LOG_STREAM_SOURCES,
  LOG_STREAM_WAITING_CAP,
  isHttpsUrl,
  logStreamErrorOf,
  type LogStreamDelivery,
  type LogStreamDestination,
  type LogStreamError,
  type LogStreamInput,
  type LogStreamOptions,
  type LogStreamSource,
  type LogStreamStatus,
  type LogStreamView,
} from '@/lib/log-stream';

/**
 * Settings › Activity log › Stream to your SIEM (00681, #3488): an Admin of
 * a workspace whose plan has `log_stream` (Enterprise) sends its activity
 * and SCIM logs to Splunk, Datadog, Elastic or an HTTPS endpoint: sets it
 * up, sends a test event, pauses, resumes, tries again now, removes it.
 *
 * The token goes to the API, which seals it (routes/internal-log-streams.js,
 * CRON_SECRET): it is never kept here, read back or logged. The workspace is
 * always the person's own, from their profile; the stream is that
 * workspace's row. The tables are the service role's alone (00681), read
 * here after those checks. Each change checks the plan first
 * (assertWritable) and is written to the activity log.
 */

export type LogStreamFailure = { ok: false; failure: 'failed' | 'forbidden' };
export type LogStreamLocked = { ok: false; failure: 'locked'; requiredPlan: PlanId };

const API_TIMEOUT_MS = 30_000;

async function adminOf(): Promise<
  { ok: true; organizationId: string; userId: string } | LogStreamFailure | LogStreamLocked
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, failure: 'failed' };
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id, role')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile?.organization_id) return { ok: false, failure: 'failed' };
  if (!hasFeature(await getOrgPlan(profile.organization_id), 'log_stream')) {
    return { ok: false, failure: 'locked', requiredPlan: getMinimumPlanForFeature('log_stream') };
  }
  if (profile.role !== 'admin') return { ok: false, failure: 'forbidden' };
  return { ok: true, organizationId: profile.organization_id as string, userId: user.id };
}

/** A call to the API's internal routes; null when it can't be reached. */
async function callApi<T>(path: string, body: unknown): Promise<T | null> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error('[log-stream] CRON_SECRET must be configured');
    return null;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/api/internal/log-streams${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (!res.ok && res.status !== 400) return null;
    return (await res.json()) as T;
  } catch (err) {
    console.error('[log-stream] API call failed', path, err);
    return null;
  }
}

const STREAM_COLUMNS =
  'id, destination, url, options, sources, status, secret_last4, secret_set_at, secret_set_by, failures, failing_since, last_error, last_error_status, last_success_at, next_attempt_at, created_at';

interface StreamRow {
  id: string;
  destination: LogStreamDestination;
  url: string;
  options: LogStreamOptions | null;
  sources: LogStreamSource[];
  status: LogStreamStatus;
  secret_last4: string;
  secret_set_at: string;
  secret_set_by: string | null;
  failures: number;
  failing_since: string | null;
  last_error: string | null;
  last_error_status: number | null;
  last_success_at: string | null;
  next_attempt_at: string;
  created_at: string;
}

async function streamOf(organizationId: string): Promise<StreamRow | null> {
  const { data, error } = await supabaseAdmin
    .from('log_streams')
    .select(STREAM_COLUMNS)
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as StreamRow | null) ?? null;
}

/** The panel's read: the stream (never its token), what waits, and its recent requests. */
export async function getLogStream(): Promise<
  { ok: true; stream: LogStreamView | null } | LogStreamFailure | LogStreamLocked
> {
  try {
    const admin = await adminOf();
    if (!admin.ok) return admin;
    const row = await streamOf(admin.organizationId);
    if (!row) return { ok: true, stream: null };
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [waiting, recent, day, setBy] = await Promise.all([
      supabaseAdmin.rpc('log_stream_waiting', { p_stream: row.id, p_cap: LOG_STREAM_WAITING_CAP }),
      supabaseAdmin
        .from('log_stream_deliveries')
        .select('at, kind, events, ok, http_status, error, duration_ms')
        .eq('stream_id', row.id)
        .order('at', { ascending: false })
        .limit(LOG_STREAM_DELIVERIES_SHOWN),
      supabaseAdmin
        .from('log_stream_deliveries')
        .select('events')
        .eq('stream_id', row.id)
        .eq('kind', 'batch')
        .eq('ok', true)
        .gte('at', since)
        .limit(5000),
      row.secret_set_by
        ? supabaseAdmin
            .from('profiles')
            .select('full_name')
            .eq('id', row.secret_set_by)
            .eq('organization_id', admin.organizationId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    if (recent.error) throw new Error(recent.error.message);
    if (day.error) throw new Error(day.error.message);
    const deliveries: LogStreamDelivery[] = (recent.data ?? []).map((d) => ({
      at: d.at,
      kind: d.kind === 'test' ? 'test' : 'batch',
      events: d.events,
      ok: d.ok,
      httpStatus: d.http_status,
      error: d.error ? logStreamErrorOf(d.error) : null,
      durationMs: d.duration_ms,
    }));
    const dayRows = day.data ?? [];
    return {
      ok: true,
      stream: {
        destination: row.destination,
        url: row.url,
        options: row.options ?? {},
        sources: row.sources,
        status: row.status,
        tokenLast4: row.secret_last4,
        tokenSetAt: row.secret_set_at,
        tokenSetBy: (setBy.data as { full_name: string | null } | null)?.full_name ?? null,
        failures: row.failures,
        failingSince: row.failing_since,
        lastError: row.last_error ? logStreamErrorOf(row.last_error) : null,
        lastErrorStatus: row.last_error_status,
        lastSuccessAt: row.last_success_at,
        nextAttemptAt: row.next_attempt_at,
        createdAt: row.created_at,
        waiting: typeof waiting.data === 'number' ? waiting.data : 0,
        sent24h: {
          events: dayRows.reduce((sum, d) => sum + (Number(d.events) || 0), 0),
          batches: dayRows.length,
        },
        deliveries,
      },
    };
  } catch (err) {
    console.error('[log-stream] read failed', err);
    return { ok: false, failure: 'failed' };
  }
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/;
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const SITES = DATADOG_SITES.map((s) => s.value) as [string, ...string[]];

const inputSchema = z
  .object({
    destination: z.enum(LOG_STREAM_DESTINATIONS),
    url: z.string().trim().max(500).default(''),
    options: z
      .object({
        index: z.string().trim().max(100).optional(),
        site: z.enum(SITES).optional(),
        dataStream: z.string().trim().max(100).optional(),
        headerName: z.string().trim().max(64).optional(),
      })
      .default({}),
    sources: z.array(z.enum(LOG_STREAM_SOURCES)).min(1).max(2),
    token: z.string().trim().max(2000).optional(),
  })
  .superRefine((v, ctx) => {
    const bad = (path: string) => ctx.addIssue({ code: 'custom', path: [path], message: path });
    if (v.destination !== 'datadog' && !isHttpsUrl(v.url)) bad('url');
    if (v.destination === 'datadog' && !v.options.site) bad('site');
    if (v.destination === 'splunk' && v.options.index && !SAFE_NAME.test(v.options.index)) {
      bad('index');
    }
    if (v.destination === 'elastic' && !SAFE_NAME.test(v.options.dataStream ?? '')) {
      bad('dataStream');
    }
    if (v.destination === 'https' && !HEADER_NAME.test(v.options.headerName ?? '')) {
      bad('headerName');
    }
    if (v.token !== undefined && v.token !== '' && v.token.length < 8) bad('token');
  });

/** The stream as the API takes it: only the destination's own options. */
function apiStream(v: z.output<typeof inputSchema>) {
  if (v.destination === 'datadog') {
    return { destination: v.destination, options: { site: v.options.site } };
  }
  const options =
    v.destination === 'splunk'
      ? v.options.index
        ? { index: v.options.index }
        : {}
      : v.destination === 'elastic'
        ? { dataStream: v.options.dataStream }
        : { headerName: v.options.headerName };
  return { destination: v.destination, url: v.url, options };
}

export type LogStreamFieldError = { ok: false; invalid: string[] };

export type LogStreamTestResult =
  | { ok: true; status: number; ms: number }
  | { ok: false; error: LogStreamError; status: number | null }
  | LogStreamFieldError
  | LogStreamFailure
  | LogStreamLocked;

/**
 * One test event: to the stream as typed in the form (with the token typed,
 * or the saved one when the place is unchanged), or, without input, to the
 * saved stream.
 */
export async function testLogStream(input?: LogStreamInput): Promise<LogStreamTestResult> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  let body: Record<string, unknown> = { organizationId: admin.organizationId };
  if (input) {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, invalid: parsed.error.issues.map((i) => String(i.path[0])) };
    }
    body = {
      ...body,
      stream: apiStream(parsed.data),
      ...(parsed.data.token ? { token: parsed.data.token } : {}),
    };
  }
  const res = await callApi<{
    success?: boolean;
    ok?: boolean;
    status?: number | null;
    error?: string | null;
    ms?: number;
  }>('/test', body);
  if (!res || res.success === false) return { ok: false, error: 'failed', status: null };
  return res.ok
    ? { ok: true, status: res.status ?? 200, ms: res.ms ?? 0 }
    : { ok: false, error: logStreamErrorOf(res.error), status: res.status ?? null };
}

/** Sets up the workspace's stream, or changes it. A new token is asked for whenever the place changes. */
export async function saveLogStream(
  input: LogStreamInput,
): Promise<
  | { ok: true }
  | { ok: false; error: LogStreamError }
  | LogStreamFieldError
  | LogStreamFailure
  | LogStreamLocked
> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, invalid: parsed.error.issues.map((i) => String(i.path[0])) };
  }
  const res = await callApi<{
    success?: boolean;
    ok?: boolean;
    error?: string;
    streamId?: string;
    created?: boolean;
  }>('/save', {
    organizationId: admin.organizationId,
    actorId: admin.userId,
    stream: apiStream(parsed.data),
    ...(parsed.data.token ? { token: parsed.data.token } : {}),
    sources: parsed.data.sources,
  });
  if (!res || res.success === false) return { ok: false, failure: 'failed' };
  if (!res.ok || !res.streamId) return { ok: false, error: logStreamErrorOf(res.error) };
  await recordActivity({
    organizationId: admin.organizationId,
    actorId: admin.userId,
    action: res.created ? 'stream.created' : 'stream.updated',
    target: { type: 'log_stream', id: res.streamId },
    details: { destination: parsed.data.destination, sources: parsed.data.sources },
  });
  await callApi('/run', { organizationId: admin.organizationId });
  return { ok: true };
}

/** Pauses the stream, or starts it again; rows written meanwhile go when it resumes. */
export async function setLogStreamPaused(
  paused: boolean,
): Promise<{ ok: true } | LogStreamFailure | LogStreamLocked> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  const row = await streamOf(admin.organizationId);
  if (!row) return { ok: false, failure: 'failed' };
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from('log_streams')
    .update(
      paused
        ? { status: 'paused', updated_at: now }
        : {
            status: row.failures > 0 ? 'retrying' : 'streaming',
            next_attempt_at: now,
            updated_at: now,
          },
    )
    .eq('id', row.id)
    .eq('organization_id', admin.organizationId);
  if (error) {
    console.error('[log-stream] pause failed', error.message);
    return { ok: false, failure: 'failed' };
  }
  await recordActivity({
    organizationId: admin.organizationId,
    actorId: admin.userId,
    action: paused ? 'stream.paused' : 'stream.resumed',
    target: { type: 'log_stream', id: row.id },
    details: { destination: row.destination },
  });
  if (!paused) await callApi('/run', { organizationId: admin.organizationId });
  return { ok: true };
}

/** After a failure: the next try now, not at the end of its wait. */
export async function retryLogStream(): Promise<{ ok: true } | LogStreamFailure | LogStreamLocked> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  const row = await streamOf(admin.organizationId);
  if (!row || row.status === 'paused') return { ok: false, failure: 'failed' };
  const { error } = await supabaseAdmin
    .from('log_streams')
    .update({ next_attempt_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('organization_id', admin.organizationId);
  if (error) {
    console.error('[log-stream] retry failed', error.message);
    return { ok: false, failure: 'failed' };
  }
  await callApi('/run', { organizationId: admin.organizationId });
  return { ok: true };
}

/** Removes the stream, its sealed token and its requests. The logs themselves stay. */
export async function removeLogStream(): Promise<
  { ok: true } | LogStreamFailure | LogStreamLocked
> {
  await assertWritable();
  const admin = await adminOf();
  if (!admin.ok) return admin;
  const row = await streamOf(admin.organizationId);
  if (!row) return { ok: true };
  const { error } = await supabaseAdmin
    .from('log_streams')
    .delete()
    .eq('id', row.id)
    .eq('organization_id', admin.organizationId);
  if (error) {
    console.error('[log-stream] remove failed', error.message);
    return { ok: false, failure: 'failed' };
  }
  await recordActivity({
    organizationId: admin.organizationId,
    actorId: admin.userId,
    action: 'stream.removed',
    target: { type: 'log_stream', id: row.id },
    details: { destination: row.destination },
  });
  return { ok: true };
}
