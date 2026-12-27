import { inspect } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The harness reaches the Supabase admin client at import time.
vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { startFakeApi } = await import('../../connectors/testing.js');
const {
  apiKeyOf,
  checkCollection,
  checkSite,
  createDocument,
  isFieldName,
  listCollections,
  readCollection,
  readDocument,
  siteAddress,
  slugOf,
  updateDocument,
} = await import('./payload-cms.js');

/**
 * Payload's REST API for Send to CMS (#2162), against a fake that answers as
 * Payload does (its own code: 3.97, 2.x): a query on a field that isn't
 * there refused with every such field named, a key it doesn't know taken as
 * a visitor, drafts on and off.
 */

const KEY = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
const SIGN = { users: 'users', key: KEY };
const DOC = '675f1c2ab3d4e5f60718293a';
const LEXICAL = { root: { type: 'root', children: [] } };
const FIELDS = {
  title: 'text',
  slug: 'text',
  content: 'richText',
  notes: 'textarea',
  structuredData: 'json',
  author: 'relationship',
  meta: { title: 'text', description: 'textarea' },
};

let api;
afterEach(() => api?.close());

/**
 * What Payload's getLocalizedPaths refuses `path` as, or null when it can be queried.
 * `localized`: fields whose path gets the locale.
 */
function refusedPath(path, fields, localized) {
  const parts = path.split('.');
  let at = fields;
  let current = '';
  for (let i = 0; i < parts.length; i++) {
    const type = at[parts[i]];
    current = current ? `${current}.${parts[i]}` : parts[i];
    if (!type) return current;
    if (localized.includes(parts[i])) current += '.en';
    if (type === 'richText' || type === 'json') return null;
    // The rest is asked of the related collection, under its own name.
    if (type === 'relationship') return parts[i + 1] ?? null;
    if (typeof type === 'object') at = type;
  }
  return null;
}

/**
 * A fake Payload with one collection, posts, and its users.
 * @param {{ drafts?: boolean, docs?: object[], fields?: object, localized?: string[],
 *   access?: object | null, readable?: boolean, writes?: object }} site
 *   docs: each `{ main, draft }`, the document people see and its newest version
 */
async function payload({
  drafts = true,
  docs = [],
  fields = FIELDS,
  localized = [],
  access = {
    posts: { create: true, read: true, update: true, fields: true },
    users: { create: true, fields: true },
    pages: { read: true },
    'payload-preferences': { create: true },
  },
  open = true,
  writes = {},
  invalid = null,
} = {}) {
  const all = { ...fields, ...(drafts ? { _status: 'select' } : {}) };
  const signed = (call) => call.headers.authorization === `users API-Key ${KEY}`;
  const forbidden = {
    status: 403,
    json: { errors: [{ message: 'You are not allowed to perform this action.' }] },
  };
  const write = (id) => (call) => {
    if (!signed(call)) return forbidden;
    if (invalid) {
      return {
        status: 400,
        json: {
          errors: [
            {
              name: 'ValidationError',
              data: { collection: 'posts', errors: [{ message: 'must be unique', path: invalid }] },
              message: `The following field is invalid: ${invalid}`,
            },
          ],
        },
      };
    }
    const doc = { id, ...call.body, ...writes };
    if (!drafts) delete doc._status;
    return { status: call.method === 'POST' ? 201 : 200, json: { doc, message: 'Saved.' } };
  };
  api = await startFakeApi({
    'GET /api/users/me': (call) => ({
      json: signed(call)
        ? { user: { id: 1 }, collection: 'users', strategy: 'api-key', message: 'Account' }
        : { user: null, message: 'Account' },
    }),
    'GET /api/access': (call) => ({
      json: signed(call) ? { canAccessAdmin: true, collections: access } : { collections: {} },
    }),
    'GET /api/posts': (call) => {
      if (!open && !signed(call)) return forbidden;
      const asked = Object.keys(call.query)
        .map((name) => /^where\[(.+)\]\[exists\]$/.exec(name)?.[1])
        .filter(Boolean);
      const refused = asked
        .map((path) => refusedPath(path, all, localized))
        .filter((path) => path !== null);
      if (refused.length) {
        return {
          status: 400,
          json: {
            errors: [
              {
                name: 'QueryError',
                data: refused.map((path) => ({ path })),
                message: `The following paths cannot be queried: ${refused.join(', ')}`,
              },
            ],
          },
        };
      }
      const id = call.query['where[id][equals]'];
      const shown = docs
        .map((doc) => (call.query.draft === 'true' ? doc.draft : doc.main))
        // Drafts are for people signed in, as Payload's own template has it.
        .filter((doc) => signed(call) || doc._status === 'published')
        .filter((doc) => !id || String(doc.id) === id);
      return { json: { docs: shown.slice(0, 1), totalDocs: shown.length } };
    },
    'POST /api/posts': write(DOC),
    [`PATCH /api/posts/${DOC}`]: write(DOC),
  });
  return { site: api.origin, request: api.request };
}
const doc = (over = {}) => ({ id: DOC, title: 'Old', _status: 'draft', ...over });

describe('what a person types', () => {
  it('keeps the site’s address, without what is copied with it', () => {
    expect(siteAddress('acme.example/admin/collections/posts')).toBe('https://acme.example');
    expect(siteAddress('https://acme.example/cms/api/')).toBe('https://acme.example/cms');
    for (const bad of [
      'http://acme.example',
      'https://acme.example:3000',
      'https://u:p@acme.example',
      'ftp://x',
      '',
    ]) {
      expect(() => siteAddress(bad), bad).toThrow();
    }
  });

  it('takes a key and a slug as Payload shows them, never quoting a bad key', () => {
    expect(apiKeyOf(` ${KEY}\n`)).toBe(KEY);
    expect(() => apiKeyOf('short-secret')).toThrow(/^(?!.*short-secret)/);
    expect(slugOf('/api/blog-posts/')).toBe('blog-posts');
    for (const bad of ['../admin', 'a/b', 'posts?draft=false', '']) {
      expect(() => slugOf(bad), bad).toThrow();
    }
  });

  it('takes a field’s name or its path in a group, none Payload keeps itself', () => {
    for (const good of ['title', 'meta.title', 'seo.og.title', 'body2']) {
      expect(isFieldName(good), good).toBe(true);
    }
    for (const bad of ['_status', 'id', 'createdAt', 'a b', 'meta.', 'my-field', 'a__b', 'x][y']) {
      expect(isFieldName(bad), bad).toBe(false);
    }
  });

  it('takes no name every object has, anywhere in a path', () => {
    const builtIn = [...Object.getOwnPropertyNames(Object.prototype), 'prototype'];
    expect(builtIn).toEqual(expect.arrayContaining(['__proto__', 'constructor', 'toString']));
    for (const part of builtIn) {
      for (const bad of [part, `${part}.x`, `meta.${part}`, `meta.${part}.x`]) {
        expect(isFieldName(bad), bad).toBe(false);
      }
    }
    expect(isFieldName('constructor.prototype.polluted')).toBe(false);
    expect(isFieldName('constructorName')).toBe(true);
  });
});

describe('checkSite', () => {
  it('takes a key Payload knows, and refuses one it answers as a visitor', async () => {
    const { site, request } = await payload();
    await expect(checkSite(site, SIGN, { request })).resolves.toBeUndefined();
    await expect(
      checkSite(site, { ...SIGN, key: 'x'.repeat(36) }, { request }),
    ).rejects.toMatchObject({ code: 'auth_failed' });
  });

  it('says when the users collection has another name', async () => {
    const { site, request } = await payload();
    await expect(checkSite(site, { ...SIGN, users: 'admins' }, { request })).rejects.toMatchObject({
      code: 'no_users',
    });
    expect(api.calls.some((c) => c.headers.authorization)).toBe(false);
  });

  it('never sends the key to an address that isn’t Payload', async () => {
    for (const answer of [{ json: { ok: true } }, { text: '<html></html>' }]) {
      api = await startFakeApi({
        'GET /api/users/me': () => answer,
        'GET /api/access': () => answer,
      });
      await expect(checkSite(api.origin, SIGN, { request: api.request })).rejects.toMatchObject({
        code: 'not_payload',
      });
      expect(api.calls.some((c) => c.headers.authorization)).toBe(false);
      await api.close();
    }
    api = null;
  });

  it('reaches public addresses only, and follows no redirect', async () => {
    await expect(checkSite('https://127.0.0.1', SIGN)).rejects.toMatchObject({
      code: 'unreachable',
    });
    api = await startFakeApi({
      'GET /api/users/me': () => ({ status: 308, headers: { location: 'https://x.example/' } }),
    });
    await expect(checkSite(api.origin, SIGN, { request: api.request })).rejects.toMatchObject({
      code: 'redirect',
    });
  });
});

describe('listCollections', () => {
  it('lists those the key’s user may add to, in Payload 3’s words and 2’s', async () => {
    let { site, request } = await payload();
    expect(await listCollections(site, SIGN, { request })).toEqual([{ id: 'posts' }]);
    await api.close();
    ({ site, request } = await payload({
      access: {
        posts: { create: { permission: true }, fields: {} },
        pages: { create: { permission: false } },
      },
    }));
    expect(await listCollections(site, SIGN, { request })).toEqual([{ id: 'posts' }]);
  });

  it('is null when Payload doesn’t say, so the person types the slug', async () => {
    const { site, request } = await payload({ access: null });
    expect(await listCollections(site, SIGN, { request })).toBeNull();
  });
});

describe('readCollection', () => {
  it('finds an empty collection’s fields by their usual names', async () => {
    const { site, request } = await payload();
    expect(await readCollection(site, SIGN, 'posts', { request })).toEqual({
      id: 'posts',
      fields: [
        { id: 'title', type: 'text' },
        { id: 'content', type: 'unknown' },
        { id: 'slug', type: 'text' },
        { id: 'meta.title', type: 'text' },
        { id: 'meta.description', type: 'text' },
        { id: 'structuredData', type: 'unknown' },
      ],
    });
  });

  it('tells the kinds apart by a document, and finds its own names', async () => {
    const draft = doc({
      content: LEXICAL,
      structuredData: { a: 1 },
      notes: 'x',
      author: DOC,
      meta: { title: null },
    });
    const { site, request } = await payload({ docs: [{ main: draft, draft }] });
    const { fields } = await readCollection(site, SIGN, 'posts', { request });
    expect(Object.fromEntries(fields.map((f) => [f.id, f.type]))).toEqual({
      title: 'text',
      content: 'richtext',
      slug: 'text',
      'meta.title': 'text',
      'meta.description': 'text',
      structuredData: 'json',
      notes: 'text',
    });
  });

  it('finds the names in the permissions, and reads localized fields', async () => {
    const { site, request } = await payload({
      fields: { ...FIELDS, leadParagraph: 'text' },
      localized: ['title', 'content', 'meta'],
      access: { posts: { create: true, fields: { leadParagraph: true, meta: { fields: {} } } } },
    });
    const { fields } = await readCollection(site, SIGN, 'posts', { request });
    expect(fields).toEqual(
      expect.arrayContaining([
        { id: 'title', type: 'text' },
        { id: 'content', type: 'unknown' },
        { id: 'meta.title', type: 'text' },
        { id: 'leadParagraph', type: 'text' },
      ]),
    );
    expect(fields.some((f) => f.id === 'seo.title')).toBe(false);
  });

  it('is refused with drafts off, with documents or none, and nothing is written', async () => {
    const main = doc();
    delete main._status;
    for (const docs of [[], [{ main, draft: main }]]) {
      const { site, request } = await payload({ drafts: false, docs });
      await expect(readCollection(site, SIGN, 'posts', { request })).rejects.toMatchObject({
        code: 'no_drafts',
      });
      expect(api.calls.every((c) => c.method === 'GET')).toBe(true);
      await api.close();
    }
    api = null;
  });

  it('is refused when the answer doesn’t tell the names apart', async () => {
    for (const answer of [
      { json: { docs: [] } },
      { status: 400, json: { errors: [{ message: 'Bad request' }] } },
    ]) {
      api = await startFakeApi({
        'GET /api/posts': (call) => (call.query.sort ? { json: { docs: [] } } : answer),
      });
      await expect(
        readCollection(api.origin, SIGN, 'posts', { request: api.request }),
      ).rejects.toMatchObject({ code: 'unverified' });
      await api.close();
    }
    api = null;
  });

  it('takes a name the person typed, and says when the collection hasn’t it', async () => {
    const { site, request } = await payload();
    const { fields } = await readCollection(site, SIGN, 'posts', { request, extra: ['notes'] });
    expect(fields[0]).toEqual({ id: 'notes', type: 'text' });
    await expect(
      readCollection(site, SIGN, 'posts', { request, extra: ['bodyText'] }),
    ).rejects.toMatchObject({ code: 'no_field', message: expect.stringContaining('bodyText') });
  });

  it('leaves the old Slate editor’s fields out, and says why when one is asked for', async () => {
    const draft = doc({ content: [{ children: [{ text: 'Hi' }] }] });
    const { site, request } = await payload({ docs: [{ main: draft, draft }] });
    const { fields } = await readCollection(site, SIGN, 'posts', { request });
    expect(fields.some((f) => f.id === 'content')).toBe(false);
    await expect(
      readCollection(site, SIGN, 'posts', { request, extra: ['content'] }),
    ).rejects.toMatchObject({ code: 'old_editor' });
  });

  it('says when there’s no such collection, and when the key is no longer known', async () => {
    const { site, request } = await payload({ open: false });
    await expect(readCollection(site, SIGN, 'articles', { request })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      readCollection(site, { ...SIGN, key: 'x'.repeat(36) }, 'posts', { request }),
    ).rejects.toMatchObject({ code: 'auth_failed' });
  });
});

describe('checkCollection', () => {
  const picked = [
    { id: 'title', type: 'text' },
    { id: 'content', type: 'richtext' },
    { id: 'meta.title', type: 'text' },
  ];
  it('passes a collection as it was picked, in one read', async () => {
    const { site, request } = await payload();
    await expect(
      checkCollection(site, SIGN, 'posts', picked, { request }),
    ).resolves.toBeUndefined();
    expect(api.calls).toHaveLength(1);
  });

  it('refuses a stored path out of the document before calling Payload', async () => {
    const { site, request } = await payload();
    for (const id of ['constructor.prototype.polluted', '__proto__.polluted', 'toString']) {
      await expect(
        checkCollection(site, SIGN, 'posts', [...picked, { id, type: 'text' }], { request }),
      ).rejects.toMatchObject({ code: 'no_field' });
    }
    expect(api.calls).toHaveLength(0);
  });

  it('refuses one with drafts off since, a field gone, or of another kind', async () => {
    for (const [change, code] of [
      [{ drafts: false }, 'no_drafts'],
      [{ fields: { ...FIELDS, meta: undefined } }, 'no_field'],
      [{ fields: { ...FIELDS, content: 'text' } }, 'no_field'],
    ]) {
      const { site, request } = await payload(change);
      await expect(checkCollection(site, SIGN, 'posts', picked, { request })).rejects.toMatchObject(
        { code },
      );
      await api.close();
    }
    api = null;
  });
});

describe('documents', () => {
  it('writes a draft, asked for in the address and in the document', async () => {
    const { site, request } = await payload();
    expect(await createDocument(site, SIGN, 'posts', { title: 'New' }, { request })).toEqual({
      id: DOC,
    });
    expect(await updateDocument(site, SIGN, 'posts', DOC, { title: 'Newer' }, { request })).toEqual(
      { id: DOC },
    );
    expect(api.calls.map((c) => [c.method, c.query, c.body])).toEqual([
      ['POST', { draft: 'true', depth: '0' }, { title: 'New', _status: 'draft' }],
      ['PATCH', { draft: 'true', depth: '0' }, { title: 'Newer', _status: 'draft' }],
    ]);
    expect(api.calls[0].headers.authorization).toBe(`users API-Key ${KEY}`);
  });

  it('says when the site published it by itself, and which document', async () => {
    for (const change of [{ writes: { _status: 'published' } }, { drafts: false }]) {
      const { site, request } = await payload(change);
      await expect(
        createDocument(site, SIGN, 'posts', { title: 'New' }, { request }),
      ).rejects.toMatchObject({ code: 'went_live', documentId: DOC });
      await api.close();
    }
    api = null;
  });

  it('says when Payload dropped a field the page needs', async () => {
    const { site, request } = await payload({ writes: { content: undefined } });
    await expect(
      createDocument(
        site,
        SIGN,
        'posts',
        { title: 'New', content: LEXICAL },
        { request, must: ['title', 'content'] },
      ),
    ).rejects.toMatchObject({
      code: 'not_kept',
      documentId: DOC,
      message: expect.stringContaining('content'),
    });
  });

  it('names the field Payload refuses, and only its name', async () => {
    const { site, request } = await payload({ invalid: 'slug' });
    const err = await createDocument(site, SIGN, 'posts', { slug: 'a' }, { request }).catch(
      (e) => e,
    );
    expect(err).toMatchObject({ code: 'refused', status: 400 });
    expect(err.message).toMatch(/^Payload refused slug\./);
    expect(err.message).not.toContain('must be unique');
    expect(inspect(err)).not.toContain(KEY);
  });

  it('tells a key no longer known from a user not allowed', async () => {
    const { site, request } = await payload();
    await expect(
      createDocument(site, { ...SIGN, key: 'x'.repeat(36) }, 'posts', {}, { request }),
    ).rejects.toMatchObject({ code: 'auth_failed' });
    await api.close();
    api = await startFakeApi({
      'POST /api/posts': () => ({ status: 403, json: {} }),
      'GET /api/users/me': () => ({ json: { user: { id: 1 } } }),
    });
    await expect(
      createDocument(api.origin, SIGN, 'posts', {}, { request: api.request }),
    ).rejects.toMatchObject({ code: 'no_access' });
  });

  it('reads a document as a draft, published (a newer draft waiting or not), or gone', async () => {
    let { site, request } = await payload({ docs: [{ main: doc(), draft: doc() }] });
    expect(await readDocument(site, SIGN, 'posts', DOC, { request })).toEqual({
      id: DOC,
      published: false,
    });
    expect(await readDocument(site, SIGN, 'posts', '42', { request })).toBeNull();
    await api.close();
    ({ site, request } = await payload({
      docs: [{ main: doc({ id: 42, _status: 'published' }), draft: doc({ id: 42 }) }],
    }));
    expect(await readDocument(site, SIGN, 'posts', '42', { request })).toEqual({
      id: '42',
      published: true,
    });
  });

  it('never calls a draft gone because the key isn’t known any more', async () => {
    const { site, request } = await payload({ docs: [{ main: doc(), draft: doc() }] });
    await expect(
      readDocument(site, { ...SIGN, key: 'x'.repeat(36) }, 'posts', DOC, { request }),
    ).rejects.toMatchObject({ code: 'auth_failed' });
    await expect(readDocument(site, SIGN, 'articles', DOC, { request })).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
