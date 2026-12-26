import { ConnectorHttpError, requestJson } from '../../connectors/http.js';

/**
 * Contentful for Send to CMS (#2158; 00699): the Content Management API,
 * signed in with a personal access token (CFPAT) of a user whose role can
 * create entries in the space. A page goes as a draft entry of the content
 * type the brand picked, its fields mapped as Webflow's collection fields
 * are; nothing here publishes.
 *
 * Every call goes to Contentful's own API host for the space's region (a
 * fixed list, never an address the person typed), through the connectors'
 * HTTP client (connectors/http.js): no redirect followed, a POST never sent
 * twice. The token is never put in a message, a log or an answer.
 */

export class ContentfulError extends Error {
  /**
   * @param {'invalid'|'auth_failed'|'no_access'|'not_found'|'conflict'|'refused'|
   *   'unreachable'|'failed'} code
   *   'auth_failed': the token is refused (the person connects again)
   * @param {string} message
   * @param {number} [status]
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'ContentfulError';
    this.code = code;
    this.status = status;
  }
}

/** The Content Management API's host per data region. */
export const HOSTS = { us: 'https://api.contentful.com', eu: 'https://api.eu.contentful.com' };
const MEDIA_TYPE = 'application/vnd.contentful.management.v1+json';
/** Space, environment, content type, field and entry ids as Contentful makes them. */
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** The field types a page's text can go to. */
export const TEXT_TYPES = new Set(['Symbol', 'Text']);
export const BODY_TYPES = new Set(['RichText', 'Text']);
/** A Symbol field's own limit. */
export const SYMBOL_MAX = 256;

/** An id Contentful takes in a path, or throws ('invalid'). */
export function idOf(value, what = 'id') {
  const text = String(value ?? '').trim();
  if (!ID.test(text)) throw new ContentfulError('invalid', `That isn’t a Contentful ${what}.`);
  return text;
}

/** A region Ansvisor reaches, else 'us'. */
export const regionOf = (value) => (value === 'eu' ? 'eu' : 'us');

/** A personal access token as Contentful shows it, its spaces dropped; throws when it isn't one. */
export function tokenOf(input) {
  const text = String(input ?? '').replace(/\s+/g, '');
  if (!/^CFPAT-[A-Za-z0-9_-]{20,200}$/.test(text)) {
    throw new ContentfulError(
      'invalid',
      'That isn’t a Contentful personal access token: it starts with CFPAT-.',
    );
  }
  return text;
}

/** Contentful's answer to a call that failed, in our words. */
function contentfulError(err) {
  if (err instanceof ContentfulError) return err;
  if (!(err instanceof ConnectorHttpError)) return err;
  const { status } = err;
  switch (err.code) {
    case 'auth':
      return status === 403
        ? new ContentfulError(
            'no_access',
            'The token’s role isn’t allowed to do that in this space.',
            status,
          )
        : new ContentfulError('auth_failed', 'Contentful refused the access token.', status);
    case 'timeout':
    case 'unreachable':
    case 'invalid_url':
    case 'blocked':
      return new ContentfulError('unreachable', 'Contentful couldn’t be reached.');
    case 'rate_limited':
      return new ContentfulError(
        'unreachable',
        'Contentful asked to wait. Try again later.',
        status,
      );
    case 'http_error':
      if (status === 404)
        return new ContentfulError('not_found', 'Contentful has no such item.', status);
      if (status === 409) {
        return new ContentfulError(
          'conflict',
          'The entry was changed in Contentful while it was being written. Send again.',
          status,
        );
      }
      if (status === 422 || status === 400) {
        return new ContentfulError(
          'refused',
          'Contentful refused the entry’s fields. Check the fields picked in Settings › Integrations, and their validations in the content type.',
          status,
        );
      }
      return new ContentfulError('failed', `Contentful answered ${status}.`, status);
    default:
      return new ContentfulError('failed', 'Contentful didn’t answer as expected.', status);
  }
}

/**
 * One call to the space's environment (or the space itself, `env` null).
 * `request` replaces the HTTP client in tests (connectors/testing.js), with
 * `base` its fake host.
 */
async function call(
  { region, space, environment, base },
  route,
  { token, method = 'GET', query, body, headers = {}, request },
) {
  const root = `${base ?? HOSTS[regionOf(region)]}/spaces/${idOf(space, 'space id')}`;
  const path = environment ? `/environments/${idOf(environment, 'environment')}${route}` : route;
  try {
    const { data } = await (request ?? requestJson)(`${root}${path}`, {
      method,
      query,
      body,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body != null ? { 'content-type': MEDIA_TYPE } : {}),
        ...headers,
      },
    });
    return data;
  } catch (err) {
    throw contentfulError(err);
  }
}

/** A content type as Settings picks from: its text fields only. */
function contentTypeOf(item) {
  const fields = (Array.isArray(item?.fields) ? item.fields : [])
    .filter((f) => f && !f.disabled && !f.omitted && typeof f.id === 'string')
    .filter((f) => TEXT_TYPES.has(f.type) || BODY_TYPES.has(f.type))
    .map((f) => ({ id: f.id, name: String(f.name ?? f.id).slice(0, 100), type: f.type }));
  return {
    id: String(item?.sys?.id ?? ''),
    name: String(item?.name ?? item?.sys?.id ?? '').slice(0, 300),
    fields,
  };
}

/**
 * Checks a space, its environment and a token before they're kept: the
 * space's name, and the environment's default locale (every field's value
 * is written under it).
 *
 * @returns {Promise<{ spaceName: string|null, locale: string }>}
 */
export async function checkSpace(target, token, { request } = {}) {
  let space;
  try {
    space = await call({ ...target, environment: null }, '', { token, request });
  } catch (err) {
    if (err instanceof ContentfulError && err.code === 'not_found') {
      throw new ContentfulError(
        'not_found',
        'There’s no such space for this token. Check the space id, and the region.',
        err.status,
      );
    }
    throw err;
  }
  let locales;
  try {
    locales = await call(target, '/locales', { token, request });
  } catch (err) {
    if (err instanceof ContentfulError && err.code === 'not_found') {
      throw new ContentfulError(
        'not_found',
        'The space has no such environment. Check its id (master by default).',
        err.status,
      );
    }
    throw err;
  }
  const items = Array.isArray(locales?.items) ? locales.items : [];
  const locale = items.find((l) => l?.default)?.code ?? items[0]?.code;
  if (typeof locale !== 'string' || !locale) {
    throw new ContentfulError('failed', 'Contentful didn’t say which locale is the default.');
  }
  return {
    spaceName: typeof space?.name === 'string' ? space.name.slice(0, 300) || null : null,
    locale: locale.slice(0, 35),
  };
}

/** The environment's content types, with the fields a page can go to. */
export async function listContentTypes(target, token, { request } = {}) {
  const data = await call(target, '/content_types', { token, query: { limit: 200 }, request });
  return (Array.isArray(data?.items) ? data.items : [])
    .map(contentTypeOf)
    .filter((t) => t.id)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** One content type, or throws ('not_found'). */
export async function readContentType(target, token, id, { request } = {}) {
  return contentTypeOf(
    await call(target, `/content_types/${idOf(id, 'content type')}`, { token, request }),
  );
}

/** An entry as Send to CMS keeps it. */
const entryOf = (data) => ({
  id: typeof data?.sys?.id === 'string' ? data.sys.id : null,
  version: Number.isInteger(data?.sys?.version) ? data.sys.version : null,
  published: Number.isInteger(data?.sys?.publishedVersion),
  archived: Number.isInteger(data?.sys?.archivedVersion),
  fields: data?.fields && typeof data.fields === 'object' ? data.fields : {},
});

/** A new entry of the content type: a draft, since nothing publishes it. */
export async function createEntry(target, token, contentTypeId, fields, { request } = {}) {
  const created = entryOf(
    await call(target, '/entries', {
      token,
      method: 'POST',
      headers: { 'x-contentful-content-type': idOf(contentTypeId, 'content type') },
      body: { fields },
      request,
    }),
  );
  if (!created.id)
    throw new ContentfulError('failed', 'Contentful didn’t say which entry it made.');
  return created;
}

/** An entry as it stands, or null when it's gone. */
export async function readEntry(target, token, id, { request } = {}) {
  let path;
  try {
    path = idOf(id, 'entry');
  } catch {
    return null;
  }
  try {
    return entryOf(await call(target, `/entries/${path}`, { token, request }));
  } catch (err) {
    if (err instanceof ContentfulError && err.code === 'not_found') return null;
    throw err;
  }
}

/** The content type's entries whose field holds this value, two at most. */
export async function findEntries(
  target,
  token,
  contentTypeId,
  { field, locale, value },
  { request } = {},
) {
  const data = await call(target, '/entries', {
    token,
    query: {
      content_type: idOf(contentTypeId, 'content type'),
      [`fields.${idOf(field, 'field')}`]: value,
      limit: 10,
    },
    request,
  });
  return (Array.isArray(data?.items) ? data.items : [])
    .map(entryOf)
    .filter((e) => e.id && !e.archived && e.fields[field]?.[locale] === value);
}

/**
 * Writes an entry's fields against its version (Contentful refuses a write
 * on an older one: 'conflict'). A PUT replaces every field, so `fields` is
 * the whole set. A published entry keeps what people read: the change is a
 * draft until it's published in Contentful.
 */
export async function updateEntry(target, token, id, version, fields, { request } = {}) {
  return entryOf(
    await call(target, `/entries/${idOf(id, 'entry')}`, {
      token,
      method: 'PUT',
      headers: { 'x-contentful-version': String(version) },
      body: { fields },
      request,
    }),
  );
}
