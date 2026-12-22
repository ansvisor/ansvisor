import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ calls: [], results: [] }));

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {};
      for (const method of ['select', 'eq', 'is', 'not', 'order', 'range', 'update']) {
        chain[method] = (...args) => {
          db.calls.push([method, ...(method === 'select' ? [table, ...args] : args)]);
          return chain;
        };
      }
      chain.then = (resolve) => resolve(db.results.shift() ?? { data: [], error: null });
      return chain;
    },
  },
}));

const { claimDailyRun, listDailyTrackingBrands, listZonedTrackingBrands, releaseDailyRun } =
  await import('./tracking-brands.js');

beforeEach(() => {
  db.calls = [];
  db.results = [];
});

describe('listDailyTrackingBrands', () => {
  it('reads the active brands with their tracking time zone, never a demo brand', async () => {
    expect(await listDailyTrackingBrands()).toEqual({ data: [], error: null });
    expect(db.calls).toEqual([
      ['select', 'brands', 'id, organization_id, tracking_time_zone'],
      ['eq', 'is_active', true],
      ['eq', 'is_demo', false],
    ]);
  });
});

describe('listZonedTrackingBrands', () => {
  it('reads every page of the active, non-demo brands that have a zone', async () => {
    const page = Array.from({ length: 1000 }, (_, i) => ({ id: `b${i}` }));
    db.results = [
      { data: page, error: null },
      { data: [{ id: 'last' }], error: null },
    ];

    const brands = await listZonedTrackingBrands();

    expect(brands).toHaveLength(1001);
    expect(db.calls.slice(0, 7)).toEqual([
      ['select', 'brands', 'id, organization_id, tracking_time_zone, daily_tracking_at'],
      ['eq', 'is_active', true],
      ['eq', 'is_demo', false],
      ['not', 'tracking_time_zone', 'is', null],
      ['order', 'id'],
      ['range', 0, 999],
      ['select', 'brands', 'id, organization_id, tracking_time_zone, daily_tracking_at'],
    ]);
    expect(db.calls).toContainEqual(['range', 1000, 1999]);
  });

  it('throws when a page cannot be read', async () => {
    db.results = [{ data: null, error: { message: 'timeout' } }];
    await expect(listZonedTrackingBrands()).rejects.toThrow('zoned brands: timeout');
  });
});

describe('claimDailyRun', () => {
  const NOW = new Date('2026-12-15T08:00:00.000Z');

  it('claims a brand that never ran only while its column is still empty', async () => {
    db.results = [{ data: [{ id: 'b1' }], error: null }];
    expect(await claimDailyRun({ id: 'b1', daily_tracking_at: null }, NOW)).toBe(true);
    expect(db.calls).toEqual([
      ['update', { daily_tracking_at: '2026-12-15T08:00:00.000Z' }],
      ['eq', 'id', 'b1'],
      ['is', 'daily_tracking_at', null],
      ['select', 'brands', 'id'],
    ]);
  });

  it('claims only while the column holds the start it read', async () => {
    db.results = [{ data: [], error: null }];
    const read = { id: 'b1', daily_tracking_at: '2026-12-14T08:00:01+00:00' };
    expect(await claimDailyRun(read, NOW)).toBe(false);
    expect(db.calls).toContainEqual(['eq', 'daily_tracking_at', '2026-12-14T08:00:01+00:00']);
  });

  it('throws on a failed write, claiming nothing', async () => {
    db.results = [{ data: null, error: { message: 'denied' } }];
    await expect(claimDailyRun({ id: 'b1', daily_tracking_at: null }, NOW)).rejects.toThrow(
      'claim daily run: denied',
    );
  });
});

describe('releaseDailyRun', () => {
  it('puts back what the column held, unless something claimed it since', async () => {
    const claimedAt = new Date('2026-12-15T08:00:00.000Z');
    await releaseDailyRun({ id: 'b1', daily_tracking_at: '2026-12-14T08:00:01+00:00' }, claimedAt);
    expect(db.calls).toEqual([
      ['update', { daily_tracking_at: '2026-12-14T08:00:01+00:00' }],
      ['eq', 'id', 'b1'],
      ['eq', 'daily_tracking_at', '2026-12-15T08:00:00.000Z'],
    ]);
  });
});
