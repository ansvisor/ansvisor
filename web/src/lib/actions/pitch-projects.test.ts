// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS, type Plan } from '@/config/plans';

/**
 * Pitch projects (00677): Convert to brand keeps the same row, clears its end
 * only within the person's own workspace, needs a free brand and room for
 * its prompts, and resumes an ended pitch unless staff stopped it. The room
 * the switcher shows reads the plan's pitch limits. Supabase is a stand-in.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const BRAND = '33333333-3333-4333-8333-333333333333';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  profile: null as Row | null,
  brand: null as Row | null,
  plan: null as unknown,
  brands: 0,
  orgLocations: 0,
  pitchPrompts: 0,
  pitchUsage: { running: 0, startedThisMonth: 0 },
  updates: [] as { table: string; payload: Row; filters: [string, string, unknown][] }[],
  activity: [] as Row[],
  guarded: [] as unknown[],
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/subscription-guard', () => ({
  assertWritable: vi.fn(async (args: unknown) => {
    state.guarded.push(args);
  }),
}));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: vi.fn(async () => state.plan) }));
vi.mock('@/lib/plan-brand-count', () => ({ countPlanBrands: vi.fn(async () => state.brands) }));
vi.mock('@/lib/prompt-locations', async (original) => ({
  ...(await original<typeof import('@/lib/prompt-locations')>()),
  getOrgLocationUsage: vi.fn(async () => ({ total: state.orgLocations, byBrand: new Map() })),
}));
vi.mock('@/lib/pitch-usage', () => ({
  getPitchUsage: vi.fn(async () => state.pitchUsage),
  pitchActivePrompts: vi.fn(async () => state.pitchPrompts),
}));
vi.mock('@/lib/activity-log/record', () => ({
  recordActivity: vi.fn(async (row: Row) => {
    state.activity.push(row);
  }),
  sessionActorId: vi.fn(async () => 'user-1'),
}));

const read = (table: string) => {
  const builder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => ({
      data: table === 'profiles' ? state.profile : state.brand ? { ...state.brand } : null,
      error: null,
    }),
  };
  return builder;
};
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: read,
  }),
}));

function write(table: string) {
  const filters: [string, string, unknown][] = [];
  let payload: Row = {};
  const builder = {
    update: (p: Row) => ((payload = p), builder),
    eq: (column: string, value: unknown) => (filters.push(['eq', column, value]), builder),
    not: (column: string, op: string, value: unknown) => (
      filters.push(['not', column, `${op} ${value}`]),
      builder
    ),
    select: () => builder,
    then: (resolve: (value: unknown) => unknown) => {
      state.updates.push({ table, payload, filters: [...filters] });
      const brand = state.brand;
      const matches =
        table === 'brands' &&
        brand !== null &&
        filters.every(([kind, column, value]) =>
          kind === 'eq' ? brand[column] === value : brand[column] !== null,
        );
      if (matches) Object.assign(brand, payload);
      return resolve({ data: matches ? [{ id: BRAND }] : [], error: null });
    },
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: write } }));

const { convertPitchProject, getPitchRoom } = await import('./pitch-projects');

const agency10 = (overrides: Partial<Plan['limits']> = {}): Plan => ({
  ...PLANS.enterprise,
  contractPlan: 'agency_10',
  limits: { ...PLANS.enterprise.limits, maxBrands: 10, maxPrompts: 1000, ...overrides },
});

const pitchBrand = (overrides: Row = {}): Row => ({
  id: BRAND,
  organization_id: ORG,
  name: 'Northwind Bikes',
  is_active: true,
  staff_stopped_at: null,
  pitch_expires_at: '2026-12-28T10:00:00Z',
  ...overrides,
});

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
  state.profile = { organization_id: ORG, role: 'admin' };
  state.brand = pitchBrand();
  state.plan = agency10();
  state.brands = 6;
  state.orgLocations = 640;
  state.pitchPrompts = 25;
  state.pitchUsage = { running: 2, startedThisMonth: 7 };
  state.updates = [];
  state.activity = [];
  state.guarded = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('convertPitchProject', () => {
  it('checks the plan first, with the brand', async () => {
    await convertPitchProject(BRAND);
    expect(state.guarded).toEqual([{ brandId: BRAND }]);
  });

  it('clears the pitch’s end on the same row, in its own workspace, and logs it', async () => {
    const result = await convertPitchProject(BRAND);

    expect(result).toEqual({ ok: true });
    expect(state.brand?.pitch_expires_at).toBeNull();
    // A running pitch keeps the customer's own pause or not.
    expect(state.updates[0]).toEqual({
      table: 'brands',
      payload: { pitch_expires_at: null },
      filters: [
        ['eq', 'id', BRAND],
        ['eq', 'organization_id', ORG],
        ['not', 'pitch_expires_at', 'is null'],
      ],
    });
    expect(state.updates[1]).toMatchObject({
      table: 'brand_pitches',
      filters: [
        ['eq', 'brand_id', BRAND],
        ['eq', 'organization_id', ORG],
      ],
    });
    expect(state.updates[1].payload.converted_at).toBe('2026-12-23T10:00:00.000Z');
    expect(state.activity).toHaveLength(1);
  });

  it('tracks an ended pitch again, unless staff stopped it', async () => {
    state.brand = pitchBrand({ is_active: false, pitch_expires_at: '2026-12-20T10:00:00Z' });
    await convertPitchProject(BRAND);
    expect(state.updates[0].payload).toEqual({ pitch_expires_at: null, is_active: true });

    state.updates = [];
    state.brand = pitchBrand({
      is_active: false,
      pitch_expires_at: '2026-12-20T10:00:00Z',
      staff_stopped_at: '2026-12-21T00:00:00Z',
    });
    await convertPitchProject(BRAND);
    expect(state.updates[0].payload).toEqual({ pitch_expires_at: null });
  });

  it('needs a free brand on the plan', async () => {
    state.brands = 10;
    const result = await convertPitchProject(BRAND);
    expect(result).toMatchObject({ ok: false, reason: 'brands_full' });
    expect(state.updates).toEqual([]);
  });

  it('needs room for the pitch’s prompts on the plan', async () => {
    state.orgLocations = 990;
    const result = await convertPitchProject(BRAND);
    expect(result).toMatchObject({ ok: false, reason: 'prompts_full' });
    expect(state.updates).toEqual([]);
  });

  it('refuses another workspace’s brand, an ordinary brand, and a Viewer', async () => {
    state.brand = pitchBrand({ organization_id: OTHER_ORG });
    expect(await convertPitchProject(BRAND)).toMatchObject({ ok: false, reason: 'not_found' });

    state.brand = pitchBrand({ pitch_expires_at: null });
    expect(await convertPitchProject(BRAND)).toMatchObject({ ok: false, reason: 'not_pitch' });

    state.brand = pitchBrand();
    state.profile = { organization_id: ORG, role: 'viewer' };
    expect(await convertPitchProject(BRAND)).toMatchObject({ ok: false, reason: 'not_allowed' });
    expect(state.updates).toEqual([]);
  });
});

describe('getPitchRoom', () => {
  it('reads the agency plan’s limits and the workspace’s use', async () => {
    expect(await getPitchRoom()).toEqual({
      limits: { atOnce: 3, perMonth: 10 },
      usage: { running: 2, startedThisMonth: 7 },
      refusal: null,
    });
    state.pitchUsage = { running: 3, startedThisMonth: 7 };
    expect((await getPitchRoom())?.refusal).toBe('running_full');
  });

  it('offers none on a plan without pitches, and none off the cloud', async () => {
    state.plan = PLANS.growth;
    expect((await getPitchRoom())?.refusal).toBe('not_offered');
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(await getPitchRoom()).toBeNull();
  });
});
