import { describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time, whose config
// hard-exits when SUPABASE_* env is absent (as in CI).
vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { PRODUCT_PAGE_SIZE, pagePickerPage, pickedCandidates, productPickerPage } =
  await import('./suggestion-picks.js');

/** A query chain over `tables` that records each read's filters. */
function fakeDb({ tables = {}, rpc = () => [] } = {}) {
  const calls = [];
  const db = {
    calls,
    rpc: vi.fn(async (_fn, args) => ({ data: rpc(args), error: null })),
    from: (table) => {
      const call = { table, filters: [] };
      calls.push(call);
      const chain = {};
      for (const op of ['select', 'eq', 'is', 'in', 'ilike', 'order', 'range']) {
        chain[op] = (...args) => (call.filters.push([op, ...args]), chain);
      }
      chain.then = (resolve) => {
        const rows = tables[table] ?? [];
        return Promise.resolve({ data: rows, error: null, count: rows.length }).then(resolve);
      };
      return chain;
    },
  };
  return db;
}

describe('productPickerPage', () => {
  const tables = {
    catalog_products: [
      { id: 'p1', title: 'Trail 2P Tent', product_type: 'Tent' },
      { id: 'p2', title: 'Summit Boot', product_type: 'Boot' },
    ],
    catalog_variants: [
      { product_id: 'p1', price: 299, sale_price: 249, currency: 'USD' },
      { product_id: 'p1', price: 329, sale_price: null, currency: 'USD' },
    ],
    catalog_product_categories: [{ product_id: 'p1', category_id: 'c1' }],
    catalog_categories: [{ id: 'c1', name: 'Outdoor > Tents' }],
  };

  it("lists the brand's live products with their lowest price and category", async () => {
    const db = fakeDb({ tables });
    const page = await productPickerPage('b1', { db, search: '50%_off', offset: 50 });
    expect(page).toEqual({
      products: [
        {
          id: 'p1',
          title: 'Trail 2P Tent',
          price: 249,
          currency: 'USD',
          category: 'Outdoor > Tents',
        },
        { id: 'p2', title: 'Summit Boot', price: null, currency: null, category: null },
      ],
      total: 2,
    });
    const products = db.calls.find((c) => c.table === 'catalog_products');
    expect(products.filters).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(products.filters).toContainEqual(['is', 'removed_at', null]);
    // A search's own % and _ are matched as themselves.
    expect(products.filters).toContainEqual(['ilike', 'title', '%50\\%\\_off%']);
    expect(products.filters).toContainEqual(['range', 50, 50 + PRODUCT_PAGE_SIZE - 1]);
    for (const call of db.calls) expect(call.filters).toContainEqual(['eq', 'brand_id', 'b1']);
  });
});

const gaRows = [
  { landing_page: '/blog/guide', sessions: 760, ai_sessions: 12, ai_platforms: ['chatgpt'] },
  { landing_page: '/pricing', sessions: 980, ai_sessions: 41, ai_platforms: [] },
  { landing_page: '(not set)', sessions: 5000, ai_sessions: 0 },
  { landing_page: '/solutions/inventory', sessions: 1240, ai_sessions: 86 },
];

describe('pagePickerPage', () => {
  it("lists the brand's Analytics pages most visited first, searched by path", async () => {
    const db = fakeDb({ rpc: () => gaRows });
    expect(await pagePickerPage('b1', { db })).toEqual({
      from: 'analytics',
      pages: [
        { path: '/solutions/inventory', sessions: 1240, aiSessions: 86 },
        { path: '/pricing', sessions: 980, aiSessions: 41 },
        { path: '/blog/guide', sessions: 760, aiSessions: 12 },
      ],
      total: 3,
    });
    const found = await pagePickerPage('b1', { db, search: 'PRIC' });
    expect(found.pages.map((p) => p.path)).toEqual(['/pricing']);
  });
});

describe('without Analytics', () => {
  const site_pages = [
    {
      url: 'https://site.com/guide',
      title: 'Buying guide',
      h1: null,
      description: 'How to pick a tent.',
      ai_citations: 7,
    },
    { url: 'https://site.com', title: null, h1: 'Home', description: null, ai_citations: 2 },
    { url: 'https://shop.site.com/guide', title: 'Other', ai_citations: 1 },
  ];

  it("lists the site's kept pages, each path once, searched by path or title", async () => {
    const db = fakeDb({ tables: { site_pages } });
    expect(await pagePickerPage('b1', { db })).toEqual({
      from: 'site',
      pages: [
        { path: '/guide', sessions: 0, aiSessions: 0, title: 'Buying guide', citations: 7 },
        { path: '/', sessions: 0, aiSessions: 0, title: 'Home', citations: 2 },
      ],
      total: 2,
    });
    expect(db.calls[0].filters).toContainEqual(['eq', 'brand_id', 'b1']);
    expect((await pagePickerPage('b1', { db, search: 'BUYING' })).total).toBe(1);
  });

  it('hands over the picked ones with the words already kept, never another path', async () => {
    const db = fakeDb({ tables: { site_pages } });
    const { pages } = await pickedCandidates('b1', { pages: ['/guide', '/not-ours'] }, { db });
    expect(pages).toEqual([
      expect.objectContaining({
        kind: 'picked',
        landingPage: '/guide',
        sessions: 0,
        pageText: 'Buying guide — How to pick a tent.',
      }),
    ]);
  });
});

describe('pickedCandidates', () => {
  it("reads the picked ids by brand, as the refresh's candidates", async () => {
    const db = fakeDb({
      tables: {
        catalog_products: [{ id: 'p1', title: 'Trail 2P Tent', product_type: 'Tent' }],
      },
      rpc: () => [{ category_id: 'c1', category: 'Outdoor > Tents', products: 12, total: 1 }],
    });
    const picks = await pickedCandidates(
      'b1',
      { categoryIds: ['c1'], productIds: ['p1', 'p-of-another-brand'] },
      { db },
    );
    expect(db.rpc).toHaveBeenCalledWith(
      'catalog_focus_categories',
      expect.objectContaining({ p_brand_id: 'b1', p_only_ids: ['c1'] }),
    );
    expect(picks.categories).toEqual([
      expect.objectContaining({ categoryId: 'c1', category: 'Outdoor > Tents', products: 12 }),
    ]);
    expect(picks.products).toEqual([
      expect.objectContaining({ productId: 'p1', product: 'Trail 2P Tent', productType: 'Tent' }),
    ]);
    expect(picks.products.pairs).toEqual([]);
    const products = db.calls.find((c) => c.table === 'catalog_products');
    expect(products.filters).toContainEqual(['eq', 'brand_id', 'b1']);
  });

  it("keeps the picked pages the brand's Analytics has, unread, with their numbers", async () => {
    const db = fakeDb({ rpc: () => gaRows });
    const picks = await pickedCandidates('b1', { pages: ['/pricing', '/not-ours'] }, { db });
    expect(db.rpc).toHaveBeenCalledWith(
      'ga_page_ai_visibility',
      expect.objectContaining({ p_brand_id: 'b1' }),
    );
    expect(picks.pages).toEqual([
      expect.objectContaining({
        kind: 'picked',
        landingPage: '/pricing',
        sessions: 980,
        aiSessions: 41,
        pageText: '',
      }),
    ]);
  });

  it('reads nothing for no picks', async () => {
    const db = fakeDb();
    expect(await pickedCandidates('b1', {}, { db })).toEqual({
      categories: [],
      products: [],
      pages: [],
    });
    expect(db.rpc).not.toHaveBeenCalled();
  });
});
