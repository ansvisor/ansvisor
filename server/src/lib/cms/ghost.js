import { createHmac } from 'node:crypto';
import { ConnectorHttpError, requestJson } from '../../connectors/http.js';

/**
 * Ghost for Send to CMS (#2157; 00698): the site's Admin API
 * (`/ghost/api/admin/`), signed in with an Admin API key: a custom
 * integration's (Settings › Integrations › Add custom integration) or a
 * staff user's access token. The key is `<id>:<secret>`; each call carries a
 * short-lived token signed with its secret (HS256), never the secret itself.
 *
 * Every call goes through the connectors' HTTP client (connectors/http.js):
 * public https addresses only, no redirect followed, and a POST never sent
 * twice. Pages go as draft posts: nothing here publishes.
 *
 * The key is never put in a message, a log or an answer.
 */

export class GhostError extends Error {
  /**
   * @param {'invalid'|'not_ghost'|'auth_failed'|'no_access'|'redirect'|'not_found'|
   *   'conflict'|'unreachable'|'failed'} code
   *   'auth_failed': the key is refused (the person connects again)
   * @param {string} message
   * @param {number} [status] the HTTP status Ghost answered, when it did
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'GhostError';
    this.code = code;
    this.status = status;
  }
}

/** The longest site address kept (brand_cms_connections.site_url). */
export const SITE_URL_MAX = 2048;
/** The Admin API version asked for: Ghost 5 answers it, and takes HTML for its Lexical editor. */
export const ACCEPT_VERSION = 'v5.0';
/** How long a signed token lasts: Ghost refuses one over 5 minutes. */
const TOKEN_SECONDS = 5 * 60;
/** Ghost's own limits on a post's fields. */
export const LIMITS = { title: 255, slug: 191, excerpt: 300, metaTitle: 300, metaDescription: 500 };

/**
 * The site's Admin API address as the person typed it (Ghost shows it as
 * "API URL" beside the key): https (added when left out) on its standard
 * port, no user, query or hash, and no `/ghost/...` or trailing slash copied
 * with it. A site in a folder keeps it.
 */
export function siteAddress(input) {
  let text = String(input ?? '').trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new GhostError('invalid', 'That isn’t a web address.');
  }
  if (!url.hostname) throw new GhostError('invalid', 'That isn’t a web address.');
  if (url.protocol !== 'https:') {
    throw new GhostError('invalid', 'Ghost takes an Admin API key over https only: use https.');
  }
  if (url.username || url.password) {
    throw new GhostError('invalid', 'Leave the user and password out of the address.');
  }
  // The connectors' client reaches the standard port only.
  if (url.port) throw new GhostError('invalid', 'Use the site’s address without a port.');
  const path = url.pathname.replace(/\/ghost(\/.*)?$/i, '');
  const address = `${url.origin}${path.replace(/\/+$/, '')}`;
  if (address.length > SITE_URL_MAX) throw new GhostError('invalid', 'That address is too long.');
  return address;
}

/**
 * An Admin API key as Ghost shows it: a 24-character id, a colon and a hex
 * secret. Spaces copied around it are dropped.
 *
 * @returns {{ id: string, secret: string }}
 */
export function parseAdminKey(input) {
  const text = String(input ?? '').replace(/\s+/g, '');
  const match = /^([0-9a-f]{24}):([0-9a-f]{32,128})$/i.exec(text);
  if (!match || match[2].length % 2) {
    throw new GhostError(
      'invalid',
      'That isn’t an Admin API key. Copy the whole Admin API key (not the Content API key): an id, a colon and a long secret.',
    );
  }
  return { id: match[1].toLowerCase(), secret: match[2].toLowerCase() };
}

const base64url = (value) => Buffer.from(value).toString('base64url');

/**
 * The token one call is signed in with: HS256 over the key's secret (read
 * as hex), its id as `kid`, for the Admin API, valid 5 minutes.
 */
export function adminToken({ id, secret }, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: id }));
  const payload = base64url(JSON.stringify({ iat, exp: iat + TOKEN_SECONDS, aud: '/admin/' }));
  const signature = createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

/** Ghost's answer to a call that failed, in our words. */
function ghostError(err) {
  if (err instanceof GhostError) return err;
  if (!(err instanceof ConnectorHttpError)) return err;
  const { status } = err;
  switch (err.code) {
    case 'auth':
      return status === 403
        ? new GhostError('no_access', 'This key isn’t allowed to do that on the site.', status)
        : new GhostError('auth_failed', 'Ghost refused the Admin API key.', status);
    case 'invalid_url':
    case 'blocked':
      return new GhostError('unreachable', err.message);
    case 'timeout':
    case 'unreachable':
      return new GhostError('unreachable', 'Ghost couldn’t be reached.');
    case 'rate_limited':
      return new GhostError('unreachable', 'Ghost asked to wait. Try again later.', status);
    case 'http_error':
      if (status >= 300 && status < 400) {
        return new GhostError(
          'redirect',
          'The site sends the request on to another address. Use the API URL Ghost shows beside the key.',
          status,
        );
      }
      if (status === 404 || status === 410) {
        return new GhostError('not_found', 'Ghost has no such post.', status);
      }
      if (status === 409) {
        return new GhostError(
          'conflict',
          'The post was changed in Ghost while it was being written. Send again.',
          status,
        );
      }
      if (status === 422) {
        return new GhostError('failed', 'Ghost refused the post’s fields.', status);
      }
      return new GhostError('failed', `Ghost answered ${status}.`, status);
    default:
      return new GhostError('failed', 'Ghost didn’t answer as expected.', status);
  }
}

/**
 * One call to the site's Admin API. `request` replaces the HTTP client in
 * tests (connectors/testing.js). A PUT tried again after Ghost took it is
 * refused on its old `updated_at` ('conflict'), never written twice.
 */
async function call(site, route, { key, method = 'GET', query, body, request }) {
  const headers = { 'accept-version': ACCEPT_VERSION };
  if (key) headers.authorization = `Ghost ${adminToken(key)}`;
  try {
    const { data } = await (request ?? requestJson)(`${site}/ghost/api/admin${route}`, {
      method,
      headers,
      query,
      body,
    });
    return data;
  } catch (err) {
    throw ghostError(err);
  }
}

const notGhost = (site) =>
  new GhostError(
    'not_ghost',
    `There’s no Ghost Admin API at ${site}/ghost/api/admin/. Use the API URL Ghost shows beside the key.`,
  );

/** The site as Ghost describes it, or null when what answered isn't Ghost. */
function siteOf(data) {
  const site = data?.site;
  if (!site || typeof site !== 'object' || typeof site.title !== 'string') return null;
  return {
    title: site.title.trim().slice(0, 300) || null,
    url: typeof site.url === 'string' && /^https?:\/\//i.test(site.url) ? site.url : null,
  };
}

/**
 * Checks a site and a key before they're kept: the address answers as a
 * Ghost Admin API (its public site route), then the key reads the site's
 * posts. The key goes only to an address that answered as Ghost.
 *
 * @param {string} site from siteAddress()
 * @param {{ id: string, secret: string }} key from parseAdminKey()
 * @returns {Promise<{ siteName: string|null, siteUrl: string|null }>}
 */
export async function checkSite(site, key, { request } = {}) {
  let about;
  try {
    about = siteOf(await call(site, '/site/', { request }));
  } catch (err) {
    if (err instanceof GhostError && ['redirect', 'unreachable'].includes(err.code)) throw err;
    if (err instanceof GhostError && err.code === 'failed' && err.status >= 500) throw err;
    throw notGhost(site);
  }
  if (!about) throw notGhost(site);
  await call(site, '/posts/', { key, query: { limit: 1, fields: 'id' }, request });
  return { siteName: about.title, siteUrl: about.url };
}

/** Whether the site answers as Ghost now: before a post's 404 closes its send. */
export async function answersAsGhost(site, { request } = {}) {
  try {
    return Boolean(siteOf(await call(site, '/site/', { request })));
  } catch {
    return false;
  }
}

/** A post as Send to CMS keeps it. */
const postOf = (data) => {
  const post = Array.isArray(data?.posts) ? data.posts[0] : null;
  return {
    id: typeof post?.id === 'string' ? post.id : null,
    status: typeof post?.status === 'string' ? post.status : null,
    url: typeof post?.url === 'string' ? post.url : null,
    updatedAt: typeof post?.updated_at === 'string' ? post.updated_at : null,
  };
};

/** A post id as Ghost takes it in a path (an object id), or null. */
const postId = (id) => (/^[0-9a-f]{24}$/i.test(String(id ?? '')) ? String(id) : null);

const POST_FIELDS = 'id,status,url,updated_at';

/**
 * A new draft post, its HTML turned into Ghost's editor format by Ghost
 * itself (`source=html`).
 * @param {{ title: string, html: string, slug?: string, custom_excerpt?: string,
 *   meta_title?: string, meta_description?: string, feature_image?: string,
 *   feature_image_alt?: string, codeinjection_head?: string }} post
 */
export async function createPost(site, key, post, { request } = {}) {
  const created = postOf(
    await call(site, '/posts/', {
      key,
      method: 'POST',
      query: { source: 'html' },
      body: { posts: [{ ...post, status: 'draft' }] },
      request,
    }),
  );
  if (!postId(created.id)) throw new GhostError('failed', 'Ghost didn’t say which post it made.');
  return created;
}

/** A post as it stands, or null when it's gone (deleted, never there). */
export async function readPost(site, key, id, { request } = {}) {
  const path = postId(id);
  if (!path) return null;
  try {
    return postOf(
      await call(site, `/posts/${path}/`, { key, query: { fields: POST_FIELDS }, request }),
    );
  } catch (err) {
    if (err instanceof GhostError && err.code === 'not_found') return null;
    throw err;
  }
}

/**
 * Writes a draft's title, body and fields; its status stays as it is.
 * Ghost takes a write only against the post's last `updated_at`, so one
 * changed in Ghost meanwhile is refused ('conflict'), never overwritten.
 */
export async function updatePost(site, key, id, updatedAt, post, { request } = {}) {
  const path = postId(id);
  if (!path) throw new GhostError('not_found', 'Ghost has no such post.');
  return postOf(
    await call(site, `/posts/${path}/`, {
      key,
      method: 'PUT',
      query: { source: 'html' },
      body: { posts: [{ ...post, updated_at: updatedAt }] },
      request,
    }),
  );
}
