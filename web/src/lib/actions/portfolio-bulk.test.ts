// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Portfolio's bulk actions (growth plan item 20): pause tracking or make a
 * report for one ticked brand at a time. Nothing from the page is trusted:
 * the person's role, their organization and their access to the brand are
 * read for each call, and the plan check comes first.
 */

const calls = vi.hoisted(() => ({
  order: [] as string[],
  brandFilters: [] as [string, unknown][],
}));
const state = vi.hoisted(() => ({
  manager: true,
  allowed: true as boolean | null,
  brand: { id: 'b-sedir', is_active: true, is_demo: false } as Record<string, unknown> | null,
}));
const { assertWritable, setBrandActive, createReport } = vi.hoisted(() => ({
  assertWritable: vi.fn(),
  setBrandActive: vi.fn(),
  createReport: vi.fn(),
}));

vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/session-role', () => ({
  isManager: async () => (calls.order.push('role'), state.manager),
}));
vi.mock('@/lib/actions/brand', () => ({ setBrandActive }));
vi.mock('@/lib/actions/reports', () => ({ createReport }));
vi.mock('@/lib/supabase/scoped', () => ({ dbClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            single: async () => ({ data: { organization_id: 'org-1' }, error: null }),
          }),
        };
      }
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => (calls.brandFilters.push([column, value]), chain),
        maybeSingle: async () => ({ data: state.brand, error: null }),
      };
      return chain;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.order.push(`${name}:${String(args.p_brand_id)}`);
      return { data: state.allowed, error: null };
    },
  }),
}));

const { pausePortfolioBrand, reportPortfolioBrand } = await import('./portfolio');

beforeEach(() => {
  calls.order = [];
  calls.brandFilters = [];
  state.manager = true;
  state.allowed = true;
  state.brand = { id: 'b-sedir', is_active: true, is_demo: false };
  assertWritable.mockReset().mockImplementation(async () => {
    calls.order.push('plan');
  });
  setBrandActive.mockReset().mockResolvedValue(undefined);
  createReport.mockReset().mockResolvedValue({ id: 'r-1' });
  vi.useFakeTimers({ now: new Date('2026-12-10T09:30:00Z'), toFake: ['Date'] });
});

describe('pausePortfolioBrand', () => {
  it("checks the plan first, then the person's role and access, and pauses the brand", async () => {
    expect(await pausePortfolioBrand('b-sedir')).toEqual({ outcome: 'done' });
    expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b-sedir' });
    expect(calls.order).toEqual(['plan', 'role', 'can_access_brand:b-sedir']);
    // The brand is read within the person's own organization.
    expect(calls.brandFilters).toEqual([
      ['id', 'b-sedir'],
      ['organization_id', 'org-1'],
    ]);
    expect(setBrandActive).toHaveBeenCalledWith('b-sedir', false);
  });

  it('skips a brand that is already paused', async () => {
    state.brand = { id: 'b-sedir', is_active: false, is_demo: false };
    expect(await pausePortfolioBrand('b-sedir')).toEqual({ outcome: 'skipped' });
    expect(setBrandActive).not.toHaveBeenCalled();
  });

  it('refuses an Analyst or a Viewer', async () => {
    state.manager = false;
    expect(await pausePortfolioBrand('b-sedir')).toEqual({
      outcome: 'failed',
      reason: 'notAllowed',
    });
    expect(setBrandActive).not.toHaveBeenCalled();
  });

  it("refuses a brand out of the person's reach, another organization's, or the demo brand", async () => {
    state.allowed = false;
    expect(await pausePortfolioBrand('b-other')).toMatchObject({ reason: 'notAllowed' });
    state.allowed = true;
    state.brand = null;
    expect(await pausePortfolioBrand('b-other')).toMatchObject({ reason: 'notAllowed' });
    state.brand = { id: 'b-demo', is_active: true, is_demo: true };
    expect(await pausePortfolioBrand('b-demo')).toMatchObject({ reason: 'notAllowed' });
    expect(setBrandActive).not.toHaveBeenCalled();
  });

  it('says a pause that went wrong failed, without throwing', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setBrandActive.mockRejectedValue(new Error('offline'));
    expect(await pausePortfolioBrand('b-sedir')).toEqual({ outcome: 'failed', reason: 'error' });
    spy.mockRestore();
  });

  it('leaves a read-only workspace to the plan check', async () => {
    assertWritable.mockRejectedValue(new Error('subscription inactive'));
    await expect(pausePortfolioBrand('b-sedir')).rejects.toThrow('subscription inactive');
    expect(setBrandActive).not.toHaveBeenCalled();
  });
});

describe('reportPortfolioBrand', () => {
  it("makes the brand's report with the template's sections over its default period", async () => {
    expect(await reportPortfolioBrand('b-sedir', 'weekly_visibility')).toEqual({
      outcome: 'done',
    });
    expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b-sedir' });
    expect(calls.order).toEqual(['plan', 'role', 'can_access_brand:b-sedir']);
    expect(createReport).toHaveBeenCalledWith('b-sedir', {
      dateFrom: '2026-12-04T00:00:00.000Z',
      dateTo: '2026-12-10T23:59:59.999Z',
      template: 'weekly_visibility',
      sections: ['kpis', 'goal', 'trend', 'notes', 'shareOfVoice'],
    });
  });

  it('makes a report for a paused brand too: its data stays', async () => {
    state.brand = { id: 'b-sedir', is_active: false, is_demo: false };
    expect(await reportPortfolioBrand('b-sedir', 'citation_sources')).toEqual({
      outcome: 'done',
    });
    expect(createReport).toHaveBeenCalledTimes(1);
  });

  it('takes only the Reports cards’ templates', async () => {
    expect(
      await reportPortfolioBrand('b-sedir', 'competitor_benchmark' as 'weekly_visibility'),
    ).toEqual({ outcome: 'failed', reason: 'notAllowed' });
    expect(createReport).not.toHaveBeenCalled();
  });

  it("refuses someone who isn't a manager, or a brand out of their reach", async () => {
    state.manager = false;
    expect(await reportPortfolioBrand('b-sedir', 'weekly_visibility')).toMatchObject({
      reason: 'notAllowed',
    });
    state.manager = true;
    state.allowed = false;
    expect(await reportPortfolioBrand('b-other', 'weekly_visibility')).toMatchObject({
      reason: 'notAllowed',
    });
    expect(createReport).not.toHaveBeenCalled();
  });

  it('says a report that could not be made failed, without throwing', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    createReport.mockRejectedValue(new Error('timeout'));
    expect(await reportPortfolioBrand('b-sedir', 'weekly_visibility')).toEqual({
      outcome: 'failed',
      reason: 'error',
    });
    spy.mockRestore();
  });
});
