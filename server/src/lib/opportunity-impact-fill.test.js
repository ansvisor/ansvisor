import { beforeEach, describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time, whose config
// hard-exits when SUPABASE_* env is absent (as in CI).
const rpc = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: { rpc: (...a) => rpc(...a) } }));

const warn = vi.fn();
const error = vi.fn();
vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: (...a) => warn(...a), error: (...a) => error(...a) },
}));

import { fillOpportunityImpact, fillOpportunityImpactOnStart } from './opportunity-impact-fill.js';

/**
 * A fake database: the brands with rows out of step and how many each has.
 * A filled brand has none left, as 00605's functions answer.
 */
function fakeDb(left, { failing = [] } = {}) {
  const rows = new Map(Object.entries(left));
  rpc.mockImplementation(async (name, args) => {
    if (name === 'content_opportunity_impact_brands_left') {
      return {
        data: [...rows.entries()]
          .filter(([, n]) => n > 0)
          .map(([id]) => ({ content_opportunity_impact_brands_left: id })),
        error: null,
      };
    }
    if (name === 'fill_content_opportunity_impact') {
      if (failing.includes(args.p_brand)) return { data: null, error: { message: 'timeout' } };
      const n = rows.get(args.p_brand) ?? 0;
      rows.set(args.p_brand, 0);
      return { data: n, error: null };
    }
    throw new Error(`unexpected rpc ${name}`);
  });
}

beforeEach(() => {
  rpc.mockReset();
  warn.mockReset();
  error.mockReset();
});

describe('fillOpportunityImpact', () => {
  it('fills only the brands with rows out of step, one call each', async () => {
    fakeDb({ b1: 3, b2: 0, b3: 1 });
    const res = await fillOpportunityImpact({ pauseMs: 0 });
    expect(res).toEqual({ brands: 2, changed: 4, failed: 0 });
    const fills = rpc.mock.calls.filter(([name]) => name === 'fill_content_opportunity_impact');
    expect(fills.map(([, args]) => args.p_brand)).toEqual(['b1', 'b3']);
  });

  it('costs one read once every row is in step', async () => {
    fakeDb({ b1: 2 });
    await fillOpportunityImpact({ pauseMs: 0 });
    rpc.mockClear();
    expect(await fillOpportunityImpact({ pauseMs: 0 })).toEqual({
      brands: 0,
      changed: 0,
      failed: 0,
    });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('skips a brand that fails and goes on; the next run tries it again', async () => {
    fakeDb({ b1: 2, b2: 5 }, { failing: ['b1'] });
    expect(await fillOpportunityImpact({ pauseMs: 0 })).toEqual({
      brands: 2,
      changed: 5,
      failed: 1,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'b1' }),
      '[opportunity-impact] brand failed',
    );
  });

  it('reads plain ids too', async () => {
    rpc.mockImplementation(async (name) =>
      name === 'content_opportunity_impact_brands_left'
        ? { data: ['b9'], error: null }
        : { data: 1, error: null },
    );
    expect(await fillOpportunityImpact({ pauseMs: 0 })).toEqual({
      brands: 1,
      changed: 1,
      failed: 0,
    });
  });
});

describe('fillOpportunityImpactOnStart', () => {
  it('never throws when the list cannot be read', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    expect(await fillOpportunityImpactOnStart({ pauseMs: 0 })).toBeNull();
    expect(error).toHaveBeenCalled();
  });

  it('never runs twice at once', async () => {
    fakeDb({ b1: 1 });
    const first = fillOpportunityImpactOnStart({ pauseMs: 0 });
    expect(fillOpportunityImpactOnStart({ pauseMs: 0 })).toBe(first);
    expect(await first).toEqual({ brands: 1, changed: 1, failed: 0 });
  });
});
