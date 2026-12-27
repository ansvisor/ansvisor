import { afterEach, describe, expect, it, vi } from 'vitest';

// The harness reaches the Supabase admin client at import time.
vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { startFakeApi } = await import('../../connectors/testing.js');
const {
  checkSite,
  createItem,
  listCollections,
  readItem,
  readTarget,
  siteAddress,
  tokenOf,
  updateItem,
} = await import('./directus.js');

/**
 * Directus's REST API for Send to CMS (#2163), against a fake that answers
 * as Directus does (its API reference and its own code, 12.8): 401 to a
 * token it doesn't know, 403 to one not allowed and to a collection it
 * hasn't, 204 to a write whose item the token can't read.
 */

const TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z';
const ID = '5e1b8f0a-3c56-4b7e-9d8f-2a1c0b9e7d6f';

const field = (collection, name, type, meta = {}, schema = {}) => ({
  collection,
  field: name,
  type,
  schema: { name, table: collection, is_primary_key: false, max_length: null, ...schema },
  meta: { collection, field: name, interface: 'input', readonly: false, options: null, ...meta },
});
const STATUS = {
  interface: 'select-dropdown',
  options: {
    choices: [
      { text: '$t:published', value: 'published' },
      { text: '$t:draft', value: 'draft' },
      { text: '$t:archived', value: 'archived' },
    ],
  },
};
const fieldsOf = (collection) => [
  field(collection, 'id', 'uuid', { readonly: true }, { is_primary_key: true }),
  field(collection, 'status', 'string', STATUS, { max_length: 255 }),
  field(collection, 'title', 'string', {}, { max_length: 120 }),
  field(collection, 'slug', 'string', {}, { max_length: 255 }),
  field(collection, 'body', 'text', { interface: 'input-rich-text-html' }),
  field(collection, 'notes', 'text', { interface: 'input-rich-text-md' }),
  field(collection, 'summary', 'text', { interface: 'input-multiline' }),
  field(collection, 'structured', 'json', { interface: 'input-code' }),
  field(collection, 'content', 'json', { interface: 'input-block-editor' }),
  field(collection, 'labels', 'json', { interface: 'tags' }),
  field(collection, 'color', 'string', { interface: 'select-color' }),
  field(collection, 'date_created', 'timestamp', { interface: 'datetime', readonly: true }),
  { collection, field: 'author', type: 'alias', schema: null, meta: { interface: 'list-m2m' } },
];
const COLLECTIONS = [
  { collection: 'directus_users', meta: { singleton: false }, schema: { name: 'directus_users' } },
  { collection: 'blog', meta: { singleton: false }, schema: null },
  { collection: 'home', meta: { singleton: true }, schema: { name: 'home' } },
  { collection: 'articles', meta: { singleton: false }, schema: { name: 'articles' } },
];

let api;
afterEach(() => api?.close());

/**
 * A fake Directus with one collection for pages, articles.
 * @param {{ fields?: object[], rows?: object[], flow?: string, reads?: boolean }} project
 *   flow: the status its own flow gives an item written; reads: its items can be read back
 */
async function directus({ fields = fieldsOf('articles'), rows = [], flow, reads = true } = {}) {
  const signed = (handler) => (call) =>
    call.headers.authorization === `Bearer ${TOKEN}`
      ? handler(call)
      : { status: 401, json: { errors: [{ extensions: { code: 'INVALID_CREDENTIALS' } }] } };
  const written = (item) =>
    reads
      ? { json: { data: { id: item.id, status: flow ?? item.status } } }
      : { status: 204, text: '' };
  api = await startFakeApi({
    'GET /server/info': () => ({ json: { data: { project: { project_name: 'Acme' } } } }),
    'GET /users/me': signed(() => ({ json: { data: { id: 'u1' } } })),
    'GET /collections': signed(() => ({ json: { data: COLLECTIONS } })),
    'GET /fields': signed(() => ({ json: { data: [...fields, ...fieldsOf('home')] } })),
    'GET /fields/articles': signed(() => ({ json: { data: fields } })),
    'GET /fields/secret': signed(() => ({ status: 403, json: { errors: [] } })),
    'GET /items/articles': signed(({ query }) => {
      const id = JSON.parse(query.filter)._and[0].id._eq;
      return { json: { data: rows.filter((r) => String(r.id) === id) } };
    }),
    'POST /items/articles': signed(({ body }) => written({ id: ID, ...body })),
    [`PATCH /items/articles/${ID}`]: signed(() => written({ id: ID, status: 'draft' })),
  });
  return { site: api.origin, request: api.request };
}
const MAP = {
  fields: { title: { id: 'title' }, body: { id: 'body' } },
  status: { field: 'status', draft: 'draft', published: 'published' },
};
const TARGET = { key: 'id', status: MAP.status, fields: {} };

describe('what a person types', () => {
  it('keeps the project’s address, without what is copied with it', () => {
    expect(siteAddress('cms.acme.example/admin/content/articles')).toBe('https://cms.acme.example');
    expect(siteAddress('https://acme.example/cms/items/articles')).toBe('https://acme.example/cms');
    for (const bad of [
      'http://cms.acme.example',
      'https://cms.acme.example:8055',
      'https://u:p@cms.acme.example',
      'ftp://x',
      '',
    ]) {
      expect(() => siteAddress(bad), bad).toThrow();
    }
  });

  it('takes a token as Directus shows it, never quoting a bad one', () => {
    expect(tokenOf(` ${TOKEN}\n`)).toBe(TOKEN);
    expect(() => tokenOf('short-secret')).toThrow(/^(?!.*short-secret)/);
  });
});

describe('checkSite', () => {
  it('takes a token Directus knows, and refuses another', async () => {
    const { site, request } = await directus();
    await expect(checkSite(site, TOKEN, { request })).resolves.toBeUndefined();
    await expect(checkSite(site, 'x'.repeat(32), { request })).rejects.toMatchObject({
      code: 'auth_failed',
    });
  });

  it('never sends the token to an address that isn’t Directus', async () => {
    api = await startFakeApi({ 'GET /server/info': () => ({ json: { data: { name: 'x' } } }) });
    await expect(checkSite(api.origin, TOKEN, { request: api.request })).rejects.toMatchObject({
      code: 'not_directus',
    });
    expect(api.calls.some((c) => c.headers.authorization)).toBe(false);
  });

  it('follows no redirect, and reaches public addresses only', async () => {
    api = await startFakeApi({
      'GET /server/info': () => ({ status: 302, headers: { location: 'https://other.example' } }),
    });
    await expect(checkSite(api.origin, TOKEN, { request: api.request })).rejects.toMatchObject({
      code: 'redirect',
    });
    await expect(checkSite('https://127.0.0.1', TOKEN)).rejects.toMatchObject({
      code: 'unreachable',
    });
  });
});

describe('listCollections', () => {
  it('lists the project’s own collections, with the fields a page can go to', async () => {
    const { site, request } = await directus();
    expect(await listCollections(site, TOKEN, { request })).toEqual([
      {
        id: 'articles',
        key: 'id',
        fields: [
          { id: 'title', type: 'string', max: 120 },
          { id: 'slug', type: 'string', max: 255 },
          { id: 'body', type: 'html' },
          { id: 'notes', type: 'markdown' },
          { id: 'summary', type: 'text' },
          { id: 'structured', type: 'json' },
        ],
        statuses: [{ id: 'status', values: ['published', 'draft', 'archived'] }],
      },
    ]);
  });

  it('leaves out a field named as what every object has, and a dotted path', async () => {
    const before = Object.getOwnPropertyNames(Object.prototype);
    const names = ['__proto__', 'constructor', 'toString', 'constructor.prototype.x', 'a.b'];
    const { site, request } = await directus({
      fields: [
        ...fieldsOf('articles'),
        ...names.flatMap((name) => [
          field('articles', name, 'json', { interface: 'input-code' }),
          field('articles', name, 'string', STATUS),
        ]),
      ],
    });
    const [articles] = await listCollections(site, TOKEN, { request });
    const offered = [...articles.fields, ...articles.statuses].map((f) => f.id);
    for (const name of names) {
      expect(offered).not.toContain(name);
      const map = { ...MAP, fields: { ...MAP.fields, jsonLd: { id: name } } };
      await expect(
        readTarget(site, TOKEN, 'articles', map, { request }),
        name,
      ).rejects.toMatchObject({ code: 'invalid_field' });
    }
    expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(before);
  });
});

describe('readTarget', () => {
  const read = async (fields, map = MAP) => {
    const { site, request } = await directus({ fields });
    return readTarget(site, TOKEN, 'articles', map, { request });
  };

  it('gives the fields as they are now', async () => {
    expect(await read()).toEqual({
      key: 'id',
      status: MAP.status,
      fields: {
        title: { id: 'title', type: 'string', max: 120 },
        body: { id: 'body', type: 'html' },
      },
    });
  });

  it('refuses a collection where nothing tells a draft', async () => {
    const all = fieldsOf('articles');
    const without = all.filter((f) => f.field !== 'status');
    // A status typed by hand says nothing about its values; one value is no choice.
    const typed = [...without, field('articles', 'status', 'string')];
    const one = [
      ...without,
      field('articles', 'status', 'string', {
        ...STATUS,
        options: { choices: [{ text: 'Live', value: 'published' }] },
      }),
    ];
    for (const fields of [without, typed, one]) {
      await expect(read(fields)).rejects.toMatchObject({ code: 'no_status' });
      await api.close();
    }
    api = null;
  });

  it('refuses when a value or a field picked is gone, or the status was never picked', async () => {
    for (const status of [
      { ...MAP.status, draft: 'in_review' },
      { ...MAP.status, published: 'live' },
      { ...MAP.status, field: 'state' },
      { ...MAP.status, published: 'draft' },
      undefined,
    ]) {
      await expect(read(undefined, { ...MAP, status })).rejects.toMatchObject({
        code: 'no_status',
      });
      await api.close();
    }
    await expect(
      read(undefined, { ...MAP, fields: { ...MAP.fields, slug: { id: 'permalink' } } }),
    ).rejects.toMatchObject({ code: 'invalid_field' });
  });

  it('says when the token isn’t allowed to read it', async () => {
    const { site, request } = await directus();
    await expect(readTarget(site, TOKEN, 'secret', MAP, { request })).rejects.toMatchObject({
      code: 'no_access',
    });
  });
});

describe('items', () => {
  it('makes a new item with the draft status, and leaves an old one’s alone', async () => {
    const { site, request } = await directus();
    expect(
      await createItem(site, TOKEN, 'articles', TARGET, { title: 'New' }, { request }),
    ).toEqual({ id: ID });
    expect(
      await updateItem(site, TOKEN, 'articles', TARGET, ID, { title: 'Newer' }, { request }),
    ).toEqual({ id: ID });
    expect(api.calls.map((c) => [c.method, c.query, c.body])).toEqual([
      ['POST', { fields: 'id,status' }, { title: 'New', status: 'draft' }],
      ['PATCH', { fields: 'id,status' }, { title: 'Newer' }],
    ]);
  });

  it('says when the project changed the status by itself, and which item it is', async () => {
    const { site, request } = await directus({ flow: 'published' });
    await expect(
      createItem(site, TOKEN, 'articles', TARGET, { title: 'New' }, { request }),
    ).rejects.toMatchObject({ code: 'went_live', itemId: ID });
  });

  it('says when the item written can’t be read back', async () => {
    const { site, request } = await directus({ reads: false });
    await expect(
      createItem(site, TOKEN, 'articles', TARGET, { title: 'New' }, { request }),
    ).rejects.toMatchObject({ code: 'no_access' });
  });

  it('reads an item’s status, or that it’s gone, asking anew each time', async () => {
    const { site, request } = await directus({ rows: [{ id: 7, status: 'published' }] });
    const ask = (id) =>
      readItem(site, TOKEN, 'articles', { key: 'id', field: 'status', id }, { request });
    expect(await ask('7')).toEqual({ id: '7', status: 'published' });
    expect(await ask('8')).toBeNull();
    await ask('7');
    // Directus may answer a question it was asked before from its cache.
    expect(new Set(api.calls.map((c) => c.query.filter)).size).toBe(3);
    await expect(
      readItem(
        site,
        'x'.repeat(32),
        'articles',
        { key: 'id', field: 'status', id: '7' },
        { request },
      ),
    ).rejects.toMatchObject({ code: 'auth_failed' });
  });
});
