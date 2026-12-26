// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Settings › Team & access › Company sign-in (00639): an Admin of a plan
 * with SSO reads and changes their own workspace's company sign-in, never
 * another's, and only picks brands of their own.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const BRAND = '33333333-3333-4333-8333-333333333333';
const FOREIGN_BRAND = '44444444-4444-4444-8444-444444444444';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  profile: null as Row | null,
  sso: true,
  tables: {} as Record<string, Row[]>,
  updates: [] as { payload: Row; filters: [string, unknown][] }[],
  writable: vi.fn(async () => {}),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: state.writable }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ limits: { features: state.sso ? ['sso_saml'] : [] } }),
}));
vi.mock('@/config/plans', () => ({
  hasFeature: (plan: { limits: { features: string[] } }, f: string) =>
    plan.limits.features.includes(f),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.profile ? { id: 'me' } : null } }),
    },
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: state.profile }) }) }),
    }),
  }),
}));

function from(table: string) {
  const filters: [string, unknown, 'eq' | 'in'][] = [];
  let payload: Row | null = null;
  const rows = () =>
    (state.tables[table] ?? []).filter((row) =>
      filters.every(([c, v, op]) =>
        op === 'in' ? (v as unknown[]).includes(row[c]) : row[c] === v,
      ),
    );
  const builder = {
    select: () => builder,
    update: (p: Row) => {
      payload = p;
      return builder;
    },
    eq: (c: string, v: unknown) => {
      filters.push([c, v, 'eq']);
      return builder;
    },
    in: (c: string, v: unknown[]) => {
      filters.push([c, v, 'in']);
      return builder;
    },
    order: () => builder,
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => void) => {
      if (payload) {
        const hit = rows();
        hit.forEach((row) => Object.assign(row, payload));
        state.updates.push({ payload: payload, filters: filters.map(([c, v]) => [c, v]) });
        resolve({ data: hit.map((r) => ({ id: r.id })), error: null });
        return;
      }
      resolve({ data: rows(), error: null });
    },
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));

const recordActivity = vi.hoisted(() => vi.fn(async (_: Record<string, unknown>) => true));
vi.mock('@/lib/activity-log/record', async (original) => ({
  ...(await original<typeof import('@/lib/activity-log/record')>()),
  recordActivity,
}));

const { getSsoSettings, saveSsoSettings } = await import('./sso-settings');

const input = (over: Row = {}) =>
  ({ enforce: true, defaultRole: 'manager', brandScope: 'all', brandIds: [], ...over }) as never;

beforeEach(() => {
  state.profile = { role: 'admin', organization_id: ORG };
  state.sso = true;
  state.updates = [];
  state.writable.mockClear();
  recordActivity.mockClear();
  state.tables = {
    sso_connections: [
      {
        id: 'c1',
        organization_id: ORG,
        default_role: 'analyst',
        brand_scope: 'all',
        brand_ids: [],
        enforce: false,
        sso_domains: [{ domain: 'sirket.com' }, { domain: 'acme.com' }],
      },
      { id: 'c2', organization_id: OTHER, enforce: false },
    ],
    brands: [
      { id: BRAND, name: 'Sirket', organization_id: ORG, is_demo: false },
      { id: FOREIGN_BRAND, name: 'Other', organization_id: OTHER, is_demo: false },
    ],
  };
});

describe('getSsoSettings', () => {
  it("reads the Admin's own workspace: domains, rule and its own brands", async () => {
    expect(await getSsoSettings()).toEqual({
      allowed: true,
      connected: true,
      domains: ['acme.com', 'sirket.com'],
      enforce: false,
      defaultRole: 'analyst',
      brandScope: 'all',
      brandIds: [],
      brands: [{ id: BRAND, name: 'Sirket' }],
    });
  });

  it('is nothing for anyone who is not an Admin', async () => {
    state.profile = { role: 'manager', organization_id: ORG };
    expect(await getSsoSettings()).toBeNull();
  });

  it('says when the plan has no company sign-in, or it is not connected', async () => {
    state.sso = false;
    state.tables.sso_connections = [];
    expect(await getSsoSettings()).toMatchObject({ allowed: false, connected: false });
  });
});

describe('saveSsoSettings', () => {
  it('saves only the own workspace, through the subscription guard', async () => {
    expect(await saveSsoSettings(input())).toEqual({ ok: true });
    expect(state.writable).toHaveBeenCalled();
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].filters).toEqual([['organization_id', ORG]]);
    expect(state.updates[0].payload).toMatchObject({
      enforce: true,
      default_role: 'manager',
      brand_scope: 'all',
      brand_ids: [],
    });
    expect(state.tables.sso_connections[1].enforce).toBe(false);
  });

  it('refuses a non-Admin, a plan without SSO, and a bad role', async () => {
    expect(await saveSsoSettings(input({ defaultRole: 'admin' }))).toEqual({
      ok: false,
      reason: 'invalid',
    });
    state.sso = false;
    expect(await saveSsoSettings(input())).toEqual({ ok: false, reason: 'plan' });
    state.profile = { role: 'analyst', organization_id: ORG };
    expect(await saveSsoSettings(input())).toEqual({ ok: false, reason: 'not_admin' });
    expect(state.updates).toEqual([]);
  });

  it("takes only the workspace's own brands", async () => {
    expect(
      await saveSsoSettings(input({ brandScope: 'selected', brandIds: [FOREIGN_BRAND] })),
    ).toEqual({ ok: false, reason: 'brands' });
    expect(await saveSsoSettings(input({ brandScope: 'selected', brandIds: [] }))).toEqual({
      ok: false,
      reason: 'brands',
    });
    expect(await saveSsoSettings(input({ brandScope: 'selected', brandIds: [BRAND] }))).toEqual({
      ok: true,
    });
    expect(state.updates.at(-1)!.payload.brand_ids).toEqual([BRAND]);
  });

  it('says when company sign-in is not connected', async () => {
    state.tables.sso_connections = [];
    expect(await saveSsoSettings(input())).toEqual({ ok: false, reason: 'not_connected' });
  });
});

describe('the activity log (#3891)', () => {
  it('has what the Admin set, once: a save without a change writes nothing', async () => {
    await saveSsoSettings(input({ brandScope: 'selected', brandIds: [BRAND] }));
    await saveSsoSettings(input({ brandScope: 'selected', brandIds: [BRAND] }));
    expect(recordActivity).toHaveBeenCalledExactlyOnceWith({
      organizationId: ORG,
      actorId: 'me',
      action: 'security.sso_settings_changed',
      target: { type: 'sso_connection', id: 'c1' },
      details: { enforce: true, role: 'manager', brands: 1 },
    });
  });

  it('has nothing for a save that was refused', async () => {
    state.profile = { role: 'manager', organization_id: ORG };
    await saveSsoSettings(input());
    expect(recordActivity).not.toHaveBeenCalled();
  });
});
