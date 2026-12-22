import { describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time, whose config
// hard-exits when SUPABASE_* env is absent (as in CI).
vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { PRODUCT_PAGE_SIZE, pickedCandidates, productPickerPage } =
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

  it('reads nothing for no picks', async () => {
    const db = fakeDb();
    expect(await pickedCandidates('b1', {}, { db })).toEqual({ categories: [], products: [] });
    expect(db.rpc).not.toHaveBeenCalled();
  });
});
