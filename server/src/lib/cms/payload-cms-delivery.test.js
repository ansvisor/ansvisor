import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Send to CMS to Payload (#2162; 00737): a page goes to the brand's Payload
 * as a draft document of the collection picked, its parts in the fields
 * mapped, or updates the document its last send made there; never where
 * Payload would publish it.
 */

let previous;
const queries = [];
const updates = [];
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const q = { table, filters: [] };
      const chain = {
        select: () => chain,
        eq: (col, value) => (q.filters.push(['eq', col, value]), chain),
        neq: (col, value) => (q.filters.push(['neq', col, value]), chain),
        not: () => chain,
        order: () => chain,
        limit: () => chain,
        update: (row) => (updates.push({ table, row, filters: q.filters }), chain),
        maybeSingle: async () => {
          queries.push(q);
          return { data: previous ? { id: 'old', external_id: previous } : null, error: null };
        },
        then: (resolve) => resolve({ data: null, error: null }),
      };
      return chain;
    },
  },
}));
const logged = [];
vi.mock('../logger.js', () => ({
  logger: { warn: (...args) => logged.push(JSON.stringify(args)) },
}));
let credentials;
vi.mock('./credentials.js', () => ({ readCmsCredentials: async () => credentials }));
const cms = {
  checkCollection: vi.fn(),
  createDocument: vi.fn(),
  readDocument: vi.fn(),
  updateDocument: vi.fn(),
};
vi.mock('./payload-cms.js', async (importOriginal) => ({
  ...(await importOriginal()),
  checkCollection: (...args) => cms.checkCollection(...args),
  createDocument: (...args) => cms.createDocument(...args),
  readDocument: (...args) => cms.readDocument(...args),
  updateDocument: (...args) => cms.updateDocument(...args),
}));

const { payloadCmsFields, sendToPayloadCms } = await import('./payload-cms-delivery.js');
const { PayloadCmsError } = await import('./payload-cms.js');

const SITE = 'https://acme.example';
const KEY = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
const SIGN = { users: 'users', key: KEY };
const MAP = {
  title: { id: 'title', type: 'text' },
  body: { id: 'content', type: 'richtext' },
  slug: { id: 'slug', type: 'text' },
  metaTitle: { id: 'meta.title', type: 'text' },
  metaDescription: { id: 'meta.description', type: 'text' },
  jsonLd: { id: 'structuredData', type: 'json' },
};
const connection = {
  id: 'cn1',
  brand_id: 'b1',
  site_url: SITE,
  account: 'users',
  collection_id: 'posts',
  field_map: { fields: MAP, liveUrl: 'https://acme.example/blog/{slug}' },
  updated_at: '2026-12-27T09:00:00Z',
};
/** Paths a field map must never hold, that lead to what every object shares. */
const BAD_PATHS = [
  'constructor.prototype.polluted',
  'meta.constructor.prototype.polluted',
  'content.root.constructor.prototype.polluted',
  'constructor.polluted',
  '__proto__.polluted',
  'meta.__proto__.polluted',
  '__proto__.toString',
  'toString.constructor.prototype.polluted',
];
const PAGE = {
  draftId: 'dr1',
  title: 'Cold brew at home',
  slug: 'cold-brew-at-home',
  metaTitle: '',
  metaDescription: 'How to make it.',
};
const HTML = '<h2>Why</h2><p>Smooth.</p><img src="https://x/y.png">';
const JSON_LD = [{ '@type': 'Article', name: 'a</script>' }];
const send = (over = {}) =>
  sendToPayloadCms({
    delivery: { id: 'd2' },
    page: PAGE,
    html: HTML,
    jsonLd: JSON_LD,
    connection: { ...connection, ...over },
  });

beforeEach(() => {
  previous = null;
  credentials = { key: KEY };
  queries.length = 0;
  updates.length = 0;
  logged.length = 0;
  cms.checkCollection.mockReset().mockResolvedValue(undefined);
  cms.createDocument.mockReset().mockResolvedValue({ id: 'new1' });
  cms.readDocument.mockReset().mockResolvedValue({ id: 'old1', published: false });
  cms.updateDocument.mockReset().mockResolvedValue({ id: 'old1' });
});

describe('payloadCmsFields', () => {
  it('puts each mapped part in its field, those in a group together', () => {
    const { data, images } = payloadCmsFields(PAGE, HTML, JSON_LD, MAP);
    expect(data).toEqual({
      title: 'Cold brew at home',
      slug: 'cold-brew-at-home',
      meta: { title: 'Cold brew at home', description: 'How to make it.' },
      content: { root: expect.objectContaining({ type: 'root' }) },
      structuredData: { '@type': 'Article', name: 'a</script>' },
    });
    expect(images).toBe(1);
  });

  it('sends Markdown to a text body, and JSON-LD as text to a text field', () => {
    const { data, images } = payloadCmsFields(PAGE, HTML, JSON_LD, {
      ...MAP,
      body: { id: 'markdown', type: 'text' },
      jsonLd: { id: 'schema', type: 'text' },
    });
    expect(data.markdown).toContain('## Why');
    expect(images).toBe(0);
    expect(data.schema).toBe('{"@type":"Article","name":"a\\u003c/script>"}');
  });

  it('leaves empty parts out, but empties the JSON-LD of a page without any', () => {
    const { data } = payloadCmsFields({ ...PAGE, slug: '', metaDescription: '' }, HTML, [], MAP);
    expect(data).not.toHaveProperty('slug');
    expect(data.meta).toEqual({ title: 'Cold brew at home' });
    expect(data.structuredData).toBeNull();
  });

  it('writes the same JSON as before, groups in the order they are mapped', () => {
    const { data } = payloadCmsFields(PAGE, HTML, [], {
      ...MAP,
      body: { id: 'markdown', type: 'text' },
    });
    expect(JSON.stringify({ ...data, _status: 'draft' })).toBe(
      JSON.stringify({
        title: 'Cold brew at home',
        markdown: data.markdown,
        slug: 'cold-brew-at-home',
        meta: { title: 'Cold brew at home', description: 'How to make it.' },
        structuredData: null,
        _status: 'draft',
      }),
    );
  });

  it('never writes outside the document, whatever path is stored', () => {
    const before = Object.getOwnPropertyNames(Object.prototype);
    const { toString } = Object.prototype;
    for (const id of BAD_PATHS) {
      for (const role of ['title', 'body', 'metaDescription', 'jsonLd']) {
        const map = { ...MAP, [role]: { id, type: 'text' } };
        payloadCmsFields(PAGE, HTML, JSON_LD, map);
        expect({}.polluted, `${role}: ${id}`).toBeUndefined();
      }
    }
    expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(before);
    expect(Object.prototype.toString).toBe(toString);
    expect(Object.polluted).toBeUndefined();
  });
});

describe('sendToPayloadCms', () => {
  it('creates a draft document for a page never sent there, the collection checked first', async () => {
    expect(await send()).toEqual({
      taken: true,
      externalId: 'new1',
      collectionId: `${SITE}/api/posts`,
      updated: false,
      live: false,
      changed: { images: 1 },
    });
    expect(cms.checkCollection).toHaveBeenCalledWith(SITE, SIGN, 'posts', Object.values(MAP), {
      request: undefined,
    });
    expect(cms.createDocument).toHaveBeenCalledWith(SITE, SIGN, 'posts', expect.any(Object), {
      request: undefined,
      must: ['title', 'content'],
    });
    expect(queries[0].filters).toEqual(
      expect.arrayContaining([
        ['eq', 'target', 'payload_cms'],
        ['eq', 'target_collection', `${SITE}/api/posts`],
      ]),
    );
  });

  it('updates the draft its last send made, a published one too, which then waits', async () => {
    previous = 'old1';
    expect(await send()).toMatchObject({ externalId: 'old1', updated: true, live: false });
    cms.readDocument.mockResolvedValue({ id: 'old1', published: true });
    expect(await send()).toMatchObject({ externalId: 'old1', updated: true, live: true });
    expect(cms.createDocument).not.toHaveBeenCalled();
  });

  it('makes a new document when the last one is gone', async () => {
    previous = 'old1';
    cms.readDocument.mockResolvedValue(null);
    expect(await send()).toMatchObject({ externalId: 'new1', updated: false, live: false });
    expect(cms.updateDocument).not.toHaveBeenCalled();
  });

  it('writes nothing where Payload would publish it, can’t be told, or lacks a field', async () => {
    for (const code of ['no_drafts', 'unverified', 'no_field']) {
      cms.checkCollection.mockRejectedValue(new PayloadCmsError(code, `Because ${code}.`));
      expect(await send()).toEqual({ taken: false, failure: `Because ${code}.` });
    }
    expect(cms.createDocument).not.toHaveBeenCalled();
    expect(cms.updateDocument).not.toHaveBeenCalled();
  });

  it('keeps a document the site published by itself, so the next send finds it', async () => {
    const err = new PayloadCmsError('went_live', 'Published by itself.');
    err.documentId = 'new1';
    cms.createDocument.mockRejectedValue(err);
    expect(await send()).toEqual({
      taken: false,
      failure: 'Published by itself.',
      externalId: 'new1',
      collectionId: `${SITE}/api/posts`,
    });
  });

  it('marks the connection when the key is refused, or can’t be read', async () => {
    cms.checkCollection.mockRejectedValue(new PayloadCmsError('auth_failed', 'Refused.'));
    expect(await send()).toEqual({ taken: false, failure: 'Refused.', refused: true });
    expect(updates[0]).toMatchObject({ row: { status: 'auth_failed' } });
    credentials = null;
    expect(await send()).toMatchObject({ taken: false, refused: true });
  });

  it('refuses before calling Payload without a collection picked', async () => {
    expect(await send({ collection_id: null })).toMatchObject({ taken: false });
    expect(cms.checkCollection).not.toHaveBeenCalled();
  });

  it('refuses a stored field map with a path out of the document, sending nothing', async () => {
    const real = await vi.importActual('./payload-cms.js');
    cms.checkCollection.mockImplementation(real.checkCollection);
    for (const id of BAD_PATHS) {
      const fields = { ...MAP, slug: { id, type: 'text' } };
      expect(await send({ field_map: { ...connection.field_map, fields } }), id).toEqual({
        taken: false,
        failure: expect.stringContaining('has no field'),
      });
      expect({}.polluted, id).toBeUndefined();
    }
    expect(cms.createDocument).not.toHaveBeenCalled();
    expect(cms.updateDocument).not.toHaveBeenCalled();
  });

  it('never puts what went wrong, or the key, in the log', async () => {
    cms.createDocument.mockRejectedValue(new Error(`boom ${KEY}`));
    expect(await send()).toEqual({ taken: false, failure: 'Payload could not be reached' });
    expect(logged.join()).not.toContain(KEY);
  });
});
