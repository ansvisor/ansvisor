import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('./brand-aliases-read.js', () => ({ readBrandAliases: vi.fn(async () => []) }));
vi.mock('./competitor-aliases.js', () => ({ readMergedCompetitors: vi.fn(async () => []) }));
vi.mock('./catalog/card-match.js', () => ({ matchBrandLater: vi.fn(async () => undefined) }));

import { logger } from './logger.js';
import { readBrandAliases } from './brand-aliases-read.js';
import {
  afterCursor,
  cardMatchChanges,
  rematchBrandShoppingCards,
  resetShoppingCardRematches,
  startShoppingCardRematch,
} from './shopping-card-rematch.js';

const BRAND = '11111111-1111-1111-1111-111111111111';
const OTHER_BRAND = '22222222-2222-2222-2222-222222222222';
const RIVAL = '33333333-3333-3333-3333-333333333333';

const brand = {
  brandId: BRAND,
  brandName: 'Lacoste',
  domains: ['www.lacoste.com.tr'],
  aliases: [],
};
const competitors = [{ id: RIVAL, name: 'Polo Club', domain: 'poloclub.com.tr' }];

function card(id, fields) {
  return {
    id,
    created_at: '2026-11-30T10:00:00Z',
    product_brand: null,
    product_title: null,
    merchant_domain: null,
    matched_brand_id: null,
    matched_brand_role: 'other',
    ...fields,
  };
}

describe('cardMatchChanges', () => {
  it('makes a card on the brand’s www shop, or naming it, the brand’s own', () => {
    const changes = cardMatchChanges(
      [
        card('a', { product_title: 'Kids polo', merchant_domain: 'lacoste.com.tr' }),
        card('b', { product_title: 'Lacoste white sneaker' }),
      ],
      brand,
      competitors,
    );
    expect(changes).toEqual([
      { id: 'a', matched_brand_id: BRAND, role: 'own' },
      { id: 'b', matched_brand_id: BRAND, role: 'own' },
    ]);
  });

  it('leaves a card whose match is right, and moves one to a competitor or to neither', () => {
    const changes = cardMatchChanges(
      [
        card('ok', {
          product_brand: 'Lacoste',
          matched_brand_id: BRAND,
          matched_brand_role: 'own',
        }),
        card('rival', { product_brand: 'Polo Club' }),
        card('gone', {
          product_title: 'Plain weave',
          matched_brand_id: RIVAL,
          matched_brand_role: 'competitor',
        }),
      ],
      brand,
      competitors,
    );
    expect(changes).toEqual([
      { id: 'rival', matched_brand_id: RIVAL, role: 'competitor' },
      { id: 'gone', matched_brand_id: null, role: 'other' },
    ]);
  });

  it('leaves a card matched to a merged competitor, unless it is now the brand’s own', () => {
    const MERGED = '44444444-4444-4444-4444-444444444444';
    const changes = cardMatchChanges(
      [
        card('kept', {
          product_brand: 'Old Rival',
          matched_brand_id: MERGED,
          matched_brand_role: 'competitor',
        }),
        card('own', {
          product_brand: 'Lacoste',
          matched_brand_id: MERGED,
          matched_brand_role: 'competitor',
        }),
      ],
      brand,
      competitors,
      new Set([MERGED]),
    );
    expect(changes).toEqual([{ id: 'own', matched_brand_id: BRAND, role: 'own' }]);
  });

  it('reads the brand’s name without a note in brackets', () => {
    const changes = cardMatchChanges(
      [card('a', { product_brand: 'Lacoste' })],
      { ...brand, brandName: 'Lacoste (Eren)', domains: [] },
      [],
    );
    expect(changes).toEqual([{ id: 'a', matched_brand_id: BRAND, role: 'own' }]);
  });
});

describe('afterCursor', () => {
  it('reads the cards older than the cursor, newest first', () => {
    expect(afterCursor({ createdAt: '2026-11-30T10:00:00+00:00', id: 'x' })).toBe(
      'created_at.lt."2026-11-30T10:00:00+00:00",and(created_at.eq."2026-11-30T10:00:00+00:00",id.lt.x)',
    );
  });
});

/**
 * The tables the rematch reads (eq, or with a cursor, order, limit,
 * maybeSingle) and the rpc it writes through, which applies the matches to
 * the brand's own cards as set_shopping_card_brand_matches does.
 */
function fakeDb(tables) {
  const calls = { rpc: [], reads: 0 };
  const from = (table) => {
    const filters = [];
    let limit = Infinity;
    let one = false;
    const run = () => {
      const found = (tables[table] ?? [])
        .filter((row) => filters.every((keep) => keep(row)))
        .sort((a, b) =>
          a.created_at === b.created_at
            ? a.id < b.id
              ? 1
              : -1
            : a.created_at < b.created_at
              ? 1
              : -1,
        )
        .slice(0, limit);
      if (table === 'prompt_result_shopping_cards') calls.reads += 1;
      return { data: one ? (found[0] ?? null) : found, error: null };
    };
    const q = {
      select: () => q,
      eq: (column, value) => (filters.push((row) => row[column] === value), q),
      or: (expr) => {
        const [, at, id] = /created_at\.eq\."([^"]+)",id\.lt\.([^)]+)\)/.exec(expr);
        filters.push((row) => row.created_at < at || (row.created_at === at && row.id < id));
        return q;
      },
      order: () => q,
      limit: (n) => ((limit = n), q),
      maybeSingle: () => ((one = true), q),
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    };
    return q;
  };
  const rpc = async (name, args) => {
    calls.rpc.push({ name, args });
    let changed = 0;
    for (const m of args.p_matches) {
      const row = tables.prompt_result_shopping_cards.find(
        (r) => r.id === m.id && r.brand_id === args.p_brand_id,
      );
      if (!row) continue;
      row.matched_brand_id = m.matched_brand_id;
      row.matched_brand_role = m.role;
      changed += 1;
    }
    return { data: changed, error: null };
  };
  return { db: { from, rpc }, calls };
}

function tables() {
  return {
    brands: [{ id: BRAND, name: 'Lacoste' }],
    brand_domains: [{ brand_id: BRAND, domain: 'www.lacoste.com.tr' }],
    competitors: [{ brand_id: BRAND, id: RIVAL, name: 'Polo Club', domain: 'poloclub.com.tr' }],
    prompt_result_shopping_cards: [
      {
        ...card('c1', { merchant_domain: 'lacoste.com.tr', product_title: 'Kids polo' }),
        brand_id: BRAND,
        created_at: '2026-11-30T10:00:00Z',
      },
      {
        ...card('c2', { product_brand: 'Lacoste' }),
        brand_id: BRAND,
        created_at: '2026-11-29T10:00:00Z',
      },
      {
        ...card('c3', { product_title: 'Twill weave' }),
        brand_id: BRAND,
        created_at: '2026-11-29T10:00:00Z',
      },
      {
        ...card('c4', { product_brand: 'Polo Club' }),
        brand_id: BRAND,
        created_at: '2026-11-28T10:00:00Z',
      },
      // Another brand's card naming Lacoste is never read.
      {
        ...card('x1', { product_brand: 'Lacoste' }),
        brand_id: OTHER_BRAND,
        created_at: '2026-11-30T10:00:00Z',
      },
    ],
  };
}

describe('rematchBrandShoppingCards', () => {
  beforeEach(() => vi.clearAllMocks());

  it('matches all of the brand’s cards again, a page at a time, and writes only the changes', async () => {
    const data = tables();
    const { db, calls } = fakeDb(data);
    const matchCatalog = vi.fn();
    const result = await rematchBrandShoppingCards(BRAND, {
      db,
      pageSize: 2,
      pauseMs: 0,
      matchCatalog,
    });
    expect(result).toMatchObject({ cards: 4, changed: 3, own: 2 });
    expect(calls.reads).toBe(3);
    expect(calls.rpc.every((c) => c.name === 'set_shopping_card_brand_matches')).toBe(true);
    expect(calls.rpc.every((c) => c.args.p_brand_id === BRAND)).toBe(true);
    const role = (id) =>
      data.prompt_result_shopping_cards.find((row) => row.id === id).matched_brand_role;
    expect(['c1', 'c2', 'c3', 'c4', 'x1'].map(role)).toEqual([
      'own',
      'own',
      'other',
      'competitor',
      'other',
    ]);
    // The cards that became the brand's own are matched to its catalog.
    expect(matchCatalog).toHaveBeenCalledWith(BRAND);
    expect(readBrandAliases).toHaveBeenCalledWith(BRAND);
  });

  it('writes nothing when run again', async () => {
    const data = tables();
    const { db } = fakeDb(data);
    await rematchBrandShoppingCards(BRAND, { db, pauseMs: 0, matchCatalog: vi.fn() });
    const again = fakeDb(data);
    const matchCatalog = vi.fn();
    const result = await rematchBrandShoppingCards(BRAND, {
      db: again.db,
      pauseMs: 0,
      matchCatalog,
    });
    expect(result).toMatchObject({ cards: 4, changed: 0, own: 0 });
    expect(again.calls.rpc).toEqual([]);
    expect(matchCatalog).not.toHaveBeenCalled();
  });

  it('resumes after a cursor', async () => {
    const { db } = fakeDb(tables());
    const result = await rematchBrandShoppingCards(BRAND, {
      db,
      pauseMs: 0,
      matchCatalog: vi.fn(),
      cursor: { createdAt: '2026-11-29T10:00:00Z', id: 'c3' },
    });
    expect(result).toMatchObject({ cards: 2, changed: 2 });
  });

  it('is null for a brand that is gone', async () => {
    const { db, calls } = fakeDb({ ...tables(), brands: [] });
    expect(await rematchBrandShoppingCards(BRAND, { db, pauseMs: 0 })).toBeNull();
    expect(calls.reads).toBe(0);
  });

  it('throws when the brand’s competitors can’t be read', async () => {
    const { db } = fakeDb(tables());
    const failing = {
      ...db,
      from: (table) =>
        table === 'competitors'
          ? { select: () => ({ eq: async () => ({ data: null, error: { message: 'down' } }) }) }
          : db.from(table),
    };
    await expect(rematchBrandShoppingCards(BRAND, { db: failing, pauseMs: 0 })).rejects.toThrow(
      'down',
    );
  });
});

describe('startShoppingCardRematch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetShoppingCardRematches();
  });

  it('runs once more after the running one when asked again, and logs a failure', async () => {
    let reads = 0;
    const db = {
      from: (table) => {
        if (table === 'brands') reads += 1;
        return fakeDb({ ...tables(), brands: [] }).db.from(table);
      },
      rpc: vi.fn(),
    };
    const first = startShoppingCardRematch(BRAND, { db, pauseMs: 0 });
    const second = startShoppingCardRematch(BRAND, { db, pauseMs: 0 });
    expect(first.started).toBe(true);
    expect(second.started).toBe(false);
    await first.done;
    expect(reads).toBe(2);

    const failing = {
      from: () => {
        throw new Error('boom');
      },
    };
    await startShoppingCardRematch(BRAND, { db: failing }).done;
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: BRAND }),
      '[card-rematch] failed part-way',
    );
  });
});
