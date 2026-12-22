import { describe, expect, it } from 'vitest';
import { allBrandIds } from './all-brand-ids.js';

/** A stand-in for the brands table that answers like PostgREST: capped, filtered, ordered. */
function fakeDb(rows, { cap = 1000 } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      expect(table).toBe('brands');
      const q = { eq: [], gt: null, order: null, limit: cap };
      const builder = {
        select: () => builder,
        order: (col, opts) => ((q.order = [col, opts]), builder),
        limit: (n) => ((q.limit = Math.min(n, cap)), builder),
        eq: (col, val) => (q.eq.push([col, val]), builder),
        gt: (col, val) => ((q.gt = [col, val]), builder),
        then(resolve) {
          calls.push({ ...q });
          let out = rows.filter((r) => q.eq.every(([c, v]) => r[c] === v));
          out = out.sort((a, b) => (a.id < b.id ? -1 : 1));
          if (q.gt) out = out.filter((r) => r[q.gt[0]] > q.gt[1]);
          resolve({ data: out.slice(0, q.limit).map(({ id }) => ({ id })), error: null });
        },
      };
      return builder;
    },
  };
}

const brands = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: `b${String(i).padStart(5, '0')}`, is_active: true }));

describe('allBrandIds', () => {
  it('reads past the API row cap', async () => {
    const ids = await allBrandIds(fakeDb(brands(2500)));
    expect(ids).toHaveLength(2500);
    expect(new Set(ids).size).toBe(2500);
  });

  it('stops after a page that fills exactly, once the next one is empty', async () => {
    const db = fakeDb(brands(2000));
    expect(await allBrandIds(db)).toHaveLength(2000);
    expect(db.calls).toHaveLength(3);
  });

  it('keeps only the active brands when asked', async () => {
    const rows = brands(1500).map((r, i) => ({ ...r, is_active: i % 3 !== 0 }));
    const ids = await allBrandIds(fakeDb(rows), { activeOnly: true });
    expect(ids).toHaveLength(1000);
    expect(ids.every((id) => rows.find((r) => r.id === id).is_active)).toBe(true);
  });

  it('answers an empty table with no ids', async () => {
    expect(await allBrandIds(fakeDb([]))).toEqual([]);
  });

  it('throws what the read said', async () => {
    const db = {
      from: () => {
        const b = {
          select: () => b,
          order: () => b,
          limit: () => b,
          then: (resolve) => resolve({ data: null, error: { message: 'boom' } }),
        };
        return b;
      },
    };
    await expect(allBrandIds(db)).rejects.toThrow('boom');
  });
});
