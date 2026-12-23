import { createSign } from 'node:crypto';

/**
 * Reading a workspace's Google directory (#3701), read only. A super admin
 * gives Ansvisor's own service account (GOOGLE_WORKSPACE_SYNC_KEY, its JSON
 * key) a custom admin role with Users › Read and Groups › Read, so the
 * account reads the Admin SDK Directory API as itself: no domain-wide
 * delegation, nobody impersonated, no key of the workspace's. Taking the
 * role away in Google ends it at once.
 *
 * Only the two read-only scopes are ever asked for. Plain HTTPS
 * (node:crypto for the RS256 signature), no SDK, as server/src/lib/bucket-gcs.js.
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://admin.googleapis.com/admin/directory/v1';
export const GOOGLE_DIRECTORY_SCOPES = [
  'https://www.googleapis.com/auth/admin.directory.user.readonly',
  'https://www.googleapis.com/auth/admin.directory.group.readonly',
] as const;
const TOKEN_SECONDS = 3600;
/** A token is used until five minutes before it ends. */
const TOKEN_MARGIN_MS = 5 * 60_000;
const TIMEOUT_MS = 30_000;
/** The most pages one list reads (200 a page: 20,000 groups or members). */
const MAX_PAGES = 100;

/** Why a read failed, as a code the sync log and the page can say. */
export type DirectoryErrorCode =
  | 'not_configured'
  | 'not_authorized'
  | 'not_found'
  | 'rate_limited'
  | 'unreachable'
  | 'no_sso'
  | 'too_many'
  | 'failed';

export class DirectoryError extends Error {
  constructor(
    readonly code: DirectoryErrorCode,
    detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'DirectoryError';
  }
}

export const CUSTOMER_ID_RE = /^[A-Za-z0-9]{5,20}$/;
/** Google's ids for groups and users: digits and letters. */
const GOOGLE_ID_RE = /^[A-Za-z0-9]{1,64}$/;

export interface ServiceAccountKey {
  clientEmail: string;
  privateKey: string;
}

/**
 * Our service account's key, from the environment: the JSON key file as
 * is, or base64 of it. Null when not set up or not a key.
 */
export function googleSyncKey(env: NodeJS.ProcessEnv = process.env): ServiceAccountKey | null {
  const raw = env.GOOGLE_WORKSPACE_SYNC_KEY;
  if (!raw) return null;
  for (const text of [raw, Buffer.from(raw, 'base64').toString('utf8')]) {
    try {
      const key = JSON.parse(text) as { client_email?: unknown; private_key?: unknown };
      if (typeof key?.client_email === 'string' && typeof key?.private_key === 'string') {
        return { clientEmail: key.client_email, privateKey: key.private_key };
      }
    } catch {
      // Not this form; try the other.
    }
  }
  return null;
}

/** The service account an Admin gives the role to, for the setup screen. Never the key. */
export function googleServiceAccountEmail(env: NodeJS.ProcessEnv = process.env): string | null {
  return googleSyncKey(env)?.clientEmail ?? null;
}

const b64url = (value: string) => Buffer.from(value).toString('base64url');

/** The signed JWT our service account trades for a token: the read-only scopes, no subject. */
export function serviceAccountJwt(key: ServiceAccountKey, now = new Date()): string {
  const iat = Math.floor(now.getTime() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: key.clientEmail,
      scope: GOOGLE_DIRECTORY_SCOPES.join(' '),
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

export interface DirectoryDeps {
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
}

let kept: { email: string; token: string; until: number } | null = null;

/** Forget the kept token (tests, and after Google refuses it). */
export const clearGoogleToken = () => {
  kept = null;
};

async function accessToken(deps: DirectoryDeps): Promise<string> {
  const { fetchImpl = fetch, env = process.env, now = () => new Date() } = deps;
  const key = googleSyncKey(env);
  if (!key) throw new DirectoryError('not_configured');
  const at = now();
  if (kept && kept.email === key.clientEmail && kept.until > at.getTime()) return kept.token;
  let res: Response;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: serviceAccountJwt(key, at),
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new DirectoryError('unreachable', err instanceof Error ? err.message : undefined);
  }
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: unknown;
    expires_in?: unknown;
  };
  if (!res.ok || typeof body.access_token !== 'string') {
    // Our own key was refused: not something the workspace can fix.
    throw new DirectoryError('not_configured', String(res.status));
  }
  const seconds = Number(body.expires_in) || TOKEN_SECONDS;
  kept = {
    email: key.clientEmail,
    token: body.access_token,
    until: at.getTime() + seconds * 1000 - TOKEN_MARGIN_MS,
  };
  return kept.token;
}

/** One GET to the Directory API, its JSON, or a DirectoryError. */
async function get<T>(path: string, deps: DirectoryDeps): Promise<T> {
  const { fetchImpl = fetch } = deps;
  const token = await accessToken(deps);
  let res: Response;
  try {
    res = await fetchImpl(`${API}${path}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new DirectoryError('unreachable', err instanceof Error ? err.message : undefined);
  }
  if (res.ok) return (await res.json()) as T;
  const status = String(res.status);
  if (res.status === 401) {
    clearGoogleToken();
    throw new DirectoryError('not_authorized', status);
  }
  if (res.status === 403) {
    // Google says "rate limit" with 403 too; the reason tells them apart.
    const reason = await res
      .json()
      .then(
        (b: { error?: { errors?: { reason?: string }[] } }) => b?.error?.errors?.[0]?.reason ?? '',
      )
      .catch(() => '');
    if (/ratelimit|quota/i.test(reason)) throw new DirectoryError('rate_limited', reason);
    throw new DirectoryError('not_authorized', status);
  }
  if (res.status === 404) throw new DirectoryError('not_found', status);
  if (res.status === 429) throw new DirectoryError('rate_limited', status);
  throw new DirectoryError('failed', status);
}

/** Every page of a list, up to MAX_PAGES. */
async function allPages<T>(
  path: (pageToken: string | null) => string,
  items: (page: Record<string, unknown>) => T[] | undefined,
  deps: DirectoryDeps,
): Promise<T[]> {
  const out: T[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body: Record<string, unknown> = await get(path(pageToken), deps);
    out.push(...(items(body) ?? []));
    pageToken = typeof body.nextPageToken === 'string' ? body.nextPageToken : null;
    if (!pageToken) return out;
  }
  throw new DirectoryError('failed', 'too many pages');
}

export interface GoogleGroup {
  id: string;
  email: string;
  name: string;
  /** Direct members, as Google counts them. */
  members: number;
}

/** The workspace's groups, for an Admin to pick from. */
export async function listGoogleGroups(
  customerId: string,
  deps: DirectoryDeps = {},
): Promise<GoogleGroup[]> {
  if (!CUSTOMER_ID_RE.test(customerId)) throw new DirectoryError('not_found', 'customer id');
  const groups = await allPages(
    (pageToken) =>
      `/groups?${new URLSearchParams({
        customer: customerId,
        maxResults: '200',
        fields: 'groups(id,email,name,directMembersCount),nextPageToken',
        ...(pageToken && { pageToken }),
      })}`,
    (page) =>
      page.groups as
        | { id?: string; email?: string; name?: string; directMembersCount?: string }[]
        | undefined,
    deps,
  );
  return groups
    .filter((g): g is { id: string; email: string; name?: string; directMembersCount?: string } =>
      Boolean(g.id && g.email && GOOGLE_ID_RE.test(g.id)),
    )
    .map((g) => ({
      id: g.id,
      email: g.email.toLowerCase(),
      name: (g.name || g.email).slice(0, 256),
      members: Number(g.directMembersCount) || 0,
    }));
}

export interface GoogleGroupMember {
  /** Google's user id. */
  id: string;
  email: string;
}

/** A group's people, through its sub-groups too. Only users, never groups or outsiders. */
export async function listGoogleGroupMembers(
  groupId: string,
  deps: DirectoryDeps = {},
): Promise<GoogleGroupMember[]> {
  if (!GOOGLE_ID_RE.test(groupId)) throw new DirectoryError('not_found', 'group id');
  const members = await allPages(
    (pageToken) =>
      `/groups/${encodeURIComponent(groupId)}/members?${new URLSearchParams({
        includeDerivedMembership: 'true',
        maxResults: '200',
        fields: 'members(id,email,type),nextPageToken',
        ...(pageToken && { pageToken }),
      })}`,
    (page) => page.members as { id?: string; email?: string; type?: string }[] | undefined,
    deps,
  );
  const seen = new Map<string, GoogleGroupMember>();
  for (const m of members) {
    if (m.type !== 'USER' || !m.id || !m.email || !GOOGLE_ID_RE.test(m.id)) continue;
    seen.set(m.id, { id: m.id, email: m.email.toLowerCase() });
  }
  return [...seen.values()];
}

export interface GoogleUser {
  id: string;
  email: string;
  givenName: string | null;
  familyName: string | null;
  /** Suspended or archived in Google: no Ansvisor access. */
  active: boolean;
}

/** One person, or null when Google no longer has them (deleted). */
export async function getGoogleUser(
  userId: string,
  deps: DirectoryDeps = {},
): Promise<GoogleUser | null> {
  if (!GOOGLE_ID_RE.test(userId)) return null;
  let body: {
    id?: string;
    primaryEmail?: string;
    name?: { givenName?: string; familyName?: string };
    suspended?: boolean;
    archived?: boolean;
  };
  try {
    body = await get(
      `/users/${encodeURIComponent(userId)}?${new URLSearchParams({
        fields: 'id,primaryEmail,name(givenName,familyName),suspended,archived',
      })}`,
      deps,
    );
  } catch (err) {
    if (err instanceof DirectoryError && err.code === 'not_found') return null;
    throw err;
  }
  if (!body.id || !body.primaryEmail) return null;
  return {
    id: body.id,
    email: body.primaryEmail.toLowerCase(),
    givenName: body.name?.givenName?.trim().slice(0, 256) || null,
    familyName: body.name?.familyName?.trim().slice(0, 256) || null,
    active: body.suspended !== true && body.archived !== true,
  };
}
