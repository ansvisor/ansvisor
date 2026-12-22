/**
 * Writing a file to a customer's Amazon S3 bucket (warehouse exports, 00645)
 * without a key of theirs: our own AWS identity (WAREHOUSE_EXPORT_AWS_*)
 * takes the role the customer made for us (sts:AssumeRole, with the
 * workspace's External ID), and puts the file with the role's short-lived
 * credentials. The role's policy lets it add files under one folder only.
 *
 * Plain HTTPS with AWS Signature Version 4 (node:crypto), no SDK: two calls,
 * AssumeRole and PutObject, are all it needs.
 */

import { createHash, createHmac } from 'node:crypto';

const STS_URL = 'https://sts.amazonaws.com/';
const STS_REGION = 'us-east-1';
/** The shortest a role session can last; credentials are kept a little less. */
const SESSION_SECONDS = 900;
const KEEP_MS = 10 * 60_000;
const TIMEOUT_MS = 60_000;

const sha256hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** URI-encode as SigV4 wants: everything but A–Z a–z 0–9 - _ . ~ */
export const encodeRfc3986 = (value) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** An object key as a URL path: each segment encoded, the slashes kept. */
export const keyPath = (key) => key.split('/').map(encodeRfc3986).join('/');

/**
 * Sign a request (AWS Signature Version 4). Returns the headers to send,
 * `authorization` included, without `host` (fetch sets it from the URL).
 *
 * @param {{
 *   method: string, url: string, headers?: Record<string, string>,
 *   body?: string | Buffer, service: string, region: string,
 *   credentials: { accessKeyId: string, secretAccessKey: string, sessionToken?: string },
 *   now?: Date, payloadHeader?: boolean,
 * }} req `payloadHeader` adds x-amz-content-sha256, which S3 requires
 */
export function signV4({
  method,
  url,
  headers = {},
  body = '',
  service,
  region,
  credentials,
  now = new Date(),
  payloadHeader = false,
}) {
  const u = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256hex(body);

  const all = {};
  for (const [name, value] of Object.entries(headers)) all[name.toLowerCase()] = String(value);
  all.host = u.host;
  all['x-amz-date'] = amzDate;
  if (payloadHeader) all['x-amz-content-sha256'] = payloadHash;
  if (credentials.sessionToken) all['x-amz-security-token'] = credentials.sessionToken;

  const names = Object.keys(all).sort();
  const canonicalHeaders = names
    .map((n) => `${n}:${all[n].trim().replace(/\s+/g, ' ')}\n`)
    .join('');
  const signedHeaders = names.join(';');
  const canonicalQuery = [...u.searchParams]
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)])
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonicalRequest = [
    method,
    u.pathname || '/',
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${credentials.secretAccessKey}`, dateStamp);
  const kSigning = hmac(hmac(hmac(kDate, region), service), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  delete all.host;
  all.authorization = `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return all;
}

/** A tag's text in an AWS XML answer, or null. */
export const xmlTag = (xml, tag) => {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(String(xml ?? ''));
  return m ? m[1].trim() : null;
};

/** A failure with a short code the panel explains (warehouse-export.js ERROR_CODES). */
export class BucketError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

/** Our own AWS identity, from the API server's environment; null when not set up. */
export function ownAwsCredentials(env = process.env) {
  const accessKeyId = env.WAREHOUSE_EXPORT_AWS_ACCESS_KEY_ID;
  const secretAccessKey = env.WAREHOUSE_EXPORT_AWS_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) return null;
  return { accessKeyId, secretAccessKey };
}

const sessions = new Map();

/** Forget the kept role sessions (tests). */
export const clearS3Sessions = () => sessions.clear();

/**
 * The role's short-lived credentials, kept for ten minutes per role and
 * External ID.
 */
export async function assumeRole(
  { roleArn, externalId },
  { fetchImpl = fetch, env = process.env, now = new Date() } = {},
) {
  const own = ownAwsCredentials(env);
  if (!own) throw new BucketError('not_configured');
  const cacheKey = `${roleArn}|${externalId}`;
  const kept = sessions.get(cacheKey);
  if (kept && kept.until > now.getTime()) return kept.credentials;

  const body = new URLSearchParams({
    Action: 'AssumeRole',
    Version: '2011-06-15',
    RoleArn: roleArn,
    RoleSessionName: 'ansvisor-export',
    ExternalId: externalId,
    DurationSeconds: String(SESSION_SECONDS),
  }).toString();
  const headers = signV4({
    method: 'POST',
    url: STS_URL,
    headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
    body,
    service: 'sts',
    region: STS_REGION,
    credentials: own,
    now,
  });
  let res;
  try {
    res = await fetchImpl(STS_URL, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new BucketError('unreachable', err?.message);
  }
  const text = await res.text();
  if (!res.ok) {
    const code = xmlTag(text, 'Code');
    // Our own identity refused (a wrong or removed key) is ours to fix.
    if (code === 'InvalidClientTokenId' || code === 'SignatureDoesNotMatch') {
      throw new BucketError('server_credentials', code);
    }
    throw new BucketError('role_denied', code ?? String(res.status));
  }
  const credentials = {
    accessKeyId: xmlTag(text, 'AccessKeyId'),
    secretAccessKey: xmlTag(text, 'SecretAccessKey'),
    sessionToken: xmlTag(text, 'SessionToken'),
  };
  if (!credentials.accessKeyId || !credentials.secretAccessKey) {
    throw new BucketError('role_denied', 'no credentials');
  }
  sessions.set(cacheKey, { credentials, until: now.getTime() + KEEP_MS });
  return credentials;
}

/** The object's URL: virtual-hosted, or path-style for a bucket with dots (TLS). */
export function s3ObjectUrl(bucket, region, key) {
  return bucket.includes('.')
    ? `https://s3.${region}.amazonaws.com/${bucket}/${keyPath(key)}`
    : `https://${bucket}.s3.${region}.amazonaws.com/${keyPath(key)}`;
}

/**
 * Put one file in the bucket.
 *
 * @param {{ bucket: string, region: string, roleArn: string, externalId: string }} conn
 * @param {string} key
 * @param {Buffer} body
 * @param {string} contentType
 */
export async function putS3Object(conn, key, body, contentType, deps = {}) {
  const { fetchImpl = fetch, now = new Date() } = deps;
  const credentials = await assumeRole(conn, deps);
  const url = s3ObjectUrl(conn.bucket, conn.region, key);
  const headers = signV4({
    method: 'PUT',
    url,
    headers: { 'content-type': contentType, 'content-length': String(body.length) },
    body,
    service: 's3',
    region: conn.region,
    credentials,
    now,
    payloadHeader: true,
  });
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'PUT',
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new BucketError('unreachable', err?.message);
  }
  if (res.ok) return;
  const code = xmlTag(await res.text(), 'Code');
  if (code === 'NoSuchBucket') throw new BucketError('bucket_not_found', code);
  if (
    res.status === 301 ||
    code === 'PermanentRedirect' ||
    code === 'AuthorizationHeaderMalformed' ||
    code === 'IllegalLocationConstraintException'
  ) {
    throw new BucketError('wrong_region', code ?? String(res.status));
  }
  if (res.status === 403) throw new BucketError('write_denied', code ?? '403');
  throw new BucketError('write_failed', code ?? String(res.status));
}
