import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Send to CMS to Contentful (#2158; 00699): a page goes to the brand's
 * space as a draft entry of the content type picked, its parts in the
 * fields mapped, or updates the entry its last send made there.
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
const cf = { createEntry: vi.fn(), readEntry: vi.fn(), updateEntry: vi.fn() };
vi.mock('./contentful.js', async (importOriginal) => ({
  ...(await importOriginal()),
  createEntry: (...args) => cf.createEntry(...args),
  readEntry: (...args) => cf.readEntry(...args),
  updateEntry: (...args) => cf.updateEntry(...args),
}));

const { sendToContentful, contentfulFields } = await import('./contentful-delivery.js');
const { ContentfulError } = await import('./contentful.js');

const TOKEN = 'CFPAT-abcdefghijklmnopqrstuvwxyz0123456789';
const FIELD_MAP = {
  region: 'eu',
  environment: 'staging',
  locale: 'en-US',
  liveUrl: 'https://acme.example/blog/{slug}',
  fields: {
    title: { id: 'title', type: 'Symbol' },
    body: { id: 'body', type: 'RichText' },
    slug: { id: 'slug', type: 'Symbol' },
    excerpt: { id: 'summary', type: 'Text' },
  },
};
const connection = {
  id: 'cn1',
  brand_id: 'b1',
  site_id: 'a1b2c3d4e5f6',
  collection_id: 'blogPost',
  field_map: FIELD_MAP,
  updated_at: '2026-12-24T09:00:00Z',
};
const TARGET = { region: 'eu', space: 'a1b2c3d4e5f6', environment: 'staging' };
const PAGE = {
  draftId: 'dr1',
  title: 'Cold brew at home',
  slug: 'cold-brew-at-home',
  metaTitle: '',
  metaDescription: 'How to make it.',
};
const HTML = '<h2>Why</h2><p>Smooth.</p><img src="https://x/y.png">';
const send = (over = {}) =>
  sendToContentful({
    delivery: { id: 'd2' },
    page: { ...PAGE, ...over },
    html: HTML,
    connection,
  });

beforeEach(() => {
  previous = null;
  credentials = { token: TOKEN };
  queries.length = 0;
  updates.length = 0;
  logged.length = 0;
  cf.createEntry.mockReset().mockResolvedValue({ id: 'new1', version: 1 });
  cf.readEntry.mockReset().mockResolvedValue({
    id: 'old1',
    version: 7,
    published: false,
    archived: false,
    fields: { title: { 'en-US': 'Old' }, hero: { 'en-US': { sys: { id: 'asset1' } } } },
  });
  cf.updateEntry.mockReset().mockResolvedValue({ id: 'old1', version: 8 });
});

describe('contentfulFields', () => {
  it('puts each mapped part under the locale, leaving out what isn’t mapped', () => {
    const { fields, images } = contentfulFields(PAGE, HTML, FIELD_MAP);
    expect(images).toBe(1);
    expect(Object.keys(fields)).toEqual(['title', 'body', 'slug', 'summary']);
    expect(fields.title).toEqual({ 'en-US': 'Cold brew at home' });
    expect(fields.body['en-US'].nodeType).toBe('document');
    expect(fields.summary).toEqual({ 'en-US': 'How to make it.' });
  });

  it('sends Markdown to a Long text body, and cuts a Short text to 256', () => {
    const map = {
      ...FIELD_MAP,
      fields: { title: { id: 't', type: 'Symbol' }, body: { id: 'b', type: 'Text' } },
    };
    const { fields } = contentfulFields({ ...PAGE, title: 'x'.repeat(300) }, HTML, map);
    expect(fields.t['en-US']).toHaveLength(256);
    expect(fields.b['en-US']).toContain('## Why');
  });
});

describe('sendToContentful', () => {
  it('creates a draft entry of the content type for a page never sent there', async () => {
    expect(await send()).toEqual({
      taken: true,
      externalId: 'new1',
      collectionId: 'a1b2c3d4e5f6/staging',
      updated: false,
      live: false,
      changed: { images: 1 },
    });
    expect(cf.createEntry).toHaveBeenCalledWith(TARGET, TOKEN, 'blogPost', expect.any(Object), {
      request: undefined,
    });
    expect(queries[0].filters).toEqual(
      expect.arrayContaining([
        ['eq', 'target', 'contentful'],
        ['eq', 'target_collection', 'a1b2c3d4e5f6/staging'],
      ]),
    );
  });

  it('updates the entry its last send made, keeping the fields it doesn’t fill', async () => {
    previous = 'old1';
    expect(await send()).toMatchObject({ externalId: 'old1', updated: true, live: false });
    const [, , id, version, fields] = cf.updateEntry.mock.calls[0];
    expect([id, version]).toEqual(['old1', 7]);
    expect(fields.hero).toEqual({ 'en-US': { sys: { id: 'asset1' } } });
    expect(fields.title).toEqual({ 'en-US': 'Cold brew at home' });
  });

  it('says when the entry is published: the change waits for a publish', async () => {
    previous = 'old1';
    cf.readEntry.mockResolvedValue({
      id: 'old1',
      version: 9,
      published: true,
      archived: false,
      fields: {},
    });
    expect(await send()).toMatchObject({ updated: true, live: true });
  });

  it('makes a new entry when the last one is gone or archived', async () => {
    previous = 'old1';
    cf.readEntry.mockResolvedValue(null);
    expect(await send()).toMatchObject({ externalId: 'new1', updated: false });
    cf.readEntry.mockResolvedValue({ id: 'old1', version: 3, archived: true, fields: {} });
    expect(await send()).toMatchObject({ externalId: 'new1', updated: false });
    expect(cf.updateEntry).not.toHaveBeenCalled();
  });

  it('marks the connection when the token is refused, or can’t be read', async () => {
    cf.createEntry.mockRejectedValue(
      new ContentfulError('auth_failed', 'Contentful refused the access token.', 401),
    );
    expect(await send()).toEqual({
      taken: false,
      failure: 'Contentful refused the access token.',
      refused: true,
    });
    expect(updates[0]).toMatchObject({ row: { status: 'auth_failed' } });
    credentials = null;
    expect(await send()).toMatchObject({ taken: false, refused: true });
  });

  it('refuses before calling Contentful without a content type picked', async () => {
    const out = await sendToContentful({
      delivery: { id: 'd2' },
      page: PAGE,
      html: HTML,
      connection: { ...connection, collection_id: null },
    });
    expect(out).toMatchObject({ taken: false });
    expect(cf.createEntry).not.toHaveBeenCalled();
  });

  it('says refused fields in our words, and anything else without its details', async () => {
    cf.createEntry.mockRejectedValue(new ContentfulError('refused', 'Fields refused.', 422));
    expect(await send()).toEqual({ taken: false, failure: 'Fields refused.' });
    cf.createEntry.mockRejectedValue(new Error(`boom ${TOKEN}`));
    expect(await send()).toEqual({ taken: false, failure: 'Contentful could not be reached' });
    expect(logged.join()).not.toContain('CFPAT');
  });
});
