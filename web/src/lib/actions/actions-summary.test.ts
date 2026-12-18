import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Actions › Summary's read (unified work, PR 5): three counts as the person
 * (RLS) beside the month's work; a failed part fails the whole, as a value.
 */

const calls: { method: string; args: unknown[] }[] = [];
const counts = vi.hoisted(() => ({ list: [] as { count: number | null; error: unknown }[] }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: () => {
      const result = counts.list.shift();
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'gte', 'lte', 'in', 'or']) {
        chain[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return chain;
        };
      }
      chain.then = (resolve: (v: unknown) => void) => resolve(result);
      return chain;
    },
  })),
}));
const month = vi.hoisted(() => ({ result: { ok: true, work: { completed: 5 } } as unknown }));
vi.mock('@/lib/actions/insights-this-month', () => ({
  getThisMonthWork: vi.fn(async () => month.result),
}));

const { getActionsSummary } = await import('./actions-summary');

const BRAND = '11111111-1111-4111-8111-111111111111';
const RANGE = {
  from: '2026-12-01T00:00:00.000Z',
  to: '2026-12-18T12:00:00.000Z',
  today: '2026-12-18',
};

beforeEach(() => {
  calls.length = 0;
  counts.list = [
    { count: 42, error: null },
    { count: 18, error: null },
    { count: 3, error: null },
  ];
  month.result = { ok: true, work: { completed: 5 } };
});

describe('getActionsSummary', () => {
  it('counts what came in, was taken on and is stuck, beside the month’s work', async () => {
    expect(await getActionsSummary(BRAND, RANGE)).toEqual({
      ok: true,
      summary: { came: 42, accepted: 18, stuck: 3, work: { completed: 5 } },
    });
    expect(calls).toContainEqual({ method: 'gte', args: ['accepted_at', RANGE.from] });
    expect(calls).toContainEqual({
      method: 'or',
      args: ['stale_at.not.is.null,due_date.lt.2026-12-18'],
    });
  });

  it('answers not ok on a bad input, a failed count or a failed month', async () => {
    expect(await getActionsSummary('nope', RANGE)).toEqual({ ok: false });
    counts.list[1] = { count: null, error: new Error('down') };
    expect(await getActionsSummary(BRAND, RANGE)).toEqual({ ok: false });
    counts.list = [
      { count: 1, error: null },
      { count: 1, error: null },
      { count: 1, error: null },
    ];
    month.result = { ok: false };
    expect(await getActionsSummary(BRAND, RANGE)).toEqual({ ok: false });
  });
});
