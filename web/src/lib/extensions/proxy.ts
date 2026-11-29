import { createHash, createHmac, randomBytes } from 'node:crypto';

/**
 * The pieces of the extension service proxy (app/api/x/[...path]/route.ts)
 * that need no request: its configuration, the identity it sends, the
 * request signature and the headers it lets through. Server code only.
 */

/** Where extension backends are reached, and the secret requests to them are signed with. */
export interface ExtensionServiceConfig {
  url: string;
  secret: string;
}

/**
 * EXTENSIONS_SERVICE_URL and EXTENSIONS_SERVICE_SECRET, or null unless both
 * are set and the address is http(s): then the proxy answers 404.
 */
export function extensionServiceConfig(): ExtensionServiceConfig | null {
  const url = (process.env.EXTENSIONS_SERVICE_URL ?? '').trim().replace(/\/+$/, '');
  const secret = process.env.EXTENSIONS_SERVICE_SECRET ?? '';
  if (!/^https?:\/\/[^/]/.test(url) || secret.length < 16) return null;
  return { url, secret };
}

/** A call gives up once the service hasn't started answering in this long (504). */
export const EXTENSION_PROXY_TIMEOUT_MS = 15_000;

/** The largest request body forwarded (413 beyond it). */
export const EXTENSION_PROXY_MAX_BODY_BYTES = 1_000_000;

/** The only request headers forwarded: never a cookie, an authorization or a token. */
export const FORWARDED_REQUEST_HEADERS: readonly string[] = [
  'accept',
  'accept-language',
  'content-type',
  'if-match',
  'if-none-match',
];

/** The only response headers passed back: never a cookie. */
export const FORWARDED_RESPONSE_HEADERS: readonly string[] = [
  'content-type',
  'etag',
  'last-modified',
];

/** Who a call is made for, as the proxy read it on the server. */
export interface ExtensionIdentity {
  userId: string;
  organizationId: string;
  role: string;
  plan: string;
  /** The brands the person may use, by id. */
  brandIds: readonly string[];
}

/** The signed identity headers, in the sequence they enter the signature. */
export function identityHeaders(identity: ExtensionIdentity): [string, string][] {
  return [
    ['x-ansvisor-user-id', identity.userId],
    ['x-ansvisor-org-id', identity.organizationId],
    ['x-ansvisor-role', identity.role],
    ['x-ansvisor-plan', identity.plan],
    ['x-ansvisor-brand-ids', [...identity.brandIds].sort().join(',')],
  ];
}

/** The hex SHA-256 of a body; the empty body's for none. */
export function bodyHash(body: Uint8Array | null): string {
  return createHash('sha256')
    .update(body ?? new Uint8Array())
    .digest('hex');
}

/** The bytes of a request's nonce: 16, sent as 32 lower-case hex characters. */
export const EXTENSION_NONCE_BYTES = 16;

/**
 * A new nonce for one request (x-ansvisor-nonce): random, hex. Signed with
 * the request, so the service can refuse a request it has seen before
 * within the timestamp's window.
 */
export function requestNonce(): string {
  return randomBytes(EXTENSION_NONCE_BYTES).toString('hex');
}

/**
 * The string a request's signature covers, one part per line: the method,
 * the path with its query, the timestamp (Unix seconds), the nonce, the
 * body's hash and each identity header as `name:value`. The service rebuilds
 * it from what it received and compares (and refuses an old timestamp or a
 * nonce it has seen).
 */
export function canonicalRequest(parts: {
  method: string;
  pathWithQuery: string;
  timestamp: string;
  nonce: string;
  bodySha256: string;
  identity: [string, string][];
}): string {
  return [
    parts.method.toUpperCase(),
    parts.pathWithQuery,
    parts.timestamp,
    parts.nonce,
    parts.bodySha256,
    ...parts.identity.map(([name, value]) => `${name}:${value}`),
  ].join('\n');
}

/** `v1=` and the hex HMAC-SHA256 of the canonical request under the secret. */
export function signRequest(secret: string, canonical: string): string {
  return `v1=${createHmac('sha256', secret).update(canonical).digest('hex')}`;
}

/**
 * The upstream path for the proxied segments, each encoded again; null for
 * a segment that would leave the path (empty, `.` or `..`, or holding a
 * slash or backslash once decoded).
 */
export function upstreamPath(segments: readonly string[]): string | null {
  if (segments.length === 0) return null;
  for (const s of segments) {
    if (!s || s === '.' || s === '..' || /[/\\]/.test(s)) return null;
  }
  return `/${segments.map(encodeURIComponent).join('/')}`;
}

/**
 * A request body, read up to the limit: null when it is larger (stopped
 * reading there), else its bytes.
 */
export async function readLimitedBody(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}
