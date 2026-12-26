/**
 * An access log's lines as requests, read in the browser for the free AI bot
 * log checker (#3837). The rules are the server's for an uploaded log
 * (server/src/lib/bot-log-formats.js readUploadBody): the combined and common
 * log formats, IIS W3C extended logs, Caddy JSON and JSON lines, which may mix.
 * bot-logs.test.ts reads the same files with both, so they count alike.
 *
 * A visitor's IP address is never taken out of the line.
 */

export interface LogRequest {
  /** Undefined in a line that doesn't say it (the common log format). */
  userAgent?: string;
  /** A full address or a path. */
  url?: string;
  /** Null when the line has none, or something that isn't one. */
  status: number | null;
  /** Milliseconds since the epoch; undefined when it can't be read. */
  at?: number;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
const time = (value: string | number) => {
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? undefined : ms;
};
const statusOf = (value: unknown) => {
  const status = Number(value);
  return Number.isInteger(status) && status >= 100 && status < 600 ? status : null;
};

/** RFC 3339, or seconds, milliseconds or nanoseconds since the epoch, told apart by size. */
function jsonTime(value: unknown) {
  if (typeof value === 'string' && !/^\d+$/.test(value)) return time(value);
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return time(n > 1e15 ? n / 1e6 : n > 1e12 ? n : n * 1000);
}

function documentedRequest(line: Json): LogRequest {
  const host = text(line.host);
  const path = text(line.path);
  return {
    userAgent: text(line.user_agent ?? line.userAgent),
    url: text(line.url) ?? (host ? `https://${host}${path ?? '/'}` : path),
    status: statusOf(line.status),
    at: jsonTime(line.time ?? line.timestamp),
  };
}

function caddyRequest(line: Json, request: Json): LogRequest {
  const agent = isObject(request.headers) ? request.headers['User-Agent'] : undefined;
  const { ts } = line;
  const seconds =
    ts === null || ts === undefined || ts === '' || typeof ts === 'boolean' ? NaN : Number(ts);
  return {
    userAgent: text(Array.isArray(agent) ? agent[0] : agent),
    url: text(request.uri) ?? (text(request.host) ? '/' : undefined),
    status: statusOf(line.status),
    at: Number.isFinite(seconds)
      ? time(seconds * 1000)
      : typeof ts === 'string'
        ? time(ts)
        : undefined,
  };
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** "10/Oct/2026:13:55:36 +0000" */
function accessLogTime(value: string) {
  const m = /^(\d{2})\/([A-Z][a-z]{2})\/(\d{4}):(\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/.exec(
    value,
  );
  const month = m ? MONTHS.indexOf(m[2]) + 1 : 0;
  if (!m || !month) return undefined;
  return time(`${m[3]}-${String(month).padStart(2, '0')}-${m[1]}T${m[4]}${m[5]}:${m[6]}`);
}

/** ip - user [time] "METHOD path PROTO" status bytes, and in the combined format "referer" "user agent" */
const ACCESS_LINE =
  /^\S+ \S+ \S+ \[([^\]]+)\] "(?:[A-Z]+ )?(\S+)(?: [^"]*)?" (\d{3}) \S+(?: "[^"]*" "([^"]*)")?/;

function accessLogRequest(line: string): LogRequest | null {
  const m = ACCESS_LINE.exec(line);
  return m && { userAgent: m[4], url: m[2], status: statusOf(m[3]), at: accessLogTime(m[1]) };
}

/** An IIS line, by the columns the last `#Fields:` line named. */
function iisRequest(line: string, fields: string[]): LogRequest | null {
  const columns = line.split(/\s+/);
  if (columns.length !== fields.length) return null;
  const get = (name: string) => {
    const value = columns[fields.indexOf(name)];
    return value === '-' ? undefined : value;
  };
  const date = get('date');
  const clock = get('time');
  const dated =
    date &&
    clock &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    /^\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(clock);
  return {
    userAgent: get('cs(User-Agent)')?.replace(/\+/g, ' '),
    // The query is left out of a page's address anyway.
    url: get('cs-uri-stem') ?? (get('cs-host') ? '/' : undefined),
    status: statusOf(get('sc-status')),
    at: dated ? time(`${date}T${clock}Z`) : undefined,
  };
}

/** Reads a log's lines in order: null for one in no format it knows, or a comment. */
export function createLineReader(): (line: string) => LogRequest | null {
  let fields: string[] | null = null;
  return (line) => {
    if (line.startsWith('#')) {
      if (line.startsWith('#Fields:')) {
        const named = line.slice('#Fields:'.length).trim().split(/\s+/).filter(Boolean);
        fields = named.length > 0 ? named : null;
      }
      return null;
    }
    if (line.startsWith('{')) {
      try {
        const parsed: unknown = JSON.parse(line);
        if (!isObject(parsed)) return null;
        return isObject(parsed.request)
          ? caddyRequest(parsed, parsed.request)
          : documentedRequest(parsed);
      } catch {
        return null;
      }
    }
    return (fields && iisRequest(line, fields)) ?? accessLogRequest(line);
  };
}
