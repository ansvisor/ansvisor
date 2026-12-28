import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ tables: {}, upserts: [], fail: null }));

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {
        select: () => chain,
        order: () => chain,
        range: async (from, to) =>
          db.fail === table
            ? { data: null, error: { message: 'no such table' } }
            : { data: (db.tables[table] ?? []).slice(from, to + 1), error: null },
        upsert: async (row) => {
          db.upserts.push(row);
          return { error: null };
        },
      };
      return chain;
    },
  },
}));
const recountBrand = vi.hoisted(() => vi.fn());
vi.mock('./brand-recount.js', () => ({ recountBrand }));

const { MENTION_COUNT_VERSION, recountOldMentions, recountOldMentionsOnStart } =
  await import('./mention-recount-fill.js');

const run = () => recountOldMentions({ pauseMs: 0 });

beforeEach(() => {
  db.tables = { brands: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], mention_recounts: [] };
  db.upserts = [];
  db.fail = null;
  recountBrand.mockReset().mockResolvedValue({ written: 2, refreshed: true });
});

describe('recountOldMentions', () => {
  it('counts the brands of an older version again and notes each', async () => {
    db.tables.mention_recounts = [
      { brand_id: 'a', version: MENTION_COUNT_VERSION },
      { brand_id: 'b', version: MENTION_COUNT_VERSION - 1 },
    ];
    expect(await run()).toEqual({ brands: 2, done: 2, written: 4, failed: 0 });
    expect(recountBrand.mock.calls.map(([id]) => id)).toEqual(['b', 'c']);
    expect(db.upserts).toMatchObject([
      { brand_id: 'b', version: MENTION_COUNT_VERSION },
      { brand_id: 'c', version: MENTION_COUNT_VERSION },
    ]);
  });

  it('leaves a brand that failed for the next start, and goes on', async () => {
    recountBrand
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ written: 1, refreshed: false })
      .mockResolvedValueOnce({ written: 0, refreshed: null });
    expect(await run()).toEqual({ brands: 3, done: 1, written: 0, failed: 2 });
    expect(db.upserts.map((row) => row.brand_id)).toEqual(['c']);
  });

  it('reads every brand, past a page', async () => {
    db.tables.brands = Array.from({ length: 1001 }, (_, i) => ({ id: `b${i}` }));
    expect((await run()).done).toBe(1001);
  });

  it('touches nothing before its table exists, and never throws on start', async () => {
    db.fail = 'mention_recounts';
    expect(await recountOldMentionsOnStart({ pauseMs: 0 })).toBeNull();
    expect(recountBrand).not.toHaveBeenCalled();
  });

  it('never runs twice at once', async () => {
    const first = recountOldMentionsOnStart({ pauseMs: 0 });
    expect(recountOldMentionsOnStart({ pauseMs: 0 })).toBe(first);
    await first;
  });
});
