// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The brand's goal with a date (00801): written as the person onto the KPI's
 * row, after the plan, the role and the brand's own workspace are checked.
 */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  role: 'admin',
  kpis: [] as Row[],
  paused: false,
  rpc: [] as unknown[],
  writes: [] as unknown[],
  refused: false,
}));
const same = vi.hoisted(() => ({ getSamePromptComparison: vi.fn() }));

const BRAND = '33333333-3333-3333-3333-333333333333';
const OTHER_BRAND = '44444444-4444-4444-4444-444444444444';

function query(table: string) {
  const filters: [string, unknown][] = [];
  let write: string | null = null;
  const rows = (): Row[] => {
    if (table === 'profiles') return [{ role: db.role, organization_id: 'org-1' }];
    if (table === 'brands') {
      return [
        { id: BRAND, organization_id: 'org-1', is_demo: false, is_active: !db.paused },
        { id: OTHER_BRAND, organization_id: 'org-2', is_demo: false, is_active: true },
      ].filter((row: Row) => filters.every(([c, v]) => !(c in row) || row[c] === v));
    }
    return db.kpis.filter((row) => filters.every(([c, v]) => !(c in row) || row[c] === v));
  };
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => (filters.push([column, value]), chain),
    not: () => chain,
    update: () => ((write = 'update'), chain),
    delete: () => ((write = 'delete'), chain),
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => void) => {
      if (write) db.writes.push([write, Object.fromEntries(filters)]);
      resolve({ data: write ? null : rows(), error: null });
    },
  };
  return chain;
}
const client = {
  auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
  from: query,
  rpc: async (name: string, args: unknown) => (db.rpc.push([name, args]), { error: null }),
};
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/lib/supabase/scoped', () => ({ dbClient: async () => client }));
vi.mock('@/lib/actions/tracking', () => same);
vi.mock('@/lib/subscription-guard', () => ({
  assertWritable: async () => {
    if (db.refused) throw new Error('subscription_inactive');
  },
}));

const dropped = vi.hoisted(() => [] as unknown[]);
vi.mock('@/lib/visibility-cache/invalidate', () => ({
  invalidateVisibilityCache: async (brandId: unknown) => void dropped.push(brandId),
}));

const { getVisibilityGoal, removeVisibilityGoal, saveVisibilityGoal } =
  await import('./visibility-goal');

const goalRow = {
  kpi_key: 'ai_visibility',
  target: 50,
  is_active: true,
  goal_starts_on: '2026-12-01',
  goal_ends_on: '2027-03-31',
};

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T09:00:00Z') });
  db.role = 'admin';
  db.kpis = [];
  db.paused = false;
  db.rpc = [];
  db.writes = [];
  db.refused = false;
  dropped.length = 0;
  same.getSamePromptComparison.mockReset().mockResolvedValue(null);
  return () => vi.useRealTimers();
});

const save = (over: Partial<Parameters<typeof saveVisibilityGoal>[0]> = {}) =>
  saveVisibilityGoal({
    brandId: BRAND,
    metric: 'ai_visibility',
    target: 50,
    endsOn: '2027-03-31',
    ...over,
  });

describe('setting the goal', () => {
  it('saves it in one step, for an Admin or a Manager', async () => {
    db.role = 'manager';
    await save();
    // The trend's goal line is kept with the insights: read again.
    expect(dropped).toEqual([BRAND]);
    expect(db.rpc).toEqual([
      [
        'save_visibility_goal',
        {
          p_brand_id: BRAND,
          p_kpi_key: 'ai_visibility',
          p_target: 50,
          p_ends_on: '2027-03-31',
          p_restart: false,
        },
      ],
    ]);
  });

  it('needs a target the measure can have, and two weeks from its first day', async () => {
    await expect(save({ target: 101 })).rejects.toThrow('Invalid goal target');
    await expect(save({ metric: 'leaderboard_rank', target: 1.5 })).rejects.toThrow('Invalid');
    await expect(save({ endsOn: '2027-01-11' })).rejects.toThrow('two weeks');
    // A goal that runs since the 1st may end sooner than two weeks from today; a new one may not.
    db.kpis = [goalRow];
    await save({ endsOn: '2027-01-05' });
    await expect(save({ endsOn: '2027-01-05', restart: true })).rejects.toThrow('two weeks');
    expect(db.rpc).toHaveLength(1);
  });

  it('refuses other roles, other workspaces and a blocked plan', async () => {
    await expect(save({ brandId: OTHER_BRAND })).rejects.toThrow('Brand not found');
    await expect(removeVisibilityGoal(OTHER_BRAND)).rejects.toThrow('Brand not found');
    db.role = 'analyst';
    await expect(save()).rejects.toThrow('Only Admins and Managers');
    await expect(removeVisibilityGoal(BRAND)).rejects.toThrow('Only Admins and Managers');
    db.role = 'admin';
    db.refused = true;
    await expect(save()).rejects.toThrow('subscription_inactive');
    await expect(removeVisibilityGoal(BRAND)).rejects.toThrow('subscription_inactive');
    expect([db.rpc, db.writes]).toEqual([[], []]);
  });

  it('removes the dates and the rank’s own row, never the KPI', async () => {
    await removeVisibilityGoal(BRAND);
    expect(dropped).toEqual([BRAND]);
    expect(db.writes).toEqual([
      ['delete', { brand_id: BRAND, kpi_key: 'leaderboard_rank' }],
      ['update', { brand_id: BRAND }],
    ]);
  });
});

describe('reading the goal', () => {
  it('gives the KPI’s target alone when no goal has a date', async () => {
    db.kpis = [{ ...goalRow, goal_starts_on: null, goal_ends_on: null }];
    expect(await getVisibilityGoal(BRAND)).toEqual({ goal: null, scoreTarget: 50 });
    expect(same.getSamePromptComparison).not.toHaveBeenCalled();
  });

  it('compares the first 7 days with the latest 7, whatever the page’s filters', async () => {
    db.kpis = [goalRow];
    const { goal } = await getVisibilityGoal(BRAND);
    expect(same.getSamePromptComparison).toHaveBeenCalledWith(BRAND, {
      days: { dayFrom: '2026-12-24', dayTo: '2026-12-30' },
      previousDays: { dayFrom: '2026-12-01', dayTo: '2026-12-07' },
    });
    expect(goal).toMatchObject({ status: 'few', start: null, now: null });
  });

  it('is on hold while the brand is paused', async () => {
    db.kpis = [goalRow];
    db.paused = true;
    expect((await getVisibilityGoal(BRAND)).goal?.status).toBe('hold');
  });
});
