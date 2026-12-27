import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Send to CMS to Sanity (#2160; 00738): a page goes to the brand's dataset as
 * a draft document of the type picked, its parts in the fields mapped, or
 * updates the draft of the document its last send made there.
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
const api = { createDraft: vi.fn(), readDocument: vi.fn(), updateDraft: vi.fn() };
vi.mock('./sanity.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createDraft: (...args) => api.createDraft(...args),
  readDocument: (...args) => api.readDocument(...args),
  updateDraft: (...args) => api.updateDraft(...args),
}));

const { sendToSanity, sanityFields } = await import('./sanity-delivery.js');
const { SanityError } = await import('./sanity.js');

const TARGET = { projectId: 'abc12345', dataset: 'production' };
const COLLECTION = 'abc12345/production/post';
const TOKEN = `sk${'a1B2c3D4'.repeat(20)}`;
const MAP = {
  title: { id: 'title', type: 'text' },
  body: { id: 'body', type: 'blocks' },
  slug: { id: 'slug', type: 'slug' },
  excerpt: { id: 'summary', type: 'text' },
  jsonLd: { id: 'structured', type: 'text' },
};
const connection = {
  id: 'cn1',
  brand_id: 'b1',
  site_id: 'abc12345',
  account: 'production',
  collection_id: 'post',
  field_map: { fields: MAP, liveUrl: 'https://acme.example/blog/{slug}' },
  updated_at: '2026-12-27T09:00:00Z',
};
const PAGE = {
  draftId: 'dr1',
  title: 'Cold brew at home',
  slug: 'cold-brew-at-home',
  metaTitle: '',
  metaDescription: 'How to make it.',
};
const HTML = '<h2>Why</h2><p>Smooth.</p><img src="https://x/y.png">';
const JSON_LD = [{ '@type': 'Article', name: 'a</script>' }];
const DRAFT = { id: 'old1', type: 'post', published: null, draft: { _rev: 'r1' }, release: null };
const send = (over = {}) =>
  sendToSanity({
    delivery: { id: 'd2' },
    page: PAGE,
    html: HTML,
    jsonLd: JSON_LD,
    connection: { ...connection, ...over },
  });

beforeEach(() => {
  previous = null;
  credentials = { token: TOKEN };
  queries.length = 0;
  updates.length = 0;
  logged.length = 0;
  api.createDraft.mockReset().mockResolvedValue({ id: 'new1' });
  api.readDocument.mockReset().mockResolvedValue(DRAFT);
  api.updateDraft.mockReset().mockResolvedValue({ id: 'old1' });
});

describe('sanityFields', () => {
  it('puts each mapped part in its field: Portable Text, a slug, text', () => {
    const { fields, clear, images } = sanityFields(PAGE, HTML, JSON_LD, MAP);
    expect(fields).toMatchObject({
      title: 'Cold brew at home',
      slug: { _type: 'slug', current: 'cold-brew-at-home' },
      summary: 'How to make it.',
      structured: '{"@type":"Article","name":"a\\u003c/script>"}',
    });
    expect(fields.body.map((b) => b.style)).toEqual(['h2', 'normal']);
    expect(Object.keys(fields)).toHaveLength(5);
    expect(clear).toEqual([]);
    expect(images).toBe(1);
  });

  it('never reaches a prototype, whatever name the map holds', () => {
    const { fields } = sanityFields(PAGE, HTML, JSON_LD, {
      title: { id: 'constructor', type: 'text' },
      body: { id: '__proto__', type: 'blocks' },
      slug: { id: 'constructor.prototype.x', type: 'slug' },
    });
    expect(Object.getPrototypeOf(fields)).toBeNull();
    expect(Object.keys(fields).sort()).toEqual([
      '__proto__',
      'constructor',
      'constructor.prototype.x',
    ]);
    expect({}.x).toBeUndefined();
    expect({}.constructor).toBe(Object);
  });

  it('sends Markdown to a text body, and a slug as text to a text field', () => {
    const { fields, images } = sanityFields(PAGE, HTML, JSON_LD, {
      ...MAP,
      body: { id: 'content', type: 'text' },
      slug: { id: 'path', type: 'text' },
    });
    expect(fields.content).toContain('## Why');
    expect(fields.path).toBe('cold-brew-at-home');
    expect(images).toBe(0);
  });

  it('clears the JSON-LD of a page without any, and leaves out other empty parts', () => {
    const { fields, clear } = sanityFields({ ...PAGE, metaDescription: '' }, HTML, [], MAP);
    expect(clear).toEqual(['structured']);
    expect(fields).not.toHaveProperty('structured');
    expect(fields).not.toHaveProperty('summary');
  });
});

describe('sendToSanity', () => {
  it('creates a draft document for a page never sent there', async () => {
    expect(await send()).toEqual({
      taken: true,
      externalId: 'new1',
      collectionId: COLLECTION,
      updated: false,
      live: false,
      changed: { images: 1 },
    });
    expect(api.createDraft).toHaveBeenCalledWith(TARGET, TOKEN, 'post', expect.any(Object), {
      request: undefined,
    });
    expect(queries).toHaveLength(1);
    expect(queries[0].filters).toEqual(
      expect.arrayContaining([
        ['eq', 'target', 'sanity'],
        ['eq', 'target_collection', COLLECTION],
      ]),
    );
  });

  it('updates the draft its last send made', async () => {
    previous = 'old1';
    expect(await send()).toMatchObject({ externalId: 'old1', updated: true, live: false });
    expect(api.updateDraft).toHaveBeenCalledWith(
      TARGET,
      TOKEN,
      DRAFT,
      expect.any(Object),
      [],
      expect.any(Object),
    );
    expect(api.createDraft).not.toHaveBeenCalled();
  });

  it('writes the draft of a published document, and says it waits', async () => {
    previous = 'old1';
    api.readDocument.mockResolvedValue({ ...DRAFT, published: { _type: 'post' }, draft: null });
    expect(await send()).toMatchObject({ externalId: 'old1', updated: true, live: true });
  });

  it('makes a new document when the last one is gone, or is of another type', async () => {
    previous = 'old1';
    for (const found of [null, { ...DRAFT, type: 'page' }]) {
      api.readDocument.mockResolvedValue(found);
      expect(await send()).toMatchObject({ externalId: 'new1', updated: false, live: false });
    }
    expect(api.updateDraft).not.toHaveBeenCalled();
  });

  it('keeps the id of a write Sanity may have taken, so the next send finds it', async () => {
    const err = new SanityError('unreachable', 'Sanity couldn’t be reached.');
    err.documentId = 'new1';
    api.createDraft.mockRejectedValue(err);
    expect(await send()).toEqual({
      taken: false,
      failure: 'Sanity couldn’t be reached.',
      externalId: 'new1',
      collectionId: COLLECTION,
    });
  });

  it('marks the connection when the token is refused, or can’t be read', async () => {
    api.createDraft.mockRejectedValue(new SanityError('auth_failed', 'Sanity refused it.', 401));
    expect(await send()).toEqual({ taken: false, failure: 'Sanity refused it.', refused: true });
    expect(updates[0]).toMatchObject({ row: { status: 'auth_failed' } });
    credentials = null;
    expect(await send()).toMatchObject({ taken: false, refused: true });
  });

  it('refuses before calling Sanity without a document type picked', async () => {
    expect(await send({ collection_id: null })).toMatchObject({ taken: false });
    expect(api.createDraft).not.toHaveBeenCalled();
  });

  it('never puts what went wrong, or the token, in the log', async () => {
    api.createDraft.mockRejectedValue(new Error(`boom ${TOKEN}`));
    expect(await send()).toEqual({ taken: false, failure: 'Sanity could not be reached' });
    expect(logged.join()).not.toContain(TOKEN);
  });
});
