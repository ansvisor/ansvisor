// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Settings › Team & access › Sign-in & security: the IP allowlist (00684,
 * #3491). An Admin of a plan with it lists addresses for their own workspace
 * only, and the server never lets them lock themselves out.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const RULE_OFFICE = '33333333-3333-4333-8333-333333333333';
const RULE_VPN = '44444444-4444-4444-8444-444444444444';
const RULE_FOREIGN = '55555555-5555-4555-8555-555555555555';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  profile: null as Row | null,
  allowed: true,
  ip: null as string | null,
  tables: {} as Record<string, Row[]>,
  activity: [] as Row[],
  forgotten: [] as string[],
  writable: vi.fn(async () => {}),
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: state.writable }));
vi.mock('@/lib/ip-allowlist/client-ip', () => ({ clientIpFromHeaders: () => state.ip }));
vi.mock('@/lib/ip-allowlist/access', () => ({
  forgetIpAllowlist: (id: string) => state.forgotten.push(id),
}));
vi.mock('@/lib/activity-log/record', () => ({
  recordActivity: async (entry: Row) => {
    state.activity.push(entry);
  },
}));
vi.mock('@/lib/member-emails', () => ({ readMemberEmails: async () => new Map() }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ limits: { features: state.allowed ? ['ip_allowlist'] : [] } }),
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
  const filters: [string, unknown, 'eq' | 'in' | 'gte'][] = [];
  let mode: 'select' | 'update' | 'insert' | 'delete' = 'select';
  let payload: Row | null = null;
  let head = false;
  const rows = () =>
    (state.tables[table] ?? []).filter((row) =>
      filters.every(([c, v, op]) =>
        op === 'in'
          ? (v as unknown[]).includes(row[c])
          : op === 'gte'
            ? String(row[c]) >= String(v)
            : row[c] === v,
      ),
    );
  const run = () => {
    if (mode === 'insert') {
      const row = { id: `new-${(state.tables[table] ?? []).length}`, ...payload };
      (state.tables[table] ??= []).push(row);
      return { data: [row], error: null };
    }
    if (mode === 'update') {
      const hit = rows();
      hit.forEach((row) => Object.assign(row, payload));
      return { data: hit, error: null };
    }
    if (mode === 'delete') {
      const hit = rows();
      state.tables[table] = (state.tables[table] ?? []).filter((r) => !hit.includes(r));
      return { data: hit, error: null };
    }
    const hit = rows();
    return head ? { data: null, count: hit.length, error: null } : { data: hit, error: null };
  };
  const builder = {
    select: (_cols?: string, opts?: { head?: boolean }) => {
      head = Boolean(opts?.head);
      return builder;
    },
    insert: (p: Row) => {
      mode = 'insert';
      payload = p;
      return builder;
    },
    update: (p: Row) => {
      mode = 'update';
      payload = p;
      return builder;
    },
    delete: () => {
      mode = 'delete';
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
    gte: (c: string, v: unknown) => {
      filters.push([c, v, 'gte']);
      return builder;
    },
    order: () => builder,
    single: async () => {
      const r = run();
      return { data: (r.data as Row[] | null)?.[0] ?? null, error: null };
    },
    then: (resolve: (v: unknown) => void) => resolve(run()),
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));

const { addIpRule, disableIpAllowlist, enableIpAllowlist, getIpAllowlistSettings, removeIpRule } =
  await import('./ip-allowlist');

const org = () => state.tables.organizations.find((o) => o.id === ORG)!;
const rulesOf = (id: string) =>
  state.tables.organization_ip_rules.filter((r) => r.organization_id === id);

beforeEach(() => {
  state.profile = { role: 'admin', organization_id: ORG };
  state.allowed = true;
  state.ip = '203.0.113.7';
  state.activity = [];
  state.forgotten = [];
  state.writable.mockClear();
  state.tables = {
    organizations: [
      { id: ORG, ip_allowlist_enabled: false },
      { id: OTHER, ip_allowlist_enabled: false },
    ],
    organization_ip_rules: [
      {
        id: RULE_OFFICE,
        organization_id: ORG,
        cidr: '203.0.113.0/24',
        label: 'Head office',
        created_by: 'me',
        created_at: '2026-12-20T10:00:00Z',
      },
      {
        id: RULE_VPN,
        organization_id: ORG,
        cidr: '198.51.100.9/32',
        label: 'VPN',
        created_by: null,
        created_at: '2026-12-21T10:00:00Z',
      },
      {
        id: RULE_FOREIGN,
        organization_id: OTHER,
        cidr: '192.0.2.0/24',
        label: '',
        created_by: null,
        created_at: '2026-12-21T10:00:00Z',
      },
    ],
    profiles: [{ id: 'me', organization_id: ORG, full_name: 'Ayşe' }],
    workspace_activity_log: [
      { id: 'a1', organization_id: ORG, action: 'security.ip_refused', created_at: '2999-01-01' },
      { id: 'a2', organization_id: OTHER, action: 'security.ip_refused', created_at: '2999-01-01' },
    ],
  };
});

describe('getIpAllowlistSettings', () => {
  it("reads the Admin's own list, with where they are and who added what", async () => {
    expect(await getIpAllowlistSettings()).toEqual({
      allowed: true,
      enabled: false,
      rules: [
        {
          id: RULE_OFFICE,
          cidr: '203.0.113.0/24',
          label: 'Head office',
          createdByName: 'Ayşe',
          createdAt: '2026-12-20T10:00:00Z',
        },
        {
          id: RULE_VPN,
          cidr: '198.51.100.9',
          label: 'VPN',
          createdByName: null,
          createdAt: '2026-12-21T10:00:00Z',
        },
      ],
      yourIp: '203.0.113.7',
      yourRange: '203.0.113.0/24',
      refusedLast7Days: 1,
    });
  });

  it('is nothing for anyone who is not an Admin', async () => {
    state.profile = { role: 'manager', organization_id: ORG };
    expect(await getIpAllowlistSettings()).toBeNull();
  });
});

describe('addIpRule', () => {
  it('adds a range to the own workspace, written back the short way, and logs it', async () => {
    expect(await addIpRule({ cidr: ' 2001:DB8::/32 ', label: 'Berlin' })).toEqual({ ok: true });
    expect(rulesOf(ORG).map((r) => r.cidr)).toContain('2001:db8::/32');
    expect(rulesOf(OTHER)).toHaveLength(1);
    expect(state.activity).toEqual([
      expect.objectContaining({
        organizationId: ORG,
        action: 'security.ip_rule_added',
        details: { cidr: '2001:db8::/32', label: 'Berlin' },
      }),
    ]);
    expect(state.forgotten).toEqual([ORG]);
    expect(state.writable).toHaveBeenCalled();
  });

  it.each([
    ['not an address', 'invalid'],
    ['300.1.1.1', 'invalid'],
    ['0.0.0.0/0', 'too_broad'],
    ['::/0', 'too_broad'],
    ['198.51.100.9', 'duplicate'],
  ])('refuses %s (%s)', async (cidr, reason) => {
    expect(await addIpRule({ cidr, label: '' })).toEqual({ ok: false, reason });
    expect(state.activity).toEqual([]);
  });

  it('refuses on a plan without it', async () => {
    state.allowed = false;
    expect(await addIpRule({ cidr: '192.0.2.1', label: '' })).toEqual({
      ok: false,
      reason: 'plan',
    });
  });

  it('holds at most 100 entries', async () => {
    for (let i = 0; i < 98; i++) {
      state.tables.organization_ip_rules.push({
        id: `r${i}`,
        organization_id: ORG,
        cidr: `10.0.${i}.0/24`,
        label: '',
        created_by: null,
        created_at: '2026-12-22T00:00:00Z',
      });
    }
    expect(await addIpRule({ cidr: '192.0.2.1', label: '' })).toEqual({
      ok: false,
      reason: 'limit',
    });
  });

  it('is only for Admins', async () => {
    state.profile = { role: 'manager', organization_id: ORG };
    await expect(addIpRule({ cidr: '192.0.2.1', label: '' })).rejects.toMatchObject({
      code: 'admin_required',
    });
  });
});

describe('removeIpRule', () => {
  it("never removes another workspace's entry", async () => {
    expect(await removeIpRule({ id: RULE_FOREIGN })).toEqual({ ok: false, reason: 'not_found' });
    expect(rulesOf(OTHER)).toHaveLength(1);
  });

  it('removes any entry while the list is off', async () => {
    expect(await removeIpRule({ id: RULE_OFFICE })).toEqual({ ok: true });
    expect(rulesOf(ORG).map((r) => r.id)).toEqual([RULE_VPN]);
    expect(state.activity[0]).toMatchObject({ action: 'security.ip_rule_removed' });
  });

  it("while it's on, refuses the entry the Admin is connected through", async () => {
    org().ip_allowlist_enabled = true;
    expect(await removeIpRule({ id: RULE_OFFICE })).toEqual({ ok: false, reason: 'self' });
    expect(rulesOf(ORG)).toHaveLength(2);
    // Another entry is fine.
    expect(await removeIpRule({ id: RULE_VPN })).toEqual({ ok: true });
  });
});

describe('enableIpAllowlist', () => {
  it('turns it on when the current address is in the list', async () => {
    expect(await enableIpAllowlist()).toEqual({ ok: true });
    expect(org().ip_allowlist_enabled).toBe(true);
    expect(state.tables.organizations.find((o) => o.id === OTHER)!.ip_allowlist_enabled).toBe(
      false,
    );
    expect(state.activity[0]).toMatchObject({
      action: 'security.ip_allowlist_enabled',
      details: { count: 2 },
    });
  });

  it('refuses when the current address is not listed or unknown', async () => {
    state.ip = '192.0.2.50';
    expect(await enableIpAllowlist()).toEqual({ ok: false, reason: 'not_listed' });
    state.ip = null;
    expect(await enableIpAllowlist()).toEqual({ ok: false, reason: 'unknown_ip' });
    expect(org().ip_allowlist_enabled).toBe(false);
  });

  it('refuses an empty list and a plan without it', async () => {
    state.tables.organization_ip_rules = [];
    expect(await enableIpAllowlist()).toEqual({ ok: false, reason: 'empty' });
    state.allowed = false;
    expect(await enableIpAllowlist()).toEqual({ ok: false, reason: 'plan' });
  });
});

describe('disableIpAllowlist', () => {
  it('turns it off on any plan, even read-only', async () => {
    org().ip_allowlist_enabled = true;
    state.allowed = false;
    expect(await disableIpAllowlist()).toEqual({ ok: true });
    expect(org().ip_allowlist_enabled).toBe(false);
    expect(state.writable).not.toHaveBeenCalled();
    expect(state.activity[0]).toMatchObject({ action: 'security.ip_allowlist_disabled' });
  });
});
