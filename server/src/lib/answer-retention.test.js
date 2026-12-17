import { beforeEach, describe, expect, it, vi } from 'vitest';

let brands = [{ id: 'b1' }, { id: 'b2' }];
let brandsError = null;
// What each brand still has to empty; each call empties up to p_limit.
let left = {};
let failing = new Set();
const calls = [];

vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => ({
      select: () => ({
        order: () => Promise.resolve({ data: brands, error: brandsError }),
      }),
    }),
    rpc: (name, args) => {
      calls.push({ name, ...args });
      if (failing.has(args.p_brand_id))
        return Promise.resolve({ data: null, error: { message: 'x' } });
      const n = Math.min(left[args.p_brand_id] ?? 0, args.p_limit);
      left[args.p_brand_id] = (left[args.p_brand_id] ?? 0) - n;
      return Promise.resolve({ data: n, error: null });
    },
  },
}));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));

const { clearOldAnswerText, retentionCutoff } = await import('./answer-retention.js');

beforeEach(() => {
  brands = [{ id: 'b1' }, { id: 'b2' }];
  brandsError = null;
  left = {};
  failing = new Set();
  calls.length = 0;
});

describe('retentionCutoff', () => {
  it('is 13 months and a day back', () => {
    expect(retentionCutoff(new Date('2027-07-15T03:00:00Z')).toISOString()).toBe(
      '2026-06-14T03:00:00.000Z',
    );
  });
});

describe('clearOldAnswerText', () => {
  const now = new Date('2027-07-15T03:00:00Z');

  it('asks for each brand, with the cut-off, a batch at a time', async () => {
    left = { b1: 5, b2: 0 };
    await expect(clearOldAnswerText({ now, batch: 2 })).resolves.toEqual({ brands: 1, cleared: 5 });
    expect(calls.filter((c) => c.p_brand_id === 'b1')).toHaveLength(3);
    expect(calls.filter((c) => c.p_brand_id === 'b2')).toHaveLength(1);
    expect(calls.every((c) => c.name === 'clear_old_answer_text')).toBe(true);
    expect(calls[0].p_before).toBe('2026-06-14T03:00:00.000Z');
  });

  it('stops a brand at its nightly cap and leaves the rest for tomorrow', async () => {
    left = { b1: 100 };
    const out = await clearOldAnswerText({ now, batch: 10, maxBatchesPerBrand: 3 });
    expect(out.cleared).toBe(30);
    expect(left.b1).toBe(70);
  });

  it('carries on past a brand that fails', async () => {
    failing = new Set(['b1']);
    left = { b2: 4 };
    await expect(clearOldAnswerText({ now, batch: 10 })).resolves.toEqual({
      brands: 1,
      cleared: 4,
    });
  });

  it('throws when it cannot list the brands', async () => {
    brandsError = { message: 'down' };
    await expect(clearOldAnswerText({ now })).rejects.toThrow('could not list brands');
  });
});
