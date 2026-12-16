import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS, type Plan } from '@/config/plans';

/**
 * setPromptsDailyRuns (00638): how many times a day the selected prompts are
 * asked, 1 up to what Ansvisor staff allowed the workspace. Each run counts a
 * prompt's locations once, so raising it is metered like adding locations;
 * paused prompts take no room. Nothing is written when it doesn't fit.
 */

let rows: { id: string; regions: string[]; daily_runs: number; is_active: boolean }[] = [];
let usedLocations = 0;
let plan: Plan;
let allowance: number | null = 4;
let writes: { payload: unknown; ids: string[] }[] = [];

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/actions/volumes', () => ({ getPromptVolumes: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => ({ getPromptVisibilitySummaries: vi.fn() }));

vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: vi.fn(async () => plan),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    rpc: async () => ({ data: [{ brand_id: 'b1', locations: usedLocations }], error: null }),
    from: (table: string) => {
      if (table === 'organizations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { max_daily_runs: allowance }, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          in: async (_column: string, ids: string[]) => ({
            data: rows
              .filter((r) => ids.includes(r.id))
              .map((r) => ({ ...r, prompt_sets: { brands: { organization_id: 'org-1' } } })),
            error: null,
          }),
        }),
        update: (payload: Record<string, unknown>) => ({
          in: (_column: string, ids: string[]) => {
            writes.push({ payload, ids });
            return { select: async () => ({ data: ids.map((id) => ({ id })), error: null }) };
          },
        }),
      };
    },
  })),
}));

const { setPromptsDailyRuns } = await import('./prompt');

const growth = (maxPrompts: number): Plan => ({
  ...PLANS.growth,
  limits: { ...PLANS.growth.limits, maxPrompts },
});

describe('setPromptsDailyRuns', () => {
  beforeEach(() => {
    writes = [];
    plan = growth(50);
    allowance = 4;
    usedLocations = 10;
    rows = [
      { id: 'p1', regions: ['US', 'DE'], daily_runs: 1, is_active: true },
      { id: 'p2', regions: ['US'], daily_runs: 1, is_active: false },
    ];
  });

  it('sets the runs on the prompts that change', async () => {
    await expect(setPromptsDailyRuns(['p1', 'p2'], 3)).resolves.toEqual({ updated: 2 });
    expect(writes).toEqual([{ payload: { daily_runs: 3 }, ids: ['p1', 'p2'] }]);
  });

  it('refuses more runs than the plan has room for, counting active prompts only', async () => {
    // p1: 2 locations × 3 runs = 6, 4 more than today; p2 is paused. 47 + 4 > 50.
    usedLocations = 47;
    const result = await setPromptsDailyRuns(['p1', 'p2'], 3);
    expect(result).toMatchObject({ code: 'plan_limit', limit: 'locations' });
    expect(writes).toEqual([]);
  });

  it('lets the runs go down even over the limit', async () => {
    rows[0].daily_runs = 3;
    usedLocations = 60;
    await expect(setPromptsDailyRuns(['p1'], 1)).resolves.toEqual({ updated: 1 });
  });

  it('refuses more runs than staff allowed the workspace', async () => {
    allowance = 2;
    const result = await setPromptsDailyRuns(['p1'], 3);
    expect(result).toMatchObject({ code: 'daily_runs_not_allowed', values: { max: 2 } });
    expect(writes).toEqual([]);
  });

  it('allows one run a day on a plan without runs per day, whatever staff set', async () => {
    plan = { ...PLANS.starter, limits: { ...PLANS.starter.limits, maxPrompts: 50 } };
    const result = await setPromptsDailyRuns(['p1'], 2);
    expect(result).toMatchObject({ code: 'daily_runs_not_allowed', values: { max: 1 } });
  });

  it('refuses a number outside 1 to 4', async () => {
    const result = await setPromptsDailyRuns(['p1'], 5);
    expect(result).toMatchObject({ code: 'daily_runs_not_allowed' });
    expect(writes).toEqual([]);
  });

  it('writes nothing when every prompt already has those runs', async () => {
    await expect(setPromptsDailyRuns(['p1'], 1)).resolves.toEqual({ updated: 0 });
    expect(writes).toEqual([]);
  });

  it('treats prompts the caller cannot see as unavailable', async () => {
    const result = await setPromptsDailyRuns(['other'], 2);
    expect(result).toMatchObject({ code: 'prompts_unavailable' });
  });
});
