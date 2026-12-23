import { createHmac, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { secretIn } from './ads/activity.js';

/**
 * Stream to your SIEM (00681, #3488): what a batch is, as each destination
 * takes it. Plain functions; the worker (log-stream-worker.js) reads the
 * rows, posts and keeps the stream's place.
 *
 * An event carries only what the logs keep: ids, the action, its target and
 * the row's short details, never a name, an e-mail address or a token. The
 * details are checked again here, as the activity log's writers check them
 * (secretIn): details holding one are sent as { redacted: true }.
 */

export const DESTINATIONS = ['splunk', 'datadog', 'elastic', 'https'];
export const SOURCES = ['activity', 'scim'];

/** Datadog's sites: the intake host is http-intake.logs.<site>. */
export const DATADOG_SITES = [
  'datadoghq.com',
  'us3.datadoghq.com',
  'us5.datadoghq.com',
  'datadoghq.eu',
  'ap1.datadoghq.com',
  'ddog-gov.com',
];

/** The most events one request holds, and how many requests a stream sends a pass. */
export const BATCH_MAX = 500;
export const BATCHES_PER_PASS = 5;
/** Rows newer than this aren't read yet: a transaction still open may write an older one. */
export const SETTLE_MS = 30_000;
/** How long the panel keeps a stream's requests. */
export const DELIVERIES_KEEP_DAYS = 7;

const HOST = 'ansvisor';
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/;
/** A header name a token may go in; never one the request sets itself. */
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const RESERVED_HEADERS =
  /^(?:host|content-length|content-type|user-agent|connection|transfer-encoding|x-ansvisor-timestamp|x-ansvisor-signature)$/i;

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && !url.hash;
    } catch {
      return false;
    }
  }, 'https_only');

/** A stream as the panel sends it; the token only when it is new. */
export const StreamInput = z.discriminatedUnion('destination', [
  z.object({
    destination: z.literal('splunk'),
    url: httpsUrl,
    options: z.object({ index: z.string().trim().regex(SAFE_NAME).optional() }).default({}),
  }),
  z.object({
    destination: z.literal('datadog'),
    url: z.string().optional(),
    options: z.object({ site: z.enum(DATADOG_SITES) }),
  }),
  z.object({
    destination: z.literal('elastic'),
    url: httpsUrl,
    options: z.object({ dataStream: z.string().trim().regex(SAFE_NAME) }),
  }),
  z.object({
    destination: z.literal('https'),
    url: httpsUrl,
    options: z.object({
      headerName: z
        .string()
        .trim()
        .regex(HEADER_NAME)
        .refine((name) => !RESERVED_HEADERS.test(name)),
    }),
  }),
]);

export const TokenInput = z.string().trim().min(8).max(2000);
export const SourcesInput = z
  .array(z.enum(SOURCES))
  .min(1)
  .max(2)
  .transform((list) => SOURCES.filter((s) => list.includes(s)));

/** The stream's address and options as kept: Datadog's from its site. */
export function streamTarget(input) {
  if (input.destination === 'datadog') {
    return {
      destination: 'datadog',
      url: `https://http-intake.logs.${input.options.site}`,
      options: { site: input.options.site },
    };
  }
  const url = new URL(input.url);
  url.search = '';
  return {
    destination: input.destination,
    url: url.href.replace(/\/+$/, ''),
    options: Object.fromEntries(Object.entries(input.options).filter(([, v]) => v)),
  };
}

/** Where a batch is posted. A Splunk or Elastic address given with its path keeps it. */
export function postUrl(stream) {
  const base = stream.url.replace(/\/+$/, '');
  if (stream.destination === 'splunk') {
    return /\/services\/collector(?:\/event)?$/.test(base)
      ? base.replace(/\/services\/collector$/, '/services/collector/event')
      : `${base}/services/collector/event`;
  }
  if (stream.destination === 'datadog') return `${base}/api/v2/logs`;
  if (stream.destination === 'elastic') return /\/_bulk$/.test(base) ? base : `${base}/_bulk`;
  return base;
}

/** Whether the token must be given again: the place it goes changed. */
export function tokenNeeded(saved, next) {
  if (!saved) return true;
  return (
    saved.destination !== next.destination ||
    saved.url !== next.url ||
    (saved.options?.headerName ?? null) !== (next.options?.headerName ?? null)
  );
}

/** Short, safe details: { redacted: true } in place of any holding a secret or a person's details. */
function safeDetails(details) {
  const value = details && typeof details === 'object' && !Array.isArray(details) ? details : {};
  return secretIn(value) ? { redacted: true } : value;
}

/** An activity log row (00602) as an event. */
export function activityEvent(row) {
  return {
    id: row.id,
    time: new Date(row.created_at).toISOString(),
    source: 'activity',
    action: row.action,
    outcome: 'ok',
    workspace_id: row.organization_id,
    brand_id: row.brand_id ?? null,
    actor_id: row.actor_id ?? null,
    target: row.target_type ? { type: row.target_type, id: row.target_id ?? null } : null,
    details: safeDetails(row.details),
  };
}

/** A SCIM sync log row (00674) as an event: what the identity provider asked, and what was done. */
export function scimEvent(row) {
  const details = safeDetails(row.detail);
  return {
    id: row.id,
    time: new Date(row.at).toISOString(),
    source: 'scim',
    action: `scim.${row.event}`,
    outcome: row.outcome ?? 'ok',
    workspace_id: row.organization_id,
    brand_id: null,
    actor_id: null,
    target: row.user_id
      ? { type: 'user', id: row.user_id }
      : row.group_id
        ? { type: 'scim_group', id: row.group_id }
        : null,
    details: {
      ...details,
      ...(row.reason ? { reason: row.reason } : {}),
      ...(row.group_id && row.user_id ? { groupId: row.group_id } : {}),
    },
  };
}

/** The event a "Send test event" sends. */
export function testEvent(organizationId, now = new Date(), id = randomUUID()) {
  return {
    id,
    time: now.toISOString(),
    source: 'test',
    action: 'stream.test',
    outcome: 'ok',
    workspace_id: organizationId,
    brand_id: null,
    actor_id: null,
    target: null,
    details: { message: 'A test event from Ansvisor' },
  };
}

/**
 * The two logs' rows, oldest first, as at most `max` events, and each log's
 * place after them (null when none of its rows went).
 */
export function mergeRows(activityRows, scimRows, max = BATCH_MAX) {
  const all = [
    ...activityRows.map((row) => ({ at: row.created_at, row, source: 'activity' })),
    ...scimRows.map((row) => ({ at: row.at, row, source: 'scim' })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.row.id < b.row.id ? -1 : 1));
  const taken = all.slice(0, max);
  const after = { activity: null, scim: null };
  for (const item of taken) after[item.source] = { at: item.at, id: item.row.id };
  return {
    events: taken.map((item) =>
      item.source === 'activity' ? activityEvent(item.row) : scimEvent(item.row),
    ),
    after,
  };
}

const ecsOutcome = (outcome) =>
  outcome === 'ok' ? 'success' : outcome === 'failed' ? 'failure' : 'unknown';

/**
 * A batch as the destination takes it: the body, its content type and the
 * headers that carry the token.
 * @returns {{ url: string, body: string, headers: Record<string, string> }}
 */
export function buildRequest(stream, token, events, now = new Date()) {
  const url = postUrl(stream);
  if (stream.destination === 'splunk') {
    const index = stream.options?.index;
    const body = events
      .map((event) =>
        JSON.stringify({
          time: Date.parse(event.time) / 1000,
          host: HOST,
          source: HOST,
          sourcetype: `${HOST}:${event.source}`,
          ...(index ? { index } : {}),
          event,
        }),
      )
      .join('\n');
    return {
      url,
      body,
      headers: { authorization: `Splunk ${token}`, 'content-type': 'application/json' },
    };
  }
  if (stream.destination === 'datadog') {
    const body = JSON.stringify(
      events.map((event) => ({
        ddsource: HOST,
        service: HOST,
        hostname: HOST,
        ddtags: `source:${event.source},action:${event.action}`,
        date: event.time,
        message: event.action,
        ansvisor: event,
      })),
    );
    return { url, body, headers: { 'dd-api-key': token, 'content-type': 'application/json' } };
  }
  if (stream.destination === 'elastic') {
    const action = JSON.stringify({ create: { _index: stream.options?.dataStream } });
    const body = `${events
      .map(
        (event) =>
          `${action}\n${JSON.stringify({
            '@timestamp': event.time,
            message: event.action,
            event: {
              action: event.action,
              dataset: `${HOST}.${event.source}`,
              outcome: ecsOutcome(event.outcome),
            },
            ansvisor: event,
          })}`,
      )
      .join('\n')}\n`;
    return {
      url,
      body,
      headers: { authorization: `ApiKey ${token}`, 'content-type': 'application/x-ndjson' },
    };
  }
  // A JSON object a line, the token in the header named, and a signature of
  // the time and the body with the token, so a copy can't be sent again later.
  const body = events.map((event) => JSON.stringify(event)).join('\n');
  const timestamp = String(Math.floor(now.getTime() / 1000));
  return {
    url,
    body,
    headers: {
      [stream.options.headerName.toLowerCase()]: token,
      'content-type': 'application/x-ndjson',
      'x-ansvisor-timestamp': timestamp,
      'x-ansvisor-signature': signature(token, timestamp, body),
    },
  };
}

/** `sha256=` and the HMAC-SHA256 of `{timestamp}.{body}` keyed with the token, in hex. */
export function signature(token, timestamp, body) {
  return `sha256=${createHmac('sha256', token).update(`${timestamp}.${body}`).digest('hex')}`;
}

/**
 * What an answer means: null when the batch was taken, else the error code
 * the panel explains. Elastic answers 200 with "errors": true when it took
 * none or only some of the batch; that is a refusal too.
 */
export function answerError(stream, status, answer = '') {
  if (status >= 200 && status < 300) {
    if (stream.destination === 'elastic' && /"errors"\s*:\s*true/.test(answer)) return 'rejected';
    return null;
  }
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 404) return 'not_found';
  if (status === 413) return 'too_large';
  if (status === 429) return 'rate_limited';
  if (status >= 300 && status < 400) return 'redirect';
  if (status >= 500) return 'server_error';
  return 'rejected';
}

/** A thrown error's code: safe-post's (timeout, unreachable, blocked, invalid_url) or 'failed'. */
export function thrownError(err) {
  const code = err?.code;
  return typeof code === 'string' && /^[a-z_]{1,40}$/.test(code) ? code : 'failed';
}

/** Minutes to wait after `failures` failed requests in a row: 1, 2, 4… at most 60. */
export function backoffMinutes(failures) {
  if (failures <= 0) return 0;
  return Math.min(60, 2 ** Math.min(failures - 1, 6));
}

/** The token's last four characters, as the panel shows it. */
export function last4(token) {
  return String(token).slice(-4);
}
