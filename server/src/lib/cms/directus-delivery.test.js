import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Send to CMS to Directus (#2163; 00736): a page goes to the brand's
 * Directus as a draft item of the collection picked, its parts in the
 * fields mapped, or updates the item its last send made there while it is a
 * draft; never where nothing would keep it one.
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
          return { data: previous, error: null };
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
const markDeliveryPublished = vi.fn();
vi.mock('../content-published.js', () => ({
  markDeliveryPublished: (...args) => markDeliveryPublished(...args),
}));
let credentials;
vi.mock('./credentials.js', () => ({ readCmsCredentials: async () => credentials }));
const dx = { readTarget: vi.fn(), createItem: vi.fn(), readItem: vi.fn(), updateItem: vi.fn() };
vi.mock('./directus.js', async (importOriginal) => ({
  ...(await importOriginal()),
  readTarget: (...args) => dx.readTarget(...args),
  createItem: (...args) => dx.createItem(...args),
  readItem: (...args) => dx.readItem(...args),
  updateItem: (...args) => dx.updateItem(...args),
}));

const { directusFields, sendToDirectus } = await import('./directus-delivery.js');
const { DirectusError } = await import('./directus.js');

const SITE = 'https://cms.acme.example';
const TOKEN = 'Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z';
const FIELDS = {
  title: { id: 'title', type: 'string', max: 80 },
  body: { id: 'body', type: 'html' },
  slug: { id: 'slug', type: 'string', max: 255 },
  excerpt: { id: 'summary', type: 'text' },
  jsonLd: { id: 'structured', type: 'json' },
};
const STATUS = { field: 'status', draft: 'draft', published: 'published' };
const TARGET = { key: 'id', status: STATUS, fields: FIELDS };
const connection = {
  id: 'cn1',
  brand_id: 'b1',
  site_url: SITE,
  collection_id: 'articles',
  field_map: {
    key: 'id',
    fields: FIELDS,
    status: STATUS,
    liveUrl: 'https://acme.example/blog/{slug}',
  },
  updated_at: '2026-12-26T09:00:00Z',
};
const PAGE = {
  draftId: 'dr1',
  title: 'Cold brew at home',
  slug: 'cold-brew-at-home',
  metaTitle: '',
  metaDescription: 'How to make it.',
};
const HTML =
  '<h2>Why</h2><p>Smooth.</p><script type="application/ld+json">{"@type":"Article"}</script>';
const JSON_LD = [{ '@type': 'Article', name: 'a</script>' }];
const send = (over = {}) =>
  sendToDirectus({
    delivery: { id: 'd2' },
    page: PAGE,
    html: HTML,
    jsonLd: JSON_LD,
    connection: { ...connection, ...over },
  });
const LAST = {
  id: 'd1',
  draft_id: 'dr1',
  status: 'sent',
  published_url: null,
  external_id: '7',
  slug: 'cold-brew',
  sent_at: '2026-12-20T09:00:00Z',
};

beforeEach(() => {
  previous = null;
  credentials = { token: TOKEN };
  queries.length = 0;
  updates.length = 0;
  logged.length = 0;
  markDeliveryPublished.mockReset().mockResolvedValue(undefined);
  dx.readTarget.mockReset().mockResolvedValue(TARGET);
  dx.createItem.mockReset().mockResolvedValue({ id: '8' });
  dx.readItem.mockReset().mockResolvedValue({ id: '7', status: 'draft' });
  dx.updateItem.mockReset().mockResolvedValue({ id: '7' });
});

describe('directusFields', () => {
  it('puts each mapped part in its field, the body as HTML without its JSON-LD', () => {
    expect(directusFields(PAGE, HTML, JSON_LD, FIELDS)).toEqual({
      title: 'Cold brew at home',
      body: '<h2>Why</h2><p>Smooth.</p>',
      slug: 'cold-brew-at-home',
      summary: 'How to make it.',
      structured: { '@type': 'Article', name: 'a</script>' },
    });
  });

  it('sends Markdown to a Markdown or long text body, and JSON-LD as text to a text field', () => {
    for (const type of ['markdown', 'text']) {
      const fields = directusFields(PAGE, HTML, JSON_LD, {
        ...FIELDS,
        body: { id: 'content', type },
        jsonLd: { id: 'schema', type: 'text' },
      });
      expect(fields.content).toContain('## Why');
      expect(fields.content).not.toContain('ld+json');
      expect(fields.schema).toBe('{"@type":"Article","name":"a\\u003c/script>"}');
    }
  });

  it('cuts to what a field takes but never the body, and empties the JSON-LD of a page without any', () => {
    const page = { ...PAGE, title: 'x'.repeat(300) };
    const html = `<p>${'y'.repeat(400)}</p>`;
    const fields = directusFields(page, html, [], {
      ...FIELDS,
      body: { id: 'body', type: 'html', max: 100 },
    });
    expect(fields.title).toHaveLength(80);
    expect(fields.body).toBe(html);
    expect(fields.structured).toBeNull();
  });
});

describe('sendToDirectus', () => {
  it('makes a draft item for a page never sent there', async () => {
    expect(await send()).toEqual({
      taken: true,
      externalId: '8',
      collectionId: `${SITE}/items/articles`,
      updated: false,
      live: false,
    });
    expect(dx.readItem).not.toHaveBeenCalled();
    expect(queries[0].filters).toEqual(
      expect.arrayContaining([
        ['eq', 'target', 'directus'],
        ['eq', 'target_collection', `${SITE}/items/articles`],
      ]),
    );
  });

  it('updates the draft its last send made', async () => {
    previous = LAST;
    expect(await send()).toMatchObject({ externalId: '7', updated: true, live: false });
    expect(dx.createItem).not.toHaveBeenCalled();
  });

  it('never writes to an item no longer a draft: a new one goes beside it', async () => {
    previous = LAST;
    for (const status of ['published', 'in_review', 'archived', null]) {
      dx.readItem.mockResolvedValue({ id: '7', status });
      expect(await send()).toMatchObject({ externalId: '8', updated: false, live: true });
    }
    expect(dx.updateItem).not.toHaveBeenCalled();
    // Only the published one's send is marked published, at its own address.
    expect(markDeliveryPublished.mock.calls).toEqual([
      [LAST, 'https://acme.example/blog/cold-brew'],
    ]);
  });

  it('says what to do when the new item beside a live one is refused', async () => {
    previous = LAST;
    dx.readItem.mockResolvedValue({ id: '7', status: 'published' });
    dx.createItem.mockRejectedValue(new DirectusError('refused', 'Refused.', 400));
    expect((await send()).failure).toContain('set the item back to draft');
  });

  it('makes a new item when the last one is gone', async () => {
    previous = LAST;
    dx.readItem.mockResolvedValue(null);
    expect(await send()).toMatchObject({ externalId: '8', updated: false, live: false });
  });

  it('writes nothing where nothing tells a draft', async () => {
    for (const code of ['no_status', 'invalid_field', 'no_access']) {
      dx.readTarget.mockRejectedValue(new DirectusError(code, `Because ${code}.`));
      expect(await send()).toEqual({ taken: false, failure: `Because ${code}.` });
    }
    expect(dx.createItem).not.toHaveBeenCalled();
    expect(dx.updateItem).not.toHaveBeenCalled();
  });

  it('keeps which item the project published by itself', async () => {
    const err = new DirectusError('went_live', 'Changed by itself.');
    err.itemId = '8';
    dx.createItem.mockRejectedValue(err);
    expect(await send()).toEqual({
      taken: false,
      failure: 'Changed by itself.',
      externalId: '8',
      collectionId: `${SITE}/items/articles`,
    });
  });

  it('marks the connection when the token is refused, or can’t be read', async () => {
    dx.readTarget.mockRejectedValue(new DirectusError('auth_failed', 'Refused it.', 401));
    expect(await send()).toEqual({ taken: false, failure: 'Refused it.', refused: true });
    expect(updates[0]).toMatchObject({ row: { status: 'auth_failed' } });
    credentials = null;
    expect(await send()).toMatchObject({ taken: false, refused: true });
  });

  it('refuses before calling Directus without a collection or a draft status picked', async () => {
    expect(await send({ collection_id: null })).toMatchObject({ taken: false });
    const { status: _none, ...map } = connection.field_map;
    expect(await send({ field_map: map })).toMatchObject({ taken: false });
    expect(dx.readTarget).not.toHaveBeenCalled();
  });

  it('never puts what went wrong, or the token, in the log', async () => {
    dx.createItem.mockRejectedValue(new Error(`boom ${TOKEN}`));
    expect(await send()).toEqual({ taken: false, failure: 'Directus could not be reached' });
    expect(logged.join()).not.toContain(TOKEN);
  });
});
