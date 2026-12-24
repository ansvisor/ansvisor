/**
 * Settings › Activity log › Stream to your SIEM (00681, #3488): what the
 * panel, its actions and the activity log share. A plain module: the
 * actions file ('use server') exports async functions only.
 *
 * The API sends (server/src/lib/log-stream-worker.js) and checks the same
 * rules (server/src/lib/log-stream.js StreamInput); these are the form's.
 */

export const LOG_STREAM_DESTINATIONS = ['splunk', 'datadog', 'elastic', 'https'] as const;
export type LogStreamDestination = (typeof LOG_STREAM_DESTINATIONS)[number];

/** The destinations' own names; the HTTPS endpoint's is translated. */
export const LOG_STREAM_NAMES = {
  splunk: 'Splunk',
  datadog: 'Datadog',
  elastic: 'Elastic',
} as const;

export const LOG_STREAM_SOURCES = ['activity', 'scim'] as const;
export type LogStreamSource = (typeof LOG_STREAM_SOURCES)[number];

/** Datadog's sites, with the name Datadog gives each. */
export const DATADOG_SITES = [
  { value: 'datadoghq.com', label: 'US1' },
  { value: 'us3.datadoghq.com', label: 'US3' },
  { value: 'us5.datadoghq.com', label: 'US5' },
  { value: 'datadoghq.eu', label: 'EU' },
  { value: 'ap1.datadoghq.com', label: 'AP1' },
  { value: 'ddog-gov.com', label: 'US1-FED' },
] as const;
export type DatadogSite = (typeof DATADOG_SITES)[number]['value'];

export type LogStreamStatus = 'streaming' | 'retrying' | 'paused';

/** Why a request, a save or a test didn't go; each has its sentence in the panel. */
export const LOG_STREAM_ERRORS = [
  'unauthorized',
  'not_found',
  'too_large',
  'rate_limited',
  'redirect',
  'server_error',
  'rejected',
  'timeout',
  'unreachable',
  'blocked',
  'invalid_url',
  'token_required',
  'token_unreadable',
  'not_configured',
  'failed',
] as const;
export type LogStreamError = (typeof LOG_STREAM_ERRORS)[number];

export const logStreamErrorOf = (code: unknown): LogStreamError =>
  typeof code === 'string' && (LOG_STREAM_ERRORS as readonly string[]).includes(code)
    ? (code as LogStreamError)
    : 'failed';

export interface LogStreamOptions {
  /** Splunk: the index, when not the token's default. */
  index?: string;
  /** Datadog: the site. */
  site?: DatadogSite;
  /** Elastic: the data stream. */
  dataStream?: string;
  /** HTTPS: the header the token goes in. */
  headerName?: string;
}

/** The stream as the form edits it; the token only when typed. */
export interface LogStreamInput {
  destination: LogStreamDestination;
  url: string;
  options: LogStreamOptions;
  sources: LogStreamSource[];
  token?: string;
}

export interface LogStreamDelivery {
  at: string;
  kind: 'batch' | 'test';
  events: number;
  ok: boolean;
  httpStatus: number | null;
  error: LogStreamError | null;
  durationMs: number | null;
}

/** The panel's read: never the token, only its last four characters. */
export interface LogStreamView {
  destination: LogStreamDestination;
  url: string;
  options: LogStreamOptions;
  sources: LogStreamSource[];
  status: LogStreamStatus;
  tokenLast4: string;
  tokenSetAt: string;
  tokenSetBy: string | null;
  failures: number;
  failingSince: string | null;
  lastError: LogStreamError | null;
  lastErrorStatus: number | null;
  lastSuccessAt: string | null;
  nextAttemptAt: string;
  createdAt: string;
  /** Events not yet sent, counted up to LOG_STREAM_WAITING_CAP. */
  waiting: number;
  /** Batches delivered in the last 24 hours, and their events. */
  sent24h: { events: number; batches: number };
  deliveries: LogStreamDelivery[];
}

export const LOG_STREAM_WAITING_CAP = 10_000;
export const LOG_STREAM_DELIVERIES_SHOWN = 10;

/** The form's defaults for a destination. */
export function logStreamDefaults(destination: LogStreamDestination): LogStreamOptions {
  if (destination === 'datadog') return { site: 'datadoghq.com' };
  if (destination === 'elastic') return { dataStream: 'logs-ansvisor-default' };
  if (destination === 'https') return { headerName: 'Authorization' };
  return {};
}

/** An https address without credentials: what the API takes. */
export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Where the stream sends, shown on one line: host (and port), with the index or data stream. */
export function logStreamPlace(view: Pick<LogStreamView, 'destination' | 'url' | 'options'>) {
  let host = view.url;
  try {
    const url = new URL(view.url);
    host = `${url.host}${url.pathname === '/' ? '' : url.pathname}`;
  } catch {
    // Shown as kept.
  }
  if (view.destination === 'datadog') return view.options.site ?? host;
  if (view.destination === 'splunk' && view.options.index) return `${host} · ${view.options.index}`;
  if (view.destination === 'elastic' && view.options.dataStream) {
    return `${host} · ${view.options.dataStream}`;
  }
  return host;
}

const SAMPLE_EVENT =
  '{"id":"7c1e…","time":"2026-12-23T14:02:11Z","source":"activity","action":"team.role_changed","workspace_id":"…","actor_id":"…","target":{"type":"member","id":"…"},"details":{"role":"manager"}}';

/** What a batch looks like, for the form's preview: the request line, its headers, its body. */
export const LOG_STREAM_SAMPLES: Record<LogStreamDestination, string> = {
  splunk: `POST {url}/services/collector/event
Authorization: Splunk ••••

{"time":1798034531,"source":"ansvisor","sourcetype":"ansvisor:activity","event":${SAMPLE_EVENT}}
{"time":1798034540,"source":"ansvisor","sourcetype":"ansvisor:scim","event":{…}}`,
  datadog: `POST https://http-intake.logs.{site}/api/v2/logs
DD-API-KEY: ••••

[{"ddsource":"ansvisor","service":"ansvisor","ddtags":"source:activity,action:team.role_changed","message":"team.role_changed","ansvisor":${SAMPLE_EVENT}}, …]`,
  elastic: `POST {url}/_bulk
Authorization: ApiKey ••••
Content-Type: application/x-ndjson

{"create":{"_index":"{dataStream}"}}
{"@timestamp":"2026-12-23T14:02:11Z","event":{"action":"team.role_changed","dataset":"ansvisor.activity","outcome":"success"},"ansvisor":${SAMPLE_EVENT}}`,
  https: `POST {url}
{headerName}: ••••
X-Ansvisor-Timestamp: 1798034531
X-Ansvisor-Signature: sha256=HMAC-SHA256(token, "{timestamp}.{body}")
Content-Type: application/x-ndjson

${SAMPLE_EVENT}
{"id":"0d93…","source":"scim","action":"scim.user_deactivated", …}`,
};
