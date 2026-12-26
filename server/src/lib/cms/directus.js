import { randomUUID } from 'node:crypto';
import { ConnectorHttpError, requestJson } from '../../connectors/http.js';

/**
 * Directus for Send to CMS (#2163; 00736): the project's REST API, signed in
 * with a static token the brand makes for a user of its Directus. A page
 * goes as an item of the collection the brand picked, its fields mapped as
 * Webflow's collection fields are; nothing here publishes.
 *
 * Directus has no draft of its own: whether an item is live is what a
 * collection's status field says, and the site reads it. So the brand picks
 * that field and which of its values mean draft and published. A collection
 * without a dropdown of statuses takes no page: nothing would keep it from
 * going live. The field and its values are read again before every write.
 *
 * Every call goes through the connectors' HTTP client (connectors/http.js):
 * public https addresses only, no redirect followed, and a POST never sent
 * twice. The token is never put in a message, a log or an answer.
 */

export class DirectusError extends Error {
  /**
   * @param {'invalid'|'not_directus'|'auth_failed'|'no_access'|'redirect'|'not_found'|
   *   'refused'|'no_status'|'invalid_field'|'went_live'|'unreachable'|'failed'} code
   *   'auth_failed': the token is refused (the person connects again);
   *   'no_status': no status field tells a draft from a published item
   * @param {string} message
   * @param {number} [status] the HTTP status Directus answered, when it did
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'DirectusError';
    this.code = code;
    this.status = status;
  }
}

/** The longest project address kept (brand_cms_connections.site_url). */
export const SITE_URL_MAX = 2048;
/** A collection's name, as its address has it. */
const COLLECTION = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,99}$/;
/** A field's name in the collection. */
const FIELD = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
/**
 * Whether a name the project answered can be a field here. Fields are keys of
 * our own objects, so one every object has already (`__proto__`,
 * `constructor`) is left out; a dotted path never passes FIELD.
 */
const isFieldName = (name) => FIELD.test(name) && !(name in Object.prototype);
/** A status's value, and how many of a field's are offered. */
const STATUS_VALUE_MAX = 100;
const STATUS_VALUES_MAX = 50;
/** The interfaces that offer one of a list of values: what a status field is picked with. */
const CHOICE_INTERFACES = new Set(['select-dropdown', 'select-radio']);

export const NO_STATUS =
  'This collection has no status field, so Directus can’t keep a page as a draft. Add a dropdown field called status to it in Directus, with the choices draft and published, then try again.';
const STATUS_CHANGED =
  'The status field picked for Directus, or one of its values, isn’t in the collection any more, so nothing was sent. Pick it again in Settings › Integrations.';
const NO_ACCESS =
  'The token isn’t allowed to do that. In Directus, give its user’s policy App Access, and read, create and update on the collection.';

/**
 * The project's address as the person typed it: https (added when left out)
 * on its standard port, no user, query or hash, and no `/admin/...`,
 * `/items/...` or trailing slash copied with it. One in a folder keeps it.
 */
export function siteAddress(input) {
  let text = String(input ?? '').trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new DirectusError('invalid', 'That isn’t a web address.');
  }
  if (!url.hostname) throw new DirectusError('invalid', 'That isn’t a web address.');
  if (url.protocol !== 'https:') {
    throw new DirectusError('invalid', 'The token goes over https only: use https.');
  }
  if (url.username || url.password) {
    throw new DirectusError('invalid', 'Leave the user and password out of the address.');
  }
  // The connectors' client reaches the standard port only.
  if (url.port) throw new DirectusError('invalid', 'Use the address without a port.');
  const path = url.pathname.replace(/\/(admin|items)(\/.*)?$/i, '');
  const address = `${url.origin}${path.replace(/\/+$/, '')}`;
  if (address.length > SITE_URL_MAX)
    throw new DirectusError('invalid', 'That address is too long.');
  return address;
}

/** A static token as Directus shows it, its spaces dropped; throws when it can't be one. */
export function tokenOf(input) {
  const text = String(input ?? '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9._~+/=-]{16,1024}$/.test(text)) {
    throw new DirectusError(
      'invalid',
      'That isn’t a Directus static token. Copy the whole token Directus shows when it’s generated.',
    );
  }
  return text;
}

/** Directus's answer to a call that failed, in our words. */
function directusError(err) {
  if (!(err instanceof ConnectorHttpError)) return err;
  const { status } = err;
  switch (err.code) {
    case 'auth':
      // Directus answers 401 to a token it doesn't know, and 403 to one not
      // allowed, or to a collection it hasn't: it doesn't say which.
      return status === 403
        ? new DirectusError('no_access', NO_ACCESS, status)
        : new DirectusError('auth_failed', 'Directus refused the token.', status);
    case 'invalid_url':
    case 'blocked':
      return new DirectusError('unreachable', err.message);
    case 'timeout':
    case 'unreachable':
      return new DirectusError('unreachable', 'Directus couldn’t be reached.');
    case 'rate_limited':
      return new DirectusError('unreachable', 'Directus asked to wait. Try again later.', status);
    case 'http_error':
      if (status >= 300 && status < 400) {
        return new DirectusError(
          'redirect',
          'The address sends the request on to another one. Use the address it goes to.',
          status,
        );
      }
      if (status === 404 || status === 405) {
        return new DirectusError('not_found', 'Directus has no such collection.', status);
      }
      if (status === 400 || status === 422) {
        return new DirectusError(
          'refused',
          'Directus refused the item’s fields. Check the fields picked in Settings › Integrations and their rules in Directus; another item may already have this slug.',
          status,
        );
      }
      return new DirectusError('failed', `Directus answered ${status}.`, status);
    default:
      return new DirectusError('failed', 'Directus didn’t answer as expected.', status);
  }
}

/** One call to the project. `request` replaces the HTTP client in tests (connectors/testing.js). */
async function call(address, { token, method = 'GET', query, body, request }) {
  try {
    return await (request ?? requestJson)(address, {
      method,
      query,
      body,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  } catch (err) {
    throw directusError(err);
  }
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Checks a project and a token before they're kept. The token goes only to
 * an address that answered as Directus: its project's public settings.
 */
export async function checkSite(site, token, { request } = {}) {
  let info = null;
  try {
    info = (await call(`${site}/server/info`, { request })).data;
  } catch (err) {
    if (['redirect', 'unreachable'].includes(err.code) || err.status >= 500) throw err;
  }
  if (!isObject(info?.data?.project) || !('project_name' in info.data.project)) {
    throw new DirectusError(
      'not_directus',
      `No Directus answers at ${site}. Use the address Directus’s API and Data Studio are on, not your website’s.`,
    );
  }
  await call(`${site}/users/me`, { token, query: { fields: 'id' }, request });
}

/**
 * How a page's text goes to a field, or null when it can't go there: the
 * WYSIWYG interface keeps HTML, the Markdown one Markdown. A field that
 * offers choices, a hash or a value Directus fills isn't a page's.
 */
function fieldType({ type, meta }) {
  const ui = String(meta?.interface ?? '');
  if (type === 'json') return ui === 'input-code' ? 'json' : null;
  if (type !== 'string' && type !== 'text') return null;
  if (/^(select-|system-|input-hash$)/.test(ui)) return null;
  if (ui === 'input-rich-text-html') return 'html';
  if (ui === 'input-rich-text-md') return 'markdown';
  return type;
}

/** The values a status field offers, or none when it isn't one. */
function statusValues({ type, meta }) {
  if (type !== 'string' && type !== 'text') return [];
  if (!CHOICE_INTERFACES.has(meta?.interface)) return [];
  const choices = Array.isArray(meta.options?.choices) ? meta.options.choices : [];
  const values = choices
    .map((choice) => choice?.value)
    .filter((v) => typeof v === 'string' && v && v.length <= STATUS_VALUE_MAX);
  return [...new Set(values)].slice(0, STATUS_VALUES_MAX);
}

/**
 * A collection's fields as Directus answers them, sorted into what Settings
 * picks from.
 *
 * @returns {{ key: string|null, fields: { id: string, type: string, max?: number }[],
 *   statuses: { id: string, values: string[] }[] }}
 *   key: its primary key's field; statuses: the fields that can tell a draft
 */
function shapeFields(rows) {
  const out = { key: null, fields: [], statuses: [] };
  for (const row of rows) {
    const id = String(row?.field ?? '');
    if (!isFieldName(id)) continue;
    if (row.schema?.is_primary_key) {
      out.key = id;
      continue;
    }
    if (row.meta?.readonly) continue;
    const values = statusValues(row);
    // A draft and a published value, at least.
    if (values.length > 1) out.statuses.push({ id, values });
    const type = fieldType(row);
    if (!type) continue;
    const max = row.schema?.max_length;
    out.fields.push({ id, type, ...(Number.isInteger(max) && max > 0 ? { max } : {}) });
  }
  return out;
}

const listed = (res) => {
  if (Array.isArray(res.data?.data)) return res.data.data;
  throw new DirectusError('failed', 'Directus didn’t answer as expected.', res.status);
};

/**
 * The project's own collections the token can read, with their text and
 * status fields: not Directus's, a folder of collections, nor a singleton.
 *
 * @returns {Promise<({ id: string } & ReturnType<typeof shapeFields>)[]>}
 */
export async function listCollections(site, token, { request } = {}) {
  const collections = listed(await call(`${site}/collections`, { token, request }));
  const byCollection = new Map();
  for (const row of listed(await call(`${site}/fields`, { token, request }))) {
    const rows = byCollection.get(row?.collection) ?? [];
    rows.push(row);
    byCollection.set(row?.collection, rows);
  }
  return collections
    .filter(
      (c) =>
        COLLECTION.test(String(c?.collection ?? '')) &&
        !c.collection.startsWith('directus_') &&
        c.schema &&
        !c.meta?.singleton,
    )
    .map((c) => ({ id: c.collection, ...shapeFields(byCollection.get(c.collection) ?? []) }))
    .filter((c) => c.key)
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The collection as a send writes to it: the fields mapped, as they are now,
 * and the status that makes an item a draft. Throws ('no_status',
 * 'invalid_field') when Settings' picks no longer hold, before any write:
 * Directus drops a field it doesn't know without a word, the status too.
 *
 * @param {{ fields: Record<string, { id: string }>, status?: { field: string, draft: string, published: string } }} map
 */
export async function readTarget(site, token, collection, map, { request } = {}) {
  const { key, fields, statuses } = shapeFields(
    listed(
      await call(`${site}/fields/${encodeURIComponent(collection)}`, {
        token,
        request,
      }),
    ),
  );
  if (!key) throw new DirectusError('no_access', NO_ACCESS);
  const { status } = map;
  const values = statuses.find((s) => s.id === status?.field)?.values;
  if (!statuses.length) throw new DirectusError('no_status', NO_STATUS);
  if (
    !values?.includes(status.draft) ||
    !values.includes(status.published) ||
    status.draft === status.published
  ) {
    throw new DirectusError('no_status', STATUS_CHANGED);
  }
  const current = {};
  for (const [role, picked] of Object.entries(map.fields)) {
    current[role] = fields.find((f) => f.id === picked.id);
    if (!current[role]) {
      throw new DirectusError(
        'invalid_field',
        `The field ${picked.id} isn’t in the Directus collection any more, or takes another kind of value. Pick the fields again in Settings › Integrations.`,
      );
    }
  }
  return { key, status, fields: current };
}

const itemsOf = (site, collection) => `${site}/items/${encodeURIComponent(collection)}`;

/**
 * An item a send made, as it stands, or null when the collection answers
 * and hasn't it (asked for by its address, Directus answers 403 to both a
 * missing item and one not allowed).
 *
 * @returns {Promise<{ id: string, status: string|null } | null>}
 */
export async function readItem(site, token, collection, { key, field, id }, { request } = {}) {
  // A project may keep its answers for minutes (CACHE_ENABLED), by what was
  // asked: always true, the second rule makes each question a new one. An
  // old "draft" would let a send write to an item published since.
  const filter = {
    _and: [
      { [key]: { _eq: id } },
      { _or: [{ [field]: { _neq: randomUUID() } }, { [field]: { _null: true } }] },
    ],
  };
  const [item] = listed(
    await call(itemsOf(site, collection), {
      token,
      query: { filter: JSON.stringify(filter), fields: `${key},${field}`, limit: 1 },
      request,
    }),
  );
  return item && String(item[key]) === String(id)
    ? { id: String(item[key]), status: item[field] ?? null }
    : null;
}

/** What a write answered: an item, still a draft. */
function writtenDraft(res, { key, status }) {
  const item = res.data?.data;
  const id = isObject(item) ? item[key] : null;
  if (id == null || id === '') {
    throw new DirectusError(
      'no_access',
      'Directus took the page but doesn’t let the token read it back. Give its policy read on every item of the collection, drafts too, and check Directus before sending again.',
    );
  }
  // A flow or the project's own code may change the status.
  if (item[status.field] !== status.draft) {
    const err = new DirectusError(
      'went_live',
      'Directus changed the item’s status by itself, so it may be live. Check it in Directus, and its flows, before sending again.',
    );
    // The send keeps which item it was.
    err.itemId = String(id);
    throw err;
  }
  return { id: String(id) };
}

/** A new item, its status draft. `target` is readTarget's. */
export async function createItem(site, token, collection, target, fields, { request } = {}) {
  return writtenDraft(
    await call(itemsOf(site, collection), {
      token,
      method: 'POST',
      query: { fields: `${target.key},${target.status.field}` },
      body: { ...fields, [target.status.field]: target.status.draft },
      request,
    }),
    target,
  );
}

/**
 * Writes a draft's fields; the others, its status among them, stay as they
 * are. Directus keeps no draft of a published item (it is live as it's
 * written), so the item must be a draft: the caller checks.
 */
export async function updateItem(site, token, collection, target, id, fields, { request } = {}) {
  return writtenDraft(
    await call(`${itemsOf(site, collection)}/${encodeURIComponent(id)}`, {
      token,
      method: 'PATCH',
      query: { fields: `${target.key},${target.status.field}` },
      body: fields,
      request,
    }),
    target,
  );
}
