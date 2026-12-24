import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time, whose config
// hard-exits when SUPABASE_* env is absent (as in CI).
vi.mock('../../config/supabase.js', () => ({ default: {} }));

import {
  FOCUS_PER_REFRESH,
  FocusError,
  MAX_FOCUS_STORED,
  MIN_CATEGORIES,
  advanceRotation,
  focusLimits,
  focusState,
  focusWindow,
  nextCursor,
  saveFocus,
} from './suggestion-focus.js';
import { PLANS } from '../../config/plans.js';

/** A query chain over `tables` that records each read and write. */
function fakeDb({ tables = {}, rpc = () => [] } = {}) {
  const calls = [];
  const db = {
    calls,
    rpc: vi.fn(async (fn, args) => ({ data: rpc(args), error: null })),
    from: vi.fn((table) => {
      const call = { table, filters: [] };
      calls.push(call);
      const result = () => {
        const answer = tables[table] ?? [];
        return answer instanceof Error
          ? { data: null, error: { message: answer.message }, count: null }
          : { data: answer, error: null, count: answer.length };
      };
      const chain = {
        select: (columns, options) => {
          call.select = columns;
          call.options = options;
          return chain;
        },
        update: (values) => {
          call.update = values;
          return chain;
        },
        upsert: (values, options) => {
          call.upsert = values;
          call.upsertOptions = options;
          return chain;
        },
        eq: (...args) => {
          call.filters.push(['eq', ...args]);
          return chain;
        },
        is: (...args) => {
          call.filters.push(['is', ...args]);
          return chain;
        },
        in: (...args) => {
          call.filters.push(['in', ...args]);
          return chain;
        },
        maybeSingle: async () => {
          const r = result();
          return { ...r, data: r.data?.[0] ?? null };
        },
        then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
      };
      return chain;
    }),
  };
  return db;
}

describe('focusLimits', () => {
  it("reads the plan's focus limit and rotation slice, Starter's without them", () => {
    expect(focusLimits(PLANS.starter)).toEqual({ maxFocus: 3, perRefresh: 5 });
    expect(focusLimits(PLANS.growth)).toEqual({ maxFocus: 20, perRefresh: 10 });
    expect(focusLimits(PLANS.enterprise)).toEqual({ maxFocus: 100, perRefresh: 15 });
    expect(focusLimits(null)).toEqual({ maxFocus: 3, perRefresh: 5 });
  });

  it("keeps no cap at the table's most", () => {
    expect(focusLimits(PLANS.self_hosted).maxFocus).toBe(MAX_FOCUS_STORED);
  });
});

describe('focusWindow', () => {
  const ids = Array.from({ length: 13 }, (_, i) => `c${i}`);

  it('offers every focus category while they fit one refresh', () => {
    expect(focusWindow(['a', 'b'], 7)).toEqual({ window: ['a', 'b'], nextFocusCursor: 0 });
  });

  it('offers more of them in turn, round the end', () => {
    const first = focusWindow(ids, 0);
    expect(first.window).toHaveLength(FOCUS_PER_REFRESH);
    expect(first.nextFocusCursor).toBe(FOCUS_PER_REFRESH);
    const second = focusWindow(ids, first.nextFocusCursor);
    expect(second.window).toEqual(['c10', 'c11', 'c12', 'c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
    expect(second.nextFocusCursor).toBe(7);
  });
});

describe('nextCursor', () => {
  it('moves on, and past the last starts the next round', () => {
    expect(nextCursor({ cursor: 0, round: 0, taken: 5, total: 12 })).toEqual({
      cursor: 5,
      round: 0,
    });
    expect(nextCursor({ cursor: 10, round: 0, taken: 5, total: 12 })).toEqual({
      cursor: 3,
      round: 1,
    });
    expect(nextCursor({ cursor: 7, round: 2, taken: 5, total: 12 })).toEqual({
      cursor: 0,
      round: 3,
    });
    expect(nextCursor({ cursor: 3, round: 1, taken: 0, total: 0 })).toEqual({
      cursor: 0,
      round: 1,
    });
  });
});

describe('saveFocus', () => {
  const input = {
    brandId: 'brand-1',
    order: 'best_selling',
    userId: 'user-1',
    plan: PLANS.starter,
  };

  it("refuses more than the plan's limit", async () => {
    const db = fakeDb();
    await expect(
      saveFocus({ ...input, categoryIds: ['a', 'b', 'c', 'd'], db }),
    ).rejects.toMatchObject({ status: 403, code: 'too_many', limit: 3 });
    expect(db.calls).toEqual([]);
  });

  it("refuses a category that isn't the brand's", async () => {
    const db = fakeDb({ tables: { catalog_categories: [{ id: 'a' }] } });
    const err = await saveFocus({ ...input, categoryIds: ['a', 'b'], db }).catch((e) => e);
    expect(err).toBeInstanceOf(FocusError);
    expect(err).toMatchObject({ status: 404, code: 'not_found' });
    // Read within the brand only.
    expect(db.calls[0].filters).toEqual([
      ['eq', 'brand_id', 'brand-1'],
      ['in', 'id', ['a', 'b']],
    ]);
  });

  it('starts the rotation again when the focus or the order changes', async () => {
    const db = fakeDb({
      tables: {
        catalog_categories: [{ id: 'a' }],
        brand_catalog_focus: [
          {
            category_ids: [],
            rotation_order: 'best_selling',
            rotation_cursor: 40,
            focus_cursor: 0,
          },
        ],
      },
    });
    await saveFocus({ ...input, categoryIds: ['a', 'a'], db });
    const write = db.calls.find((c) => c.upsert);
    expect(write.upsert).toMatchObject({
      brand_id: 'brand-1',
      category_ids: ['a'],
      rotation_order: 'best_selling',
      rotation_cursor: 0,
      rotation_round: 0,
      focus_cursor: 0,
      updated_by: 'user-1',
    });
  });

  it('keeps where the rotation is when nothing changed', async () => {
    const db = fakeDb({
      tables: {
        catalog_categories: [{ id: 'a' }],
        brand_catalog_focus: [
          { category_ids: ['a'], rotation_order: 'largest', rotation_cursor: 40, focus_cursor: 0 },
        ],
      },
    });
    await saveFocus({ ...input, order: 'largest', categoryIds: ['a'], db });
    const write = db.calls.find((c) => c.upsert);
    expect(write.upsert).not.toHaveProperty('rotation_cursor');
  });
});

describe('advanceRotation', () => {
  it('moves the cursors only from where the refresh read them', async () => {
    const db = fakeDb();
    await advanceRotation(
      'brand-1',
      { exists: true, from: 4, to: 9, round: 1, focusCursor: 10, fromFocusCursor: 0 },
      { db },
    );
    expect(db.calls[0]).toMatchObject({
      table: 'brand_catalog_focus',
      update: { rotation_cursor: 9, rotation_round: 1, focus_cursor: 10 },
      filters: [
        ['eq', 'brand_id', 'brand-1'],
        ['eq', 'rotation_cursor', 4],
        ['eq', 'focus_cursor', 0],
      ],
    });
  });

  it("gives a brand without a row one, leaving another refresh's alone", async () => {
    const db = fakeDb();
    await advanceRotation(
      'brand-1',
      { exists: false, from: 0, to: 8, round: 0, focusCursor: 0, fromFocusCursor: 0 },
      { db },
    );
    expect(db.calls[0]).toMatchObject({
      upsert: { brand_id: 'brand-1', rotation_cursor: 8 },
      upsertOptions: { onConflict: 'brand_id', ignoreDuplicates: true },
    });
  });

  it('never throws: a turn not recorded comes again', async () => {
    const db = fakeDb({ tables: { brand_catalog_focus: new Error('down') } });
    await expect(
      advanceRotation('brand-1', { exists: true, from: 0, to: 5, round: 0 }, { db }),
    ).resolves.toBeUndefined();
    await expect(advanceRotation('brand-1', undefined, { db })).resolves.toBeUndefined();
  });
});

describe('focusState', () => {
  const row = (id, extra = {}) => ({
    category_id: id,
    category: `Cat ${id}`,
    products: 4,
    sales: 3,
    cards: 1,
    price_low: '10.00',
    price_high: '90.00',
    currency: 'TRY',
    total: 30,
    ...extra,
  });

  it('lists the focus as saved, the next in turn and the catalog, with the limits', async () => {
    const db = fakeDb({
      tables: {
        brand_catalog_focus: [
          {
            category_ids: ['f2', 'gone', 'f1'],
            rotation_order: 'largest',
            rotation_cursor: 12,
            rotation_round: 2,
            focus_cursor: 0,
          },
        ],
        catalog_products: [{}, {}, {}],
        catalog_categories: [{}, {}],
      },
      rpc: (args) => (args.p_only_ids ? [row('f1'), row('f2')] : [row('n1'), row('n2')]),
    });
    const state = await focusState('brand-1', { plan: PLANS.growth, db });
    expect(state.focus.map((c) => c.id)).toEqual(['f2', 'f1']);
    expect(state.focus[0]).toEqual({
      id: 'f2',
      name: 'Cat f2',
      products: 4,
      sales: 3,
      cards: 1,
      priceLow: 10,
      priceHigh: 90,
      currency: 'TRY',
    });
    expect(state).toMatchObject({
      order: 'largest',
      position: 12,
      rotationTotal: 30,
      round: 2,
      products: 3,
      categories: 2,
      limits: { maxFocus: 20, perRefresh: 10 },
    });
    expect(state.next.map((c) => c.id)).toEqual(['n1', 'n2']);
    const next = db.rpc.mock.calls.find(([, args]) => !args.p_only_ids)[1];
    expect(next).toMatchObject({ p_offset: 12, p_leaf_only: true, p_limit: 10 });
  });

  it('shows a brand without a row the defaults', async () => {
    const db = fakeDb({ rpc: () => [] });
    const state = await focusState('brand-1', { db });
    expect(state).toMatchObject({ focus: [], order: 'best_selling', position: 0, round: 0 });
    // No focus: the turn offers what a refresh did before, MIN_CATEGORIES.
    expect(db.rpc.mock.calls[0][1].p_limit).toBe(MIN_CATEGORIES);
  });
});

describe('00635 migration', () => {
  const sql = readFileSync(
    new URL('../../../../supabase/migrations/00635_catalog_focus_categories.sql', import.meta.url),
    'utf8',
  );

  it('adds a table and a function only, readable by the service role alone', () => {
    expect(sql).not.toMatch(/\binsert into\b|\bupdate public\.|\bdelete from\b/i);
    expect(sql).toMatch(/to service_role;/);
    expect(sql).not.toMatch(/grant execute[^;]+to [^;]*authenticated/);
    expect(sql).toMatch(/check \(cardinality\(category_ids\) <= 200\)/);
  });
});
