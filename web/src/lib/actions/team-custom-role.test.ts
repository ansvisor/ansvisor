// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Managing the team by a custom role (00670, #3649): a Manager whose custom
 * role holds `members` invites, changes and removes people, but only within
 * their own access. Never an Admin, never a role with a permission they lack,
 * never a brand they can't open. Anyone else is still refused.
 */

const ME = 'a0000000-0000-4000-8000-000000000001';
const BOB = 'a0000000-0000-4000-8000-000000000002';
const ORG = 'b0000000-0000-4000-8000-000000000001';
const ACME = 'c0000000-0000-4000-8000-000000000001';
const GLOBEX = 'c0000000-0000-4000-8000-000000000002';

interface Call {
  table: string;
  op: 'select' | 'insert' | 'update';
  payload: unknown;
  filters: [string, unknown][];
}

const db = vi.hoisted(() => ({
  calls: [] as Call[],
  rpcs: [] as [string, Record<string, unknown>][],
  rpcError: null as { code?: string; message: string } | null,
  viewerRole: 'admin',
  targetRole: 'analyst',
  invitation: null as Record<string, unknown> | null,
  permissions: null as string[] | null,
  ownBrands: 'all' as 'all' | string[],
  customRole: null as Record<string, unknown> | null,
  customRolesOnPlan: true,
}));

function from(table: string) {
  const call: Call = { table, op: 'select', payload: null, filters: [] };
  db.calls.push(call);
  const answer = () => {
    if (call.op !== 'select') return { data: { id: 'new' }, error: null };
    if (table === 'brands') {
      return {
        data: [
          { id: ACME, name: 'Acme' },
          { id: GLOBEX, name: 'Globex' },
        ],
        error: null,
      };
    }
    if (table === 'profiles') {
      const byId = call.filters.find(([column]) => column === 'id')?.[1];
      if (byId === BOB) return { data: { role: db.targetRole }, error: null };
      return {
        data: [
          { id: ME, full_name: 'Ada', avatar_url: null, role: db.viewerRole, created_at: '1' },
          { id: BOB, full_name: 'Bob', avatar_url: null, role: 'analyst', created_at: '2' },
        ],
        error: null,
        count: 2,
      };
    }
    if (table === 'invitations') return { data: db.invitation, error: null, count: 0 };
    if (table === 'custom_roles') return { data: db.customRole, error: null };
    return { data: [], error: null, count: 0 };
  };
  const chain: Record<string, unknown> = {
    select: () => chain,
    insert: (payload: unknown) => ((call.op = 'insert'), (call.payload = payload), chain),
    update: (payload: unknown) => ((call.op = 'update'), (call.payload = payload), chain),
    eq: (column: string, value: unknown) => (call.filters.push([column, value]), chain),
    neq: (column: string, value: unknown) => (call.filters.push([`not ${column}`, value]), chain),
    order: () => chain,
    limit: () => chain,
    single: async () => answer(),
    maybeSingle: async () => answer(),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
  };
  return chain;
}

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: ME, email: 'ada@acme.test' } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: { id: ME, role: db.viewerRole, organization_id: ORG },
            error: null,
          }),
        }),
      }),
    }),
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => from(table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.rpcs.push([name, args]);
      return db.rpcError
        ? { data: null, error: db.rpcError }
        : { data: name === 'set_member_brand_access' ? args.p_brand_ids : {}, error: null };
    },
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: [] } }),
        inviteUserByEmail: (...args: unknown[]) => inviteUserByEmail(...args),
      },
    },
  },
}));
// The invite email Supabase sends: who to, and where its link leads.
const inviteUserByEmail = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<object>>(async () => ({})),
);
// Our own invite e-mail, for an address Supabase sends none (already registered).
const sendInviteEmail = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/lib/invite-email', () => ({ sendInviteEmail }));
vi.mock('@/lib/member-emails', () => ({
  readMemberEmails: async () =>
    new Map([
      [ME, 'ada@acme.test'],
      [BOB, 'bob@acme.test'],
    ]),
}));
vi.mock('@/lib/brand-access', () => ({
  brandAccessOf: async () => db.ownBrands,
  // Both see Acme Coffee; nobody sees another brand.
  brandReaders: async (_org: string, ids: string[]) =>
    ids.includes(ACME)
      ? new Map([
          [ME, new Set([ACME])],
          [BOB, new Set([ACME])],
        ])
      : new Map(),
  readMemberBrandAccess: async () =>
    new Map([
      [ME, { scope: 'all', brandIds: [] }],
      [BOB, { scope: 'selected', brandIds: [ACME] }],
    ]),
}));
vi.mock('@/lib/guards/plan-guard', () => ({
  enforceLimit: vi.fn(),
  getOrgPlan: async () => ({ name: 'Growth', limits: { maxTeamMembers: 5, maxBrands: 4 } }),
}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
vi.mock('@/config/plans', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hasFeature: (_plan: unknown, feature: string) =>
    feature === 'custom_roles' && db.customRolesOnPlan,
}));
vi.mock('@/lib/custom-role-permissions', () => ({
  customRolePermissionsOf: async (_user: string, _org: string, role: string) =>
    role === 'admin' ? null : db.permissions,
  mayDoAdminWork: async (_user: string, _org: string, role: string, permission: string) =>
    role === 'admin' || (role === 'manager' && !!db.permissions?.includes(permission)),
}));

const {
  inviteMember,
  listShareableBrands,
  removeMember,
  resendInvitation,
  revokeInvitation,
  setMemberBrands,
  updateMemberRole,
} = await import('./team');

const MANAGER = ['view', 'daily', 'prompts', 'tracking', 'ai', 'drafts', 'agents', 'publish'];

beforeEach(() => {
  db.calls = [];
  db.rpcs = [];
  db.rpcError = null;
  db.viewerRole = 'manager';
  db.targetRole = 'analyst';
  db.invitation = null;
  db.permissions = ['view', 'daily', 'members'];
  db.ownBrands = [ACME];
  db.customRole = null;
  db.customRolesOnPlan = true;
});

const wrote = (table: string, op: 'insert' | 'update') =>
  db.calls.find((c) => c.table === table && c.op === op);

describe('a Manager whose custom role holds members', () => {
  it('invites to a role and brands they have themselves', async () => {
    const result = await inviteMember('cal@acme.test', 'analyst', {
      scope: 'selected',
      brandIds: [ACME],
    });
    expect(result).toMatchObject({ emailSent: true });
    expect(wrote('invitations', 'insert')?.payload).toMatchObject({
      role: 'analyst',
      brand_scope: 'selected',
      brand_ids: [ACME],
    });
  });

  it('never gives Admin, a role with a permission they lack, or a brand they can’t open', async () => {
    const own = { scope: 'selected' as const, brandIds: [ACME] };
    for (const [role, brands] of [
      ['admin', own],
      ['manager', own],
      ['analyst', { scope: 'selected' as const, brandIds: [GLOBEX] }],
      ['analyst', { scope: 'all' as const, brandIds: [] }],
    ] as const) {
      expect(
        await inviteMember('cal@acme.test', role, { ...brands, brandIds: [...brands.brandIds] }),
      ).toEqual({
        error: 'You can only give access you have yourself',
        code: 'beyond_own_access',
      });
    }
    expect(wrote('invitations', 'insert')).toBeUndefined();
  });

  it('gives a Manager once every Manager permission is theirs, and All brands once they have it', async () => {
    db.permissions = [...MANAGER, 'members'];
    db.ownBrands = 'all';
    expect(await inviteMember('cal@acme.test', 'manager')).toMatchObject({ emailSent: true });
  });

  it('shares only their own brands', async () => {
    expect(await listShareableBrands()).toEqual([{ id: ACME, name: 'Acme' }]);
    expect(
      await setMemberBrands(BOB, { scope: 'selected', brandIds: [ACME, GLOBEX] }),
    ).toMatchObject({ code: 'beyond_own_access' });
    expect(db.rpcs).toEqual([]);
    expect(await setMemberBrands(BOB, { scope: 'selected', brandIds: [ACME] })).toEqual({
      brandAccess: { scope: 'selected', brandIds: [ACME] },
    });
  });

  it('changes and removes people, but never an Admin, and never gives Admin', async () => {
    await updateMemberRole(BOB, 'analyst');
    expect(wrote('profiles', 'update')?.payload).toEqual({ role: 'analyst', custom_role_id: null });
    await expect(updateMemberRole(BOB, 'admin')).rejects.toMatchObject({ code: 'admin_required' });
    db.calls = [];
    db.targetRole = 'admin';
    await expect(updateMemberRole(BOB, 'analyst')).rejects.toMatchObject({
      code: 'admin_required',
    });
    await expect(removeMember(BOB)).rejects.toMatchObject({ code: 'admin_required' });
    expect(wrote('profiles', 'update')).toBeUndefined();
    db.targetRole = 'analyst';
    await removeMember(BOB);
    expect(wrote('profiles', 'update')?.payload).toEqual({ organization_id: null });
  });

  it('revokes no Admin’s invitation, and resends only access they may give', async () => {
    await revokeInvitation('i1');
    expect(wrote('invitations', 'update')?.filters).toContainEqual(['not role', 'admin']);
    db.invitation = {
      id: 'i1',
      status: 'pending',
      role: 'admin',
      email: 'x@acme.test',
      token: 't',
    };
    await expect(resendInvitation('i1')).rejects.toMatchObject({ code: 'admin_required' });
    db.invitation = { ...db.invitation, role: 'analyst', brand_scope: 'all' };
    await expect(resendInvitation('i1')).rejects.toMatchObject({ code: 'admin_required' });
    db.invitation = { ...db.invitation, brand_scope: 'selected', brand_ids: [ACME] };
    expect(await resendInvitation('i1')).toMatchObject({ inviteLink: expect.any(String) });
  });
});

describe('without members', () => {
  it('refuses a Manager or an Analyst, custom role or none', async () => {
    for (const [role, permissions] of [
      ['manager', null],
      ['manager', ['view', 'daily']],
      ['analyst', ['view', 'daily', 'members']],
    ] as const) {
      db.viewerRole = role;
      db.permissions = permissions as string[] | null;
      await expect(inviteMember('cal@acme.test', 'analyst')).rejects.toMatchObject({
        code: 'admin_required',
      });
      await expect(removeMember(BOB)).rejects.toMatchObject({ code: 'admin_required' });
    }
    expect(db.calls.filter((c) => c.op !== 'select')).toEqual([]);
  });
});

describe('giving a custom role (00670)', () => {
  const ROLE_ID = 'd0000000-0000-4000-8000-000000000001';

  beforeEach(() => {
    db.viewerRole = 'admin';
    db.permissions = null;
  });

  it('sets its base as the role, with it, and logs its name', async () => {
    db.customRole = {
      name: 'Content editor',
      base_role: 'manager',
      permissions: ['view', 'publish'],
    };
    await updateMemberRole(BOB, 'analyst', ROLE_ID);
    expect(wrote('profiles', 'update')?.payload).toEqual({
      role: 'manager',
      custom_role_id: ROLE_ID,
    });
  });

  it('takes a custom role away with a built-in role', async () => {
    await updateMemberRole(BOB, 'manager');
    expect(wrote('profiles', 'update')?.payload).toEqual({ role: 'manager', custom_role_id: null });
  });

  it('refuses another workspace’s role, or one without the plan', async () => {
    await expect(updateMemberRole(BOB, 'manager', ROLE_ID)).rejects.toThrow('Role not found');
    db.customRole = { name: 'Content editor', base_role: 'manager', permissions: ['view'] };
    db.customRolesOnPlan = false;
    await expect(updateMemberRole(BOB, 'manager', ROLE_ID)).rejects.toThrow(/Enterprise/);
    expect(wrote('profiles', 'update')).toBeUndefined();
  });

  it('lets a Manager who manages the team give only a role whose permissions are theirs', async () => {
    db.viewerRole = 'manager';
    db.permissions = ['view', 'daily', 'members'];
    db.customRole = { name: 'Publisher', base_role: 'manager', permissions: ['view', 'publish'] };
    await expect(updateMemberRole(BOB, 'manager', ROLE_ID)).rejects.toMatchObject({
      code: 'admin_required',
    });
    db.customRole = { name: 'Helper', base_role: 'analyst', permissions: ['view', 'daily'] };
    await updateMemberRole(BOB, 'manager', ROLE_ID);
    expect(wrote('profiles', 'update')?.payload).toEqual({
      role: 'analyst',
      custom_role_id: ROLE_ID,
    });
  });
});
