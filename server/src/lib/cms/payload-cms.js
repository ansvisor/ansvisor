import { ConnectorHttpError, requestJson } from '../../connectors/http.js';

/**
 * Payload for Send to CMS (#2162; 00737), "payload_cms" in code and data:
 * "payload" alone is a request's body everywhere else. The site's REST API
 * (`/api`), signed in with the API key of one of its users
 * (`Authorization: <users collection> API-Key <key>`). A page goes as a
 * draft document of the collection the brand picked; nothing here publishes.
 *
 * What Payload's REST API tells, and what it doesn't (3.97's and 2.x's own
 * code):
 *   - No route describes a collection's fields. But a query on a field the
 *     collection doesn't have is refused (400) before anything is read, and
 *     the answer names every such field. So one query asks about many names
 *     at once (`probe`): which exist, and which take a path inside them, as
 *     only rich text and JSON fields do.
 *   - Drafts on give a collection a `_status` field. With drafts off Payload
 *     has no draft at all: what it's sent is live. So nothing is written
 *     before the same query has shown `_status` there. Not sure is a refusal.
 *   - A key Payload doesn't know is no error: the call goes on as a
 *     visitor's. `/api/<users collection>/me` says who is signed in.
 *
 * Every call goes through the connectors' HTTP client (connectors/http.js):
 * public https addresses only, no redirect followed, and a POST or PATCH
 * never sent twice. The key is never put in a message, a log or an answer.
 */

export class PayloadCmsError extends Error {
  /**
   * @param {'invalid'|'not_payload'|'no_users'|'auth_failed'|'no_access'|'redirect'|'not_found'|
   *   'refused'|'no_drafts'|'unverified'|'no_field'|'old_editor'|'not_kept'|'went_live'|
   *   'unreachable'|'failed'} code
   *   'auth_failed': the key is refused (the person connects again);
   *   'no_drafts': drafts are off, so a page would be live at once;
   *   'unverified': whether a page would stay a draft can't be told
   * @param {string} message
   * @param {number} [status] the HTTP status Payload answered, when it did
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'PayloadCmsError';
    this.code = code;
    this.status = status;
  }
}

/** The longest site address kept (brand_cms_connections.site_url). */
export const SITE_URL_MAX = 2048;
/** A collection's slug, as its address has it. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,99}$/i;
/**
 * A field's name, or its path in groups and named tabs ("meta.title").
 * Letters, digits and _ only: Payload answers for no other inside rich text.
 */
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}(\.[A-Za-z][A-Za-z0-9_]{0,63}){0,3}$/;
/** The fields Payload keeps itself. */
const SYSTEM = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'collection',
  'globalType',
  'blockType',
  'relationTo',
]);
/** Names no collection has: Payload must refuse them, else its answer says nothing. */
const NO_SUCH_FIELD = 'ansvisorNoSuchField';
const NO_SUCH_PART = 'ansvisorNoSuchPart';
/** Names a page's parts often have, asked about beside those Payload shows. */
const COMMON = [
  'title',
  'name',
  'headline',
  'heading',
  'content',
  'body',
  'richText',
  'text',
  'slug',
  'excerpt',
  'summary',
  'description',
  'meta.title',
  'meta.description',
  'seo.title',
  'seo.description',
  'metaTitle',
  'metaDescription',
  'seoTitle',
  'seoDescription',
  'jsonLd',
  'structuredData',
  'schema',
];
/** Names asked about in one query, for an address no server finds too long. */
const PROBE_SIZE = 30;
/** Names asked about in all. */
const NAMES_MAX = 90;

export const NO_DRAFTS =
  'Drafts are off for this collection, so Payload would put a page live at once. Turn them on in the collection’s config (versions: { drafts: true }), deploy, then try again.';
const UNVERIFIED =
  'Ansvisor can’t tell whether this collection keeps drafts: the site doesn’t answer as Payload does. Nothing was sent.';

/**
 * The site's address as the person typed it: https (added when left out) on
 * its standard port, no user, query or hash, and no `/admin/...`, `/api` or
 * trailing slash copied with it. A site in a folder keeps it.
 */
export function siteAddress(input) {
  let text = String(input ?? '').trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new PayloadCmsError('invalid', 'That isn’t a web address.');
  }
  if (!url.hostname) throw new PayloadCmsError('invalid', 'That isn’t a web address.');
  if (url.protocol !== 'https:') {
    throw new PayloadCmsError('invalid', 'The key goes over https only: use https.');
  }
  if (url.username || url.password) {
    throw new PayloadCmsError('invalid', 'Leave the user and password out of the address.');
  }
  // The connectors' client reaches the standard port only.
  if (url.port) {
    throw new PayloadCmsError('invalid', 'Use the site’s address without a port.');
  }
  const path = url.pathname.replace(/\/(admin|api)(\/.*)?$/i, '');
  const address = `${url.origin}${path.replace(/\/+$/, '')}`;
  if (address.length > SITE_URL_MAX) {
    throw new PayloadCmsError('invalid', 'That address is too long.');
  }
  return address;
}

/** An API key as Payload shows it, its spaces dropped; throws when it can't be one. */
export function apiKeyOf(input) {
  const text = String(input ?? '').replace(/\s+/g, '');
  if (!/^[\x21-\x7e]{16,512}$/.test(text)) {
    throw new PayloadCmsError(
      'invalid',
      'That isn’t a Payload API key. Copy the whole key from the user’s page in Payload.',
    );
  }
  return text;
}

/** A collection's slug, `/api/` copied with it dropped, or throws ('invalid'). */
export function slugOf(input) {
  const text = String(input ?? '')
    .trim()
    .replace(/^\/?(api\/)?/i, '')
    .replace(/\/+$/, '');
  if (!SLUG.test(text)) {
    throw new PayloadCmsError(
      'invalid',
      'That isn’t a collection’s slug. It’s the name in its address, like posts.',
    );
  }
  return text;
}

/** Names every JavaScript object has: a path through one leads out of the document. */
const isBuiltIn = (part) => part === 'prototype' || part in Object.prototype;

/** Whether a name can be a field a page goes to. */
export const isFieldName = (name) =>
  FIELD.test(name) &&
  !name.includes('__') &&
  !SYSTEM.has(name.split('.')[0]) &&
  !name.split('.').some(isBuiltIn);

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** What an object holds itself under a name from outside, never what it inherits. */
const own = (value, name) =>
  isObject(value) && Object.hasOwn(value, name) ? value[name] : undefined;

/** The fields an answer names as wrong: `[{ path }]`, right under `data` or in its `errors`. */
function namedPaths(body) {
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  return errors
    .flatMap((err) => (Array.isArray(err?.data) ? err.data : (err?.data?.errors ?? [])))
    .map((item) => item?.path)
    .filter((path) => typeof path === 'string');
}

/** Payload's answer to a call that failed, in our words. Only field names are taken from it. */
function payloadCmsError(err) {
  if (!(err instanceof ConnectorHttpError)) return err;
  const { status } = err;
  switch (err.code) {
    case 'auth':
      return status === 403
        ? new PayloadCmsError(
            'no_access',
            'The key’s user isn’t allowed to do that. Let them read, create and update the collection in Payload.',
            status,
          )
        : new PayloadCmsError('auth_failed', 'Payload refused the API key.', status);
    case 'invalid_url':
    case 'blocked':
      return new PayloadCmsError('unreachable', err.message);
    case 'timeout':
    case 'unreachable':
      return new PayloadCmsError('unreachable', 'Payload couldn’t be reached.');
    case 'rate_limited':
      return new PayloadCmsError('unreachable', 'Payload asked to wait. Try again later.', status);
    case 'http_error': {
      if (status >= 300 && status < 400) {
        return new PayloadCmsError(
          'redirect',
          'The site sends the request on to another address. Use the address it goes to.',
          status,
        );
      }
      if (status === 404 || status === 405) {
        return new PayloadCmsError(
          'not_found',
          'Payload has no such collection. Check its slug.',
          status,
        );
      }
      if (status === 400 || status === 422) {
        const paths = namedPaths(err.body);
        const shown = [...new Set(paths.filter((path) => /^[\w.-]{1,100}$/.test(path)))];
        const refused = new PayloadCmsError(
          'refused',
          shown.length
            ? `Payload refused ${shown.slice(0, 5).join(', ')}. Check the field’s rules in Payload; another document may already have this value.`
            : 'Payload refused the document. Check the fields picked in Settings › Integrations and their rules in Payload.',
          status,
        );
        refused.paths = paths;
        return refused;
      }
      return new PayloadCmsError('failed', `Payload answered ${status}.`, status);
    }
    default:
      return new PayloadCmsError('failed', 'Payload didn’t answer as expected.', status);
  }
}

/**
 * One call to the site.
 * @param {{ users: string, key: string }} [sign] the users collection's slug and the key
 * @param {Function} [request] replaces the HTTP client in tests (connectors/testing.js)
 */
async function call(address, { sign, method = 'GET', query, body, request }) {
  try {
    return await (request ?? requestJson)(address, {
      method,
      query,
      body,
      errorBody: true,
      headers: sign ? { authorization: `${sign.users} API-Key ${sign.key}` } : {},
    });
  } catch (err) {
    throw payloadCmsError(err);
  }
}

/** Whether Payload knows the key: it answers a key it doesn't know as it does a visitor. */
async function knowsKey(site, sign, { request } = {}) {
  try {
    const { data } = await call(`${site}/api/${sign.users}/me`, {
      sign,
      query: { depth: 0, 'select[id]': 'true' },
      request,
    });
    return isObject(data?.user);
  } catch (err) {
    // Signed in, but not allowed to read their own user.
    if (err.code === 'no_access') return true;
    if (['not_found', 'auth_failed'].includes(err.code)) return false;
    throw err;
  }
}

const unknownKey = () => new PayloadCmsError('auth_failed', 'Payload refused the API key.');

/** A call to a collection. Refused, it says whether the key or its user's access is the reason. */
async function signedCall(site, sign, path, options) {
  try {
    return await call(`${site}/api/${path}`, { sign, ...options });
  } catch (err) {
    if (err.code === 'no_access' && !(await knowsKey(site, sign, options))) throw unknownKey();
    throw err;
  }
}

/** Whether what answers at the address is Payload with this users collection, asked as a visitor. */
async function checkAnswers(site, users, { request } = {}) {
  let last = null;
  const ask = async (path) => {
    try {
      return (await call(`${site}/api/${path}`, { request })).data;
    } catch (err) {
      if (['redirect', 'unreachable'].includes(err.code)) throw err;
      last = err;
      return null;
    }
  };
  const me = await ask(`${users}/me`);
  if (isObject(me) && 'user' in me) return;
  const access = await ask('access');
  if (isObject(access) && (isObject(access.collections) || 'canAccessAdmin' in access)) {
    throw new PayloadCmsError(
      'no_users',
      `This Payload has no users collection called ${users}. Use the slug of the collection the key’s user is in.`,
    );
  }
  if (last?.status >= 500) throw last;
  throw new PayloadCmsError(
    'not_payload',
    `No Payload answers at ${site}. Check the address of its admin panel, and the users collection’s slug.`,
  );
}

/**
 * Checks a site and a key before they're kept. The key goes only to an
 * address that answered as Payload.
 */
export async function checkSite(site, sign, { request } = {}) {
  await checkAnswers(site, sign.users, { request });
  if (!(await knowsKey(site, sign, { request }))) throw unknownKey();
}

/** A permission as `/api/access` gives it: true, or `{ permission: true }`, maybe with a `where`. */
const allowed = (permission) => permission === true || permission?.permission === true;

/** What the key's user may do, collection by collection, or null when it isn't told. */
async function readAccess(site, sign, { request } = {}) {
  try {
    const { data } = await signedCall(site, sign, 'access', { request });
    return isObject(data?.collections) ? data.collections : null;
  } catch (err) {
    if (['unreachable', 'auth_failed', 'redirect'].includes(err.code)) throw err;
    return null;
  }
}

/**
 * The collections the key's user may add documents to, or null when Payload
 * doesn't say (then the person types the slug). Whether one keeps drafts is
 * readCollection's to tell.
 *
 * @returns {Promise<{ id: string }[] | null>}
 */
export async function listCollections(site, sign, { request } = {}) {
  const access = await readAccess(site, sign, { request });
  if (!access) return null;
  const found = Object.entries(access)
    .filter(
      ([slug, permissions]) =>
        SLUG.test(slug) &&
        // Payload's own (preferences, migrations, jobs), and people.
        !slug.startsWith('payload-') &&
        slug !== sign.users &&
        allowed(permissions?.create),
    )
    .map(([slug]) => ({ id: slug }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return found.length ? found : null;
}

/** The names a query is refused for that stand for `name`: itself, a group it's in, or it with a locale. */
function isRefused(name, refused) {
  return refused.some((path) => {
    if (path === name || name.startsWith(`${path}.`)) return true;
    const parts = path.split('.');
    // A localized field's path holds the locale after the field: "meta.en.title", "title.en".
    return parts.some((_, i) => i > 0 && parts.filter((_, j) => j !== i).join('.') === name);
  });
}

/**
 * Asks a collection about field names: whether each is there for the key's
 * user, and whether it takes a path inside it (rich text, JSON). Nothing is
 * read: a name that can't be there is among them, so Payload always refuses.
 *
 * @returns {Promise<Map<string, 'plain'|'deep'>>} the names it has
 */
async function probe(site, sign, slug, names, { request } = {}) {
  const found = new Map();
  for (let at = 0; at < names.length; at += PROBE_SIZE) {
    const some = names.slice(at, at + PROBE_SIZE);
    const query = { limit: 1, depth: 0, [`where[${NO_SUCH_FIELD}][exists]`]: 'true' };
    some.forEach((name, i) => {
      query[`where[${name}][exists]`] = 'true';
      query[`where[${name}.${NO_SUCH_PART}${i}][exists]`] = 'true';
    });
    let refused = null;
    try {
      await signedCall(site, sign, slug, { query, request });
    } catch (err) {
      if (err.code !== 'refused') throw err;
      refused = err.paths;
    }
    // Not Payload's own answer: it says nothing about the other names.
    if (!refused?.includes(NO_SUCH_FIELD)) {
      throw new PayloadCmsError('unverified', UNVERIFIED);
    }
    // A name inside a relationship is refused by its last part alone.
    const parts = new Set(refused.map((path) => path.split('.').at(-1)));
    const whole = refused.filter((path) => !path.split('.').at(-1).startsWith(NO_SUCH_PART));
    some.forEach((name, i) => {
      if (isRefused(name, whole)) return;
      found.set(name, parts.has(`${NO_SUCH_PART}${i}`) ? 'plain' : 'deep');
    });
  }
  return found;
}

/** As probe, with `_status` among the names: refused ('no_drafts') without it. */
async function probeWithDrafts(site, sign, slug, names, options) {
  const found = await probe(site, sign, slug, ['_status', ...names], options);
  if (!found.has('_status')) throw new PayloadCmsError('no_drafts', NO_DRAFTS);
  return found;
}

/** What a document's value says of its field. */
function kindOf(value) {
  if (value === null || value === undefined) return 'empty';
  if (typeof value === 'string') {
    // A date, or a related document's id on MongoDB, isn't text.
    return /^\d{4}-\d{2}-\d{2}T|^[0-9a-f]{24}$/.test(value) ? 'other' : 'text';
  }
  if (Array.isArray(value)) {
    return value.length && value.every((node) => Array.isArray(node?.children)) ? 'slate' : 'other';
  }
  if (isObject(value)) return value.root?.type === 'root' ? 'richtext' : 'object';
  return 'other';
}

/** The type pages would write to a field, from what the probe and a document say; null when none. */
function typeOf(inside, kind) {
  if (inside === 'plain') return kind === 'text' || kind === 'empty' ? 'text' : null;
  if (kind === 'richtext' || kind === 'slate') return kind;
  // A document has none yet: rich text or JSON, Payload doesn't say which.
  if (kind === 'empty') return 'unknown';
  return kind === 'object' || kind === 'text' ? 'json' : null;
}

/** The value at a path in a document. */
const valueAt = (doc, path) => path.split('.').reduce(own, doc);

/** The names in a document, those in its groups as paths. */
function namesIn(doc) {
  return Object.entries(isObject(doc) ? doc : {}).flatMap(([name, value]) =>
    kindOf(value) === 'object'
      ? [name, ...Object.keys(value).map((child) => `${name}.${child}`)]
      : [name],
  );
}

/** The names in a collection's permissions (Payload 3 leaves them out when all are granted). */
function namesInAccess(fields) {
  return Object.entries(isObject(fields) ? fields : {}).flatMap(([name, permissions]) => [
    name,
    ...(isObject(permissions?.fields)
      ? Object.keys(permissions.fields).map((child) => `${name}.${child}`)
      : []),
  ]);
}

/**
 * The collection as pages would go to it: checked to keep drafts, with the
 * fields found in it. Throws 'no_drafts' or 'unverified' otherwise.
 *
 * @param {{ extra?: string[] }} [options] extra: names the person typed or
 *   picked; one the collection hasn't is an error ('no_field')
 * @returns {Promise<{ id: string, fields: { id: string, type: 'text'|'richtext'|'json'|'unknown' }[] }>}
 */
export async function readCollection(site, sign, input, { request, extra = [] } = {}) {
  const slug = slugOf(input);
  for (const name of extra) if (!isFieldName(name)) throw noField(name, slug);
  // The document changed last, a draft as it stands: read for its shape only.
  const { data } = await signedCall(site, sign, slug, {
    query: { limit: 1, depth: 0, draft: 'true', sort: '-updatedAt' },
    request,
  });
  if (!Array.isArray(data?.docs)) {
    throw new PayloadCmsError('not_found', 'That slug isn’t a collection’s.');
  }
  const sample = data.docs[0];
  const access = await readAccess(site, sign, { request });
  const names = [
    ...new Set([
      ...extra,
      ...COMMON,
      ...namesIn(sample),
      ...namesInAccess(own(access, slug)?.fields),
    ]),
  ]
    .filter(isFieldName)
    .slice(0, NAMES_MAX);
  const found = await probeWithDrafts(site, sign, slug, names, { request });
  const missing = extra.find((name) => !found.has(name));
  if (missing) throw noField(missing, slug);
  const fields = [];
  for (const [name, inside] of found) {
    const type = name === '_status' ? null : typeOf(inside, kindOf(valueAt(sample, name)));
    if (type === 'slate') {
      if (!extra.includes(name)) continue;
      throw new PayloadCmsError(
        'old_editor',
        `${name} uses Payload’s old Slate editor. Pick a field with the Lexical editor, or a text field.`,
      );
    }
    if (type) fields.push({ id: name, type });
  }
  return { id: slug, fields };
}

function noField(name, slug) {
  const shown = /^[\w.-]{1,100}$/.test(name) ? name : 'that name';
  return new PayloadCmsError(
    'no_field',
    `The ${slug} collection has no field ${shown} the key’s user can read. Check its name in Settings › Integrations.`,
  );
}

/**
 * Before a send: the collection still keeps drafts, and still has each field
 * picked, of its kind.
 * @param {{ id: string, type: string }[]} picked
 */
export async function checkCollection(site, sign, slug, picked, { request } = {}) {
  const names = [...new Set(picked.map((field) => field.id))];
  for (const name of names) if (!isFieldName(name)) throw noField(name, slug);
  const found = await probeWithDrafts(site, sign, slug, names, { request });
  for (const { id, type } of picked) {
    if (!found.has(id)) throw noField(id, slug);
    if ((found.get(id) === 'plain') !== (type === 'text')) {
      throw new PayloadCmsError(
        'no_field',
        `The field ${id} takes another kind of value now. Pick it again in Settings › Integrations.`,
      );
    }
  }
}

/** A document's id, as Payload keeps it: a number, an ObjectId or a UUID, or the site's own. */
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * A document a send made, as people see it, or null when the collection
 * answers and hasn't it (deleted, or in the trash).
 *
 * @returns {Promise<{ id: string, published: boolean } | null>}
 */
export async function readDocument(site, sign, slug, id, { request } = {}) {
  if (!DOCUMENT_ID.test(String(id ?? ''))) return null;
  // Without `draft`: the document itself. A published one stays so while a newer draft waits.
  const { data } = await signedCall(site, sign, slug, {
    query: { 'where[id][equals]': id, limit: 1, depth: 0, 'select[_status]': 'true' },
    request,
  });
  if (!Array.isArray(data?.docs)) {
    throw new PayloadCmsError('failed', 'Payload didn’t answer as expected.');
  }
  const doc = data.docs[0];
  if (String(doc?.id) === String(id)) {
    return { id: String(id), published: doc._status === 'published' };
  }
  // A visitor isn't shown drafts: gone only when the key still works.
  if (!(await knowsKey(site, sign, { request }))) throw unknownKey();
  return null;
}

/** What a write answered: a document, still a draft, with the values it must have kept. */
function writtenDraft(res, must) {
  const doc = res.data?.doc;
  if (!DOCUMENT_ID.test(String(doc?.id ?? ''))) {
    throw new PayloadCmsError('failed', 'Payload didn’t say which document it wrote.');
  }
  const fail = (code, message) => {
    const err = new PayloadCmsError(code, message);
    // The send keeps it, so the next one doesn't make a second document.
    err.documentId = String(doc.id);
    throw err;
  };
  // The site's own code (a hook) may publish.
  if (doc._status !== 'draft') {
    fail(
      'went_live',
      'Payload didn’t keep this document as a draft. Unpublish it in Payload, and check the collection’s drafts and hooks before sending again.',
    );
  }
  // A field the user may not write is dropped without an error.
  const dropped = must.find((name) => valueAt(doc, name) == null);
  if (dropped) {
    fail(
      'not_kept',
      `Payload made the draft without ${dropped}. Let the key’s user write that field in Payload, then send again.`,
    );
  }
  return { id: String(doc.id) };
}

/** What a write says: a draft, asked for both ways Payload knows. */
const asDraft = (data, request) => ({
  query: { draft: 'true', depth: 0 },
  body: { ...data, _status: 'draft' },
  request,
});

/** A new draft document. `must`: the fields the page isn't whole without. */
export async function createDocument(site, sign, slug, data, { request, must = [] } = {}) {
  const res = await signedCall(site, sign, slug, { method: 'POST', ...asDraft(data, request) });
  return writtenDraft(res, must);
}

/**
 * Writes a document's draft; the fields not sent stay as they are. A
 * published document keeps what people read until the draft is published.
 */
export async function updateDocument(site, sign, slug, id, data, { request, must = [] } = {}) {
  const res = await signedCall(site, sign, `${slug}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    ...asDraft(data, request),
  });
  return writtenDraft(res, must);
}
