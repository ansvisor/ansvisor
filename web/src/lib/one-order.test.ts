import { describe, expect, it, vi } from 'vitest';
import { daysBefore, orderNote, readLargestOrders } from './one-order';

const big = { day: '2026-11-20', amount: 900 };
const small = { day: '2026-12-10', amount: 40 };

describe('daysBefore', () => {
  it('is as long as the range and ends the day before it', () => {
    expect(daysBefore('2026-12-08', '2026-12-14')).toEqual({
      since: '2026-12-01',
      until: '2026-12-07',
    });
    expect(daysBefore(null, '2026-12-14')).toBeNull();
  });
});

describe('orderNote', () => {
  it('names the period before’s order when revenue fell', () => {
    const note = orderNote(
      { current: { day: '2026-12-10', amount: 300 }, previous: big },
      { revenue: 1000, purchases: 8 },
      { revenue: 1800, purchases: 9 },
    );
    expect(note).toEqual({ ...big, period: 'previous', share: 0.5 });
  });

  it('names the range’s own when revenue rose, or there is nothing to compare', () => {
    const now = { revenue: 1200, purchases: 6 };
    const own = { ...big, period: 'current', share: 0.75 };
    expect(orderNote({ current: big, previous: big }, now, { revenue: 950, purchases: 2 })).toEqual(
      own,
    );
    expect(orderNote({ current: big, previous: null }, now, null)).toEqual(own);
  });

  it('says nothing for an ordinary order, the only purchase, or a share past a refund', () => {
    const none = { current: null, previous: null };
    expect(orderNote(none, { revenue: 0, purchases: 0 }, null)).toBeNull();
    expect(
      orderNote({ current: small, previous: small }, { revenue: 1000, purchases: 9 }, null),
    ).toBeNull();
    expect(
      orderNote({ current: big, previous: null }, { revenue: 900, purchases: 1 }, null),
    ).toBeNull();
    expect(
      orderNote({ current: big, previous: null }, { revenue: 500, purchases: 3 }, null),
    ).toBeNull();
  });
});

describe('readLargestOrders', () => {
  const client = (answer: () => Promise<unknown>) => {
    const calls: unknown[][] = [];
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'gt', 'gte', 'lte', 'order']) {
      chain[m] = (...args: unknown[]) => (calls.push([m, ...args]), chain);
    }
    chain.limit = answer;
    return { calls, supabase: { from: () => chain } as never };
  };

  it('reads only rows of exactly one purchase, of the brand, in both periods', async () => {
    const { calls, supabase } = client(async () => ({
      data: [{ date: '2026-12-10', purchase_revenue: '40' }],
      error: null,
    }));
    expect(await readLargestOrders(supabase, 'b1', '2026-12-08', '2026-12-14')).toEqual({
      current: small,
      previous: small,
    });
    expect(calls).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(calls).toContainEqual(['eq', 'transactions', 1]);
    expect(calls).toContainEqual(['gte', 'date', '2026-12-01']);
    expect(calls).toContainEqual(['lte', 'date', '2026-12-07']);
  });

  it('says nothing when the read fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { supabase } = client(async () => ({ data: null, error: { message: 'timeout' } }));
    expect(await readLargestOrders(supabase, 'b1', null, '2026-12-14')).toEqual({
      current: null,
      previous: null,
    });
    err.mockRestore();
  });
});
