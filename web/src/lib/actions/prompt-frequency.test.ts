import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS, type Plan } from '@/config/plans';

/**
 * setPromptsFrequency (00638, 00659): daily with 1 to 4 runs, or weekly on
 * a day, where the workspace has weekly tracking. A weekly prompt counts a
 * fifth of its locations, so moving prompts to weekly frees room and moving
 * them back is metered like adding locations; paused prompts take no room.
 * Frequency, runs and day are written together.
 */

type Row = {
  id: string;
  regions: string[];
  daily_runs: number;
  tracking_frequency: string;
  weekly_day: number;
  is_active: boolean;
};
let rows: Row[] = [];
let usedLocations = 0;
let plan: Plan;
let allowance: number | null = 4;
let override: string | null = null;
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
              maybeSingle: async () => ({
                data: { max_daily_runs: allowance, weekly_tracking: override },
                error: null,
              }),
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

const { setPromptsFrequency } = await import('./prompt');

const growth = (maxPrompts: number): Plan => ({
  ...PLANS.growth,
  limits: { ...PLANS.growth.limits, maxPrompts },
});

const row = (id: string, more: Partial<Row> = {}): Row => ({
  id,
  regions: ['US'],
  daily_runs: 1,
  tracking_frequency: 'daily',
  weekly_day: 1,
  is_active: true,
  ...more,
});

describe('setPromptsFrequency', () => {
  beforeEach(() => {
    writes = [];
    plan = growth(50);
    allowance = 4;
    override = null;
    usedLocations = 10;
    rows = [row('p1', { regions: ['US', 'DE'], daily_runs: 2 }), row('p2', { is_active: false })];
  });

  it('moves prompts to weekly on a day, one run, in one write', async () => {
    await expect(
      setPromptsFrequency(['p1', 'p2'], { frequency: 'weekly', weeklyDay: 4 }),
    ).resolves.toEqual({ updated: 2 });
    expect(writes).toEqual([
      {
        payload: { tracking_frequency: 'weekly', daily_runs: 1, weekly_day: 4 },
        ids: ['p1', 'p2'],
      },
    ]);
  });

  it('frees room: moving to weekly passes even over the limit', async () => {
    usedLocations = 60;
    await expect(
      setPromptsFrequency(['p1'], { frequency: 'weekly', weeklyDay: 1 }),
    ).resolves.toEqual({ updated: 1 });
  });

  it('meters moving back to daily, active prompts only', async () => {
    rows = [
      row('p1', { tracking_frequency: 'weekly', regions: ['US', 'DE', 'FR', 'GB', 'ES'] }),
      row('p2', { tracking_frequency: 'weekly', is_active: false }),
    ];
    // p1: 5 locations at a fifth (1) back to 5, 4 more. 47 + 4 > 50.
    usedLocations = 47;
    const result = await setPromptsFrequency(['p1', 'p2'], { frequency: 'daily' });
    expect(result).toMatchObject({ code: 'plan_limit', limit: 'locations' });
    expect(writes).toEqual([]);

    usedLocations = 46;
    await expect(setPromptsFrequency(['p1', 'p2'], { frequency: 'daily' })).resolves.toEqual({
      updated: 2,
    });
    expect(writes).toEqual([
      { payload: { tracking_frequency: 'daily', daily_runs: 1 }, ids: ['p1', 'p2'] },
    ]);
  });

  it('sets runs a day as a daily choice', async () => {
    await expect(
      setPromptsFrequency(['p1', 'p2'], { frequency: 'daily', runs: 3 }),
    ).resolves.toEqual({ updated: 2 });
    expect(writes[0].payload).toEqual({ tracking_frequency: 'daily', daily_runs: 3 });
  });

  it('refuses weekly on a plan without it, and where staff turned it off', async () => {
    plan = { ...PLANS.starter, limits: { ...PLANS.starter.limits, maxPrompts: 50 } };
    const starter = await setPromptsFrequency(['p1'], { frequency: 'weekly', weeklyDay: 1 });
    expect(starter).toMatchObject({ code: 'weekly_not_allowed' });

    plan = growth(50);
    override = 'off';
    const off = await setPromptsFrequency(['p1'], { frequency: 'weekly', weeklyDay: 1 });
    expect(off).toMatchObject({ code: 'weekly_not_allowed' });
    expect(writes).toEqual([]);
  });

  it('allows weekly on Starter where staff turned it on', async () => {
    plan = { ...PLANS.starter, limits: { ...PLANS.starter.limits, maxPrompts: 50 } };
    override = 'on';
    await expect(
      setPromptsFrequency(['p1'], { frequency: 'weekly', weeklyDay: 7 }),
    ).resolves.toEqual({ updated: 1 });
  });

  it('counts a weekly prompt in full where it no longer has weekly tracking', async () => {
    // It already counts as daily there, so moving it back to daily adds nothing.
    override = 'off';
    usedLocations = 60;
    rows = [row('p1', { tracking_frequency: 'weekly' })];
    await expect(setPromptsFrequency(['p1'], { frequency: 'daily' })).resolves.toEqual({
      updated: 1,
    });
  });

  it('refuses a bad day or frequency, and more runs than staff allowed', async () => {
    expect(await setPromptsFrequency(['p1'], { frequency: 'weekly', weeklyDay: 8 })).toMatchObject({
      code: 'weekly_not_allowed',
    });
    expect(await setPromptsFrequency(['p1'], { frequency: 'monthly' } as never)).toMatchObject({
      code: 'weekly_not_allowed',
    });
    allowance = 2;
    expect(await setPromptsFrequency(['p1'], { frequency: 'daily', runs: 3 })).toMatchObject({
      code: 'daily_runs_not_allowed',
      values: { max: 2 },
    });
    expect(writes).toEqual([]);
  });

  it('writes nothing when every prompt is already there', async () => {
    rows = [row('p1', { tracking_frequency: 'weekly', weekly_day: 3 })];
    await expect(
      setPromptsFrequency(['p1'], { frequency: 'weekly', weeklyDay: 3 }),
    ).resolves.toEqual({ updated: 0 });
    expect(writes).toEqual([]);
  });
});
