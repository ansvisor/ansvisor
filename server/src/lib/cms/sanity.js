import { randomUUID } from 'node:crypto';
import { ConnectorHttpError, requestJson } from '../../connectors/http.js';

/**
 * Sanity for Send to CMS (#2160; 00738): the project's own HTTP API
 * (`https://<projectId>.api.sanity.io`), signed in with a token the brand
 * makes for the project (Manage › API › Tokens, the Editor role). A page goes
 * as a draft document of the type the brand picked, its fields mapped as
 * Webflow's collection fields are.
 *
 * A Sanity document is a draft by its id alone: `drafts.<id>` is one,
 * `<id>` is what people read. So every write here goes to `drafts.<id>`, and
 * `mutate` refuses any other: nothing is ever published by us.
 *
 * The host is made from the project id, checked to be one, never an address
 * the person typed. Every call goes through the connectors' HTTP client
 * (connectors/http.js): no redirect followed, a POST not sent twice after
 * Sanity may have taken it. The token is never put in a message, a log or an
 * answer.
 */

export class SanityError extends Error {
  /**
   * @param {'invalid'|'auth_failed'|'no_access'|'not_found'|'conflict'|'refused'|
   *   'unreachable'|'failed'} code
   *   'auth_failed': the token is refused (the person connects again)
   * @param {string} message
   * @param {number} [status] the HTTP status Sanity answered, when it did
   */
  constructor(code, message, status) {
    super(message);
    this.name = 'SanityError';
    this.code = code;
    this.status = status;
  }
}

/** The API's dated version: the first where a document is read with its draft and release versions. */
const API_VERSION = 'v2025-02-19';
const PROJECT_ID = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A dataset's name, by Sanity's own rule (1–64 characters). */
const DATASET = /^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/;
/** A document type's name ("post", "cms.article"). */
const TYPE = /^[A-Za-z][A-Za-z0-9_.-]{0,99}$/;
/** Types Sanity and its own plugins keep: never a page's. */
const SYSTEM_TYPE = /^(sanity|system|assist|media)\./;
/** A field's name: plain, so it is never read as a path into the document. */
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** A document's id without its prefix: no period, which would make it a path. */
const DOCUMENT_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,99}$/;
/** The documents a type's fields are read from, newest first. */
const SAMPLE = 10;

/** A project id, or throws ('invalid'). */
export function projectIdOf(input) {
  const text = String(input ?? '')
    .trim()
    .toLowerCase();
  if (!PROJECT_ID.test(text)) {
    throw new SanityError('invalid', 'That isn’t a Sanity project id. It’s short, like abc12345.');
  }
  return text;
}

/** A dataset's name, or throws ('invalid'). */
export function datasetOf(input) {
  const text = String(input ?? '').trim();
  if (!DATASET.test(text)) {
    throw new SanityError('invalid', 'That isn’t a Sanity dataset’s name, like production.');
  }
  return text;
}

/** An API token as Sanity shows it, its spaces dropped; throws when it can't be one. */
export function tokenOf(input) {
  const text = String(input ?? '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9._-]{40,1024}$/.test(text)) {
    throw new SanityError(
      'invalid',
      'That isn’t a Sanity API token. Copy the whole token Sanity shows when it’s made.',
    );
  }
  return text;
}

/** A document type's name a page can go to, or throws ('invalid'). */
export function typeOf(input) {
  const text = String(input ?? '').trim();
  if (!TYPE.test(text) || SYSTEM_TYPE.test(text)) {
    throw new SanityError(
      'invalid',
      'That isn’t a document type’s name. It’s the one in the schema, like post.',
    );
  }
  return text;
}

/** Whether a name can be a document's field: never one every object has (`constructor`). */
export const isFieldName = (name) => {
  const text = String(name ?? '');
  return FIELD.test(text) && !(text in Object.prototype);
};

/** Sanity's answer to a call that failed, in our words. */
function sanityError(err) {
  if (!(err instanceof ConnectorHttpError)) return err;
  const { status } = err;
  switch (err.code) {
    case 'auth':
      return status === 403
        ? new SanityError(
            'no_access',
            'The token isn’t allowed to do that. Make one with the Editor role in Sanity.',
            status,
          )
        : new SanityError('auth_failed', 'Sanity refused the API token.', status);
    case 'timeout':
    case 'unreachable':
    case 'invalid_url':
    case 'blocked':
      return new SanityError('unreachable', 'Sanity couldn’t be reached.');
    case 'rate_limited':
      return new SanityError('unreachable', 'Sanity asked to wait. Try again later.', status);
    case 'http_error':
      if (status === 404) {
        return new SanityError(
          'not_found',
          'Sanity has no such project or dataset. Check the project id and the dataset’s name.',
          status,
        );
      }
      if (status === 409) {
        return new SanityError(
          'conflict',
          'The document was changed in Sanity while it was being written. Send again.',
          status,
        );
      }
      if (status === 400 || status === 422) {
        return new SanityError(
          'refused',
          'Sanity refused the document. Check the document type and fields picked in Settings › Integrations.',
          status,
        );
      }
      return new SanityError('failed', `Sanity answered ${status}.`, status);
    default:
      return new SanityError('failed', 'Sanity didn’t answer as expected.', status);
  }
}

/**
 * One call to the project's API. `request` replaces the HTTP client in tests
 * (connectors/testing.js), with `base` its fake host.
 *
 * @param {{ projectId: string, dataset: string, base?: string }} target
 */
async function call(target, route, { token, method = 'GET', id, query, body, request }) {
  const host = target.base ?? `https://${projectIdOf(target.projectId)}.api.sanity.io`;
  const path = `/${API_VERSION}/data/${route}/${datasetOf(target.dataset)}`;
  try {
    const { data } = await (request ?? requestJson)(
      `${host}${path}${id ? `/${encodeURIComponent(id)}` : ''}`,
      { method, query, body, headers: { authorization: `Bearer ${token}` } },
    );
    return data;
  } catch (err) {
    throw sanityError(err);
  }
}

/** A GROQ query over drafts and published documents alike. */
async function groq(target, token, query, params = {}, { request } = {}) {
  const data = await call(target, 'query', {
    token,
    query: {
      query,
      perspective: 'raw',
      returnQuery: false,
      // A parameter goes as JSON, never written into the query.
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [`$${k}`, JSON.stringify(v)])),
    },
    request,
  });
  if (!Array.isArray(data?.result)) {
    throw new SanityError('failed', 'Sanity didn’t answer as expected.');
  }
  return data.result;
}

/**
 * The document types the dataset holds documents of, by name. Sanity gives
 * no API for a Studio's schema that a content token may read (a deployed
 * schema takes a deploy token), so a type with no document yet isn't here:
 * the person types its name.
 *
 * Reading them is also the check of a project, a dataset and a token:
 * Sanity answers 401 to a token it doesn't know, 404 to a dataset it
 * doesn't have.
 *
 * @returns {Promise<string[]>}
 */
export async function listTypes(target, token, { request } = {}) {
  const names = await groq(
    target,
    token,
    'array::unique(*[defined(_type)]._type)',
    {},
    { request },
  );
  return names
    .filter((name) => typeof name === 'string' && TYPE.test(name) && !SYSTEM_TYPE.test(name))
    .sort((a, b) => a.localeCompare(b));
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** A field's kind as a document's value shows it; 'other': one no part of a page goes to. */
function kindOf(value) {
  if (typeof value === 'string') {
    // A date or a time isn't text.
    return /^\d{4}-\d{2}-\d{2}(T|$)/.test(value) ? 'other' : 'text';
  }
  if (isObject(value) && value._type === 'slug') return 'slug';
  if (Array.isArray(value) && value.some((item) => item?._type === 'block')) return 'blocks';
  return 'other';
}

/**
 * A document type's fields as its newest documents fill them. Sanity leaves
 * an empty field out of a document, so one missing here may still be in the
 * schema: the person types its name.
 *
 * @returns {Promise<{ id: string, fields: { id: string, type: 'text'|'slug'|'blocks'|'other' }[] }>}
 */
export async function readType(target, token, input, { request } = {}) {
  const id = typeOf(input);
  const documents = await groq(
    target,
    token,
    `*[_type == $type] | order(_updatedAt desc) [0...${SAMPLE}]`,
    { type: id },
    { request },
  );
  const fields = new Map();
  for (const document of documents.filter(isObject)) {
    for (const [name, value] of Object.entries(document)) {
      // An empty list says nothing of what the field takes.
      if (!isFieldName(name) || value == null || (Array.isArray(value) && !value.length)) continue;
      if (!fields.has(name)) fields.set(name, kindOf(value));
    }
  }
  return {
    id,
    fields: [...fields]
      .map(([name, type]) => ({ id: name, type }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

const draftId = (id) => `drafts.${id}`;

/** Writes documents in one transaction: drafts only. */
async function mutate(target, token, mutations, { dryRun = false, request } = {}) {
  for (const mutation of mutations) {
    const id = mutation.create?._id ?? mutation.patch?.id;
    if (!/^drafts\.[^.]+$/.test(String(id ?? ''))) {
      throw new SanityError('failed', 'Only a draft can be written.');
    }
  }
  await call(target, 'mutate', {
    token,
    method: 'POST',
    query: { visibility: 'sync', ...(dryRun ? { dryRun: true } : {}) },
    body: { mutations },
    request,
  });
}

/**
 * Checks that the token may write a draft of this type: Sanity validates the
 * write and doesn't make it (`dryRun`).
 */
export async function checkWrite(target, token, type, { request } = {}) {
  await mutate(target, token, [{ create: { _id: draftId(randomUUID()), _type: typeOf(type) } }], {
    dryRun: true,
    request,
  });
}

/**
 * A document a send made, as it stands: its published version, its draft and
 * the one a content release holds, read past the query index. Null when
 * Sanity has none of them. Throws ('no_access') when the token may not read
 * one: that isn't a document deleted.
 *
 * @returns {Promise<{ id: string, type: string, published: object|null, draft: object|null,
 *   release: object|null } | null>}
 */
export async function readDocument(target, token, id, { request } = {}) {
  if (!DOCUMENT_ID.test(String(id ?? ''))) return null;
  const data = await call(target, 'doc', {
    token,
    id,
    query: { includeAllVersions: true },
    request,
  });
  if (!Array.isArray(data?.documents)) {
    throw new SanityError('failed', 'Sanity didn’t answer as expected.');
  }
  if ((data.omitted ?? []).some((o) => o?.reason === 'permission')) {
    throw new SanityError(
      'no_access',
      'The token isn’t allowed to read this document. Make one with the Editor role in Sanity.',
    );
  }
  const documents = data.documents.filter(isObject);
  const published = documents.find((d) => d._id === id) ?? null;
  const draft = documents.find((d) => d._id === draftId(id)) ?? null;
  const release =
    documents.find(
      (d) => String(d._id).startsWith('versions.') && String(d._id).endsWith(`.${id}`),
    ) ?? null;
  const any = draft ?? published ?? release;
  return any ? { id, type: String(any._type ?? ''), published, draft, release } : null;
}

/** An error of a write that Sanity may have taken: the send keeps the id, so the next one finds it. */
async function keepingId(id, write) {
  try {
    await write();
  } catch (err) {
    if (err instanceof SanityError && ['unreachable', 'failed'].includes(err.code)) {
      err.documentId = id;
    }
    throw err;
  }
  return { id };
}

/** A new draft document. Its id is made here, so a write whose answer is lost can be found again. */
export async function createDraft(target, token, type, fields, { request } = {}) {
  const id = randomUUID();
  return keepingId(id, () =>
    mutate(target, token, [{ create: { ...fields, _id: draftId(id), _type: typeOf(type) } }], {
      request,
    }),
  );
}

/** What Sanity keeps on a document itself, and never takes back in another. */
const OWN = new Set(['_id', '_rev', '_updatedAt', '_system']);

/**
 * Writes a document's draft: `fields` set, `clear` emptied, the others as
 * they are. A published document without a draft gets one, a copy of what
 * people read with the page's fields over it, as Sanity Studio makes it: the
 * published one stays until the person publishes.
 *
 * @param {NonNullable<Awaited<ReturnType<typeof readDocument>>>} current readDocument's
 */
export async function updateDraft(target, token, current, fields, clear = [], { request } = {}) {
  const { id, draft } = current;
  let mutation;
  if (draft) {
    mutation = {
      patch: {
        id: draftId(id),
        // Refused when an editor changed it meanwhile.
        ...(draft._rev ? { ifRevisionID: draft._rev } : {}),
        set: fields,
        ...(clear.length ? { unset: clear } : {}),
      },
    };
  } else {
    const kept = Object.entries(current.published ?? current.release ?? {}).filter(
      ([name]) => !OWN.has(name) && !clear.includes(name),
    );
    mutation = {
      create: { ...Object.fromEntries(kept), ...fields, _id: draftId(id), _type: current.type },
    };
  }
  return keepingId(id, () => mutate(target, token, [mutation], { request }));
}
