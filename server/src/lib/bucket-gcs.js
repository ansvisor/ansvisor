/**
 * Writing a file to a customer's Google Cloud Storage bucket (warehouse
 * exports, 00645) without a key of theirs: our own service account
 * (WAREHOUSE_EXPORT_GCS_KEY, its JSON key) signs in with a signed JWT, and
 * the customer gave it Storage Object Creator on their bucket: it may add
 * files, never read, replace or delete them. So every upload asks for a new
 * file only (ifGenerationMatch=0): a file already there answers 412.
 *
 * Plain HTTPS (node:crypto for the RS256 signature), no SDK.
 */

import { createSign } from 'node:crypto';
import { BucketError } from './bucket-s3.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/devstorage.read_write';
const TOKEN_SECONDS = 3600;
/** A token is used until five minutes before it ends. */
const TOKEN_MARGIN_MS = 5 * 60_000;
const TIMEOUT_MS = 60_000;

const b64url = (value) => Buffer.from(value).toString('base64url');

/**
 * Our service account's key, from the API server's environment: the JSON
 * key file as is, or base64 of it. Null when not set up or not a key.
 */
export function ownGcsKey(env = process.env) {
  const raw = env.WAREHOUSE_EXPORT_GCS_KEY;
  if (!raw) return null;
  for (const text of [raw, Buffer.from(raw, 'base64').toString('utf8')]) {
    try {
      const key = JSON.parse(text);
      if (typeof key?.client_email === 'string' && typeof key?.private_key === 'string') {
        return {
          clientEmail: key.client_email,
          privateKey: key.private_key,
          projectId: typeof key.project_id === 'string' ? key.project_id : null,
        };
      }
    } catch {
      // Not this form; try the other.
    }
  }
  return null;
}

/** The signed JWT our service account trades for a token (Cloud Storage's scope, or another). */
export function serviceAccountJwt(key, now = new Date(), scope = SCOPE) {
  const iat = Math.floor(now.getTime() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: key.clientEmail,
      scope,
      aud: TOKEN_URL,
      iat,
      exp: iat + TOKEN_SECONDS,
    }),
  );
  const signature = createSign('RSA-SHA256')
    .update(`${head}.${claims}`)
    .sign(key.privateKey)
    .toString('base64url');
  return `${head}.${claims}.${signature}`;
}

/** The kept tokens, by scope. */
const kept = new Map();

/** Forget the kept tokens (tests, and a 401). */
export const clearGcsToken = () => {
  kept.clear();
};

/**
 * An access token for our service account with one scope (Cloud Storage's
 * by default; BigQuery's for warehouse-bigquery.js), kept until near its end.
 */
export async function gcsToken({
  fetchImpl = fetch,
  env = process.env,
  now = new Date(),
  scope = SCOPE,
} = {}) {
  const key = ownGcsKey(env);
  if (!key) throw new BucketError('not_configured');
  const held = kept.get(scope);
  if (held && held.email === key.clientEmail && held.until > now.getTime()) return held.token;
  let res;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: serviceAccountJwt(key, now, scope),
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new BucketError('unreachable', err?.message);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body.access_token !== 'string') {
    throw new BucketError('server_credentials', body.error ?? String(res.status));
  }
  const seconds = Number(body.expires_in) || TOKEN_SECONDS;
  kept.set(scope, {
    email: key.clientEmail,
    token: body.access_token,
    until: now.getTime() + seconds * 1000 - TOKEN_MARGIN_MS,
  });
  return body.access_token;
}

/** The upload URL of a new file (never one that replaces a file). */
export const gcsUploadUrl = (bucket, key) =>
  `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o` +
  `?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(key)}`;

/**
 * Add one file to the bucket.
 *
 * @param {{ bucket: string }} conn
 * @param {string} key
 * @param {Buffer} body
 * @param {string} contentType
 */
export async function putGcsObject(conn, key, body, contentType, deps = {}) {
  const { fetchImpl = fetch } = deps;
  const token = await gcsToken(deps);
  let res;
  try {
    res = await fetchImpl(gcsUploadUrl(conn.bucket, key), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': contentType,
        'content-length': String(body.length),
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new BucketError('unreachable', err?.message);
  }
  if (res.ok) return;
  const detail = String(res.status);
  if (res.status === 412) throw new BucketError('already_exists', detail);
  if (res.status === 404) throw new BucketError('bucket_not_found', detail);
  if (res.status === 401) {
    clearGcsToken();
    throw new BucketError('server_credentials', detail);
  }
  if (res.status === 403) throw new BucketError('write_denied', detail);
  throw new BucketError('write_failed', detail);
}

/** The ownership check's file: no names, nothing of any workspace's data. */
const PROBE_BODY = Buffer.from('{"ansvisor":"ownership_check"}\n', 'utf8');

/**
 * Check our service account may write only in the workspace's own folder
 * (warehouse-export.js workspaceFolderOf): a file in another workspace's
 * folder (`probeKey`) must be refused. Taken, or already there (a
 * precondition is checked after the permission), the bucket is not limited
 * to this workspace: 'bucket_not_verified'. Errors of the bucket itself
 * (not found, our sign-in, unreachable) are thrown as they are.
 */
export async function checkGcsOwnership(conn, probeKey, deps = {}) {
  try {
    await putGcsObject(conn, probeKey, PROBE_BODY, 'application/json', deps);
  } catch (err) {
    if (err?.code === 'write_denied') return;
    if (err?.code !== 'already_exists') throw err;
  }
  throw new BucketError('bucket_not_verified');
}
