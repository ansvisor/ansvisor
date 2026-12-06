import { beforeEach, describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time, whose config
// hard-exits when SUPABASE_* env is absent (as in CI).
const from = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: { from: (...a) => from(...a) } }));

const refreshInsightsDaily = vi.fn();
vi.mock('./insights-rollups.js', () => ({
  refreshInsightsDaily: (...a) => refreshInsightsDaily(...a),
  utcDay: (iso) => new Date(iso).toISOString().slice(0, 10),
}));

const warn = vi.fn();
vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: (...a) => warn(...a), error: vi.fn() },
}));

import {
  backfillBrand,
  backfillInsightsDaily,
  fillInsightsRollupsOnStart,
} from './insights-backfill.js';

/**
 * A fake database: brands, each with its first and last result day and
 * whether its rollups exist and still hold rows written before 00587.
 */
function fakeDb(brands) {
  from.mockImplementation((table) => {
    const filters = {};
    const q = {
      select: () => q,
      eq: (col, v) => ((filters[col] = v), q),
      is: (col) => ((filters.isNull = col), q),
      order: (_col, { ascending }) => ((filters.ascending = ascending), q),
      limit: async () => {
        const b = brands.find((x) => x.id === filters.brand_id);
        if (table === 'prompt_results') {
          const day = filters.ascending ? b.first : b.last;
          return { data: day ? [{ created_at: `${day}T12:00:00Z` }] : [], error: null };
        }
        const row = filters.isNull ? b.stale : b.hasRollups;
        return { data: row ? [{ brand_id: b.id }] : [], error: null };
      },
      then: (resolve) =>
        resolve({
          data: brands.filter((x) => !filters.id || x.id === filters.id).map(({ id }) => ({ id })),
          error: null,
        }),
    };
    return q;
  });
}

beforeEach(() => {
  from.mockReset();
  refreshInsightsDaily.mockReset().mockResolvedValue(true);
  warn.mockReset();
});

describe('backfillBrand', () => {
  it('refreshes a stale brand month by month, first result to last', async () => {
    fakeDb([{ id: 'b1', first: '2026-10-01', last: '2026-12-06', hasRollups: true, stale: true }]);
    const res = await backfillBrand('b1', { pauseMs: 0 });
    expect(refreshInsightsDaily.mock.calls).toEqual([
      ['b1', '2026-10-01', '2026-10-31'],
      ['b1', '2026-11-01', '2026-12-01'],
      ['b1', '2026-12-02', '2026-12-06'],
    ]);
    expect(res).toMatchObject({ chunks: 3, skipped: false });
  });

  it('skips a brand whose rollups are all rewritten since 00587', async () => {
    fakeDb([{ id: 'b1', first: '2026-10-01', last: '2026-12-06', hasRollups: true, stale: false }]);
    expect(await backfillBrand('b1', { pauseMs: 0 })).toMatchObject({ filled: true });
    expect(refreshInsightsDaily).not.toHaveBeenCalled();
  });

  it('redoes a filled brand when asked', async () => {
    fakeDb([{ id: 'b1', first: '2026-12-01', last: '2026-12-06', hasRollups: true, stale: false }]);
    await backfillBrand('b1', { pauseMs: 0, redoAll: true });
    expect(refreshInsightsDaily).toHaveBeenCalledWith('b1', '2026-12-01', '2026-12-06');
  });

  it('skips a brand with no results', async () => {
    fakeDb([{ id: 'b1', first: null, last: null, hasRollups: false, stale: false }]);
    expect(await backfillBrand('b1', { pauseMs: 0 })).toMatchObject({ skipped: true });
    expect(refreshInsightsDaily).not.toHaveBeenCalled();
  });

  it('throws when a refresh fails', async () => {
    fakeDb([{ id: 'b1', first: '2026-12-01', last: '2026-12-06', hasRollups: true, stale: true }]);
    refreshInsightsDaily.mockResolvedValue(false);
    await expect(backfillBrand('b1', { pauseMs: 0 })).rejects.toThrow(/refresh failed/);
  });
});

describe('backfillInsightsDaily', () => {
  it('goes on past a brand that fails, and counts it', async () => {
    fakeDb([
      { id: 'b1', first: '2026-12-01', last: '2026-12-02', hasRollups: true, stale: true },
      { id: 'b2', first: '2026-12-01', last: '2026-12-02', hasRollups: true, stale: false },
      { id: 'b3', first: '2026-12-01', last: '2026-12-02', hasRollups: true, stale: true },
    ]);
    refreshInsightsDaily.mockImplementation(async (id) => id !== 'b1');
    const res = await backfillInsightsDaily({ pauseMs: 0 });
    expect(res).toEqual({ brands: 3, done: 2, filled: 1, failed: 1 });
    expect(refreshInsightsDaily).toHaveBeenCalledWith('b3', '2026-12-01', '2026-12-02');
  });
});

describe('fillInsightsRollupsOnStart', () => {
  it('fills in the background, logs a failed brand and never throws', async () => {
    fakeDb([{ id: 'b1', first: '2026-12-01', last: '2026-12-02', hasRollups: true, stale: true }]);
    refreshInsightsDaily.mockResolvedValue(false);
    const res = await fillInsightsRollupsOnStart({ pauseMs: 0 });
    expect(res).toEqual({ brands: 1, done: 0, filled: 0, failed: 1 });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not start a second fill while one runs', async () => {
    fakeDb([{ id: 'b1', first: '2026-12-01', last: '2026-12-02', hasRollups: true, stale: true }]);
    const first = fillInsightsRollupsOnStart({ pauseMs: 0 });
    const second = fillInsightsRollupsOnStart({ pauseMs: 0 });
    expect(second).toBe(first);
    await first;
    expect(refreshInsightsDaily).toHaveBeenCalledTimes(1);
  });

  it('resolves to null when the brand list cannot be read', async () => {
    from.mockImplementation(() => ({
      select: () => ({ then: (resolve) => resolve({ data: null, error: { message: 'down' } }) }),
    }));
    expect(await fillInsightsRollupsOnStart({ pauseMs: 0 })).toBeNull();
  });
});
