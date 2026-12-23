// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Custom roles (00670, #3649) in Settings › Team & access: Admins make,
 * change and delete them, on a plan with custom roles, within what the base
 * allows; everyone reads them, with how many people hold each.
 */

const ME = 'a0000000-0000-4000-8000-000000000001';
const ORG = 'b0000000-0000-4000-8000-000000000001';
const ROLE = 'c0000000-0000-4000-8000-000000000001';

interface Call {
  table: string;
  op: 'select' | 'insert' | 'update' | 'delete';
  payload: unknown;
  filters: [string, unknown][];
}

const db = vi.hoisted(() => ({
  calls: [] as Call[],
  role: 'admin',
  available: true,
  count: 0,
  existing: null as Record<string, unknown> | null,
  writeError: null as { code?: string; message: string } | null,
  holders: [] as { custom_role_id: string }[],
  activity: [] as Record<string, unknown>[],
}));

function from(table: string) {
  const call: Call = { table, op: 'select', payload: null, filters: [] };
  db.calls.push(call);
  const answer = () => {
    if (call.op === 'insert' || call.op === 'update') {
      if (db.writeError) return { data: null, error: db.writeError };
      const row = { id: ROLE, base_role: 'manager', ...(call.payload as object) };
      return { data: call.op === 'update' && !db.existing ? null : row, error: null };
    }
    if (call.op === 'delete') return { data: db.existing, error: null };
    if (table === 'custom_roles') {
      return { data: db.existing ? [db.existing] : [], error: null, count: db.count };
    }
    if (table === 'profiles') return { data: db.holders, error: null, count: 3 };
    return { data: [], error: null };
  };
  const chain: Record<string, unknown> = {
    select: () => chain,
    insert: (payload: unknown) => ((call.op = 'insert'), (call.payload = payload), chain),
    update: (payload: unknown) => ((call.op = 'update'), (call.payload = payload), chain),
    delete: () => ((call.op = 'delete'), chain),
    eq: (column: string, value: unknown) => (call.filters.push([column, value]), chain),
    not: () => chain,
    order: () => chain,
    single: async () => answer(),
    maybeSingle: async () => {
      const a = answer();
      return { ...a, data: Array.isArray(a.data) ? (a.data[0] ?? null) : a.data };
    },
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
  };
  return chain;
}

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: ME } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { role: db.role, organization_id: ORG }, error: null }),
        }),
      }),
    }),
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: (t: string) => from(t) } }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ name: 'Plan', available: db.available }),
}));
vi.mock('@/config/plans', () => ({
  hasFeature: (plan: { available: boolean }, feature: string) =>
    feature === 'custom_roles' && plan.available,
}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
vi.mock('@/lib/activity-log/record', () => ({
  recordActivity: async (entry: Record<string, unknown>) => void db.activity.push(entry),
}));

const { createCustomRole, deleteCustomRole, listCustomRoles, updateCustomRole } =
  await import('./custom-roles');

beforeEach(() => {
  db.calls = [];
  db.role = 'admin';
  db.available = true;
  db.count = 0;
  db.existing = null;
  db.writeError = null;
  db.holders = [];
  db.activity = [];
});

const wrote = (op: Call['op']) => db.calls.find((c) => c.table === 'custom_roles' && c.op === op);

const INPUT = {
  name: '  Content editor ',
  description: 'Writes and publishes',
  baseRole: 'manager',
  permissions: ['publish', 'daily', 'drafts'],
};

describe('createCustomRole', () => {
  it('keeps a role in display order, with view, in the Admin’s workspace, and logs it', async () => {
    const result = await createCustomRole(INPUT);
    expect(result).toMatchObject({ role: { name: 'Content editor', members: 0 } });
    expect(wrote('insert')?.payload).toEqual({
      organization_id: ORG,
      name: 'Content editor',
      description: 'Writes and publishes',
      base_role: 'manager',
      permissions: ['view', 'daily', 'drafts', 'publish'],
      created_by: ME,
    });
    expect(db.activity).toMatchObject([
      { action: 'team.custom_role_created', target: { type: 'custom_role', id: ROLE } },
    ]);
  });

  it('refuses a permission the base doesn’t allow, or no name, writing nothing', async () => {
    for (const input of [
      { ...INPUT, baseRole: 'analyst' },
      { ...INPUT, baseRole: 'admin' },
      { ...INPUT, permissions: ['view', 'delete_brands'] },
      { ...INPUT, name: '   ' },
    ]) {
      expect(await createCustomRole(input)).toMatchObject({ code: 'invalid' });
    }
    expect(wrote('insert')).toBeUndefined();
  });

  it('lets members and billing on a Manager base only', async () => {
    const people = { ...INPUT, permissions: ['members', 'billing'] };
    expect(await createCustomRole(people)).toMatchObject({ role: {} });
    expect(await createCustomRole({ ...people, baseRole: 'analyst' })).toMatchObject({
      code: 'invalid',
    });
  });

  it('says a name taken, the limit, and a plan without custom roles', async () => {
    db.writeError = { code: '23505', message: 'duplicate' };
    expect(await createCustomRole(INPUT)).toMatchObject({ code: 'name_taken' });
    db.writeError = null;
    db.count = 20;
    expect(await createCustomRole(INPUT)).toMatchObject({ code: 'limit' });
    db.count = 0;
    db.available = false;
    expect(await createCustomRole(INPUT)).toMatchObject({ code: 'plan' });
  });

  it('refuses anyone but an Admin', async () => {
    for (const role of ['manager', 'analyst', 'agency_partner']) {
      db.role = role;
      await expect(createCustomRole(INPUT)).rejects.toMatchObject({ code: 'admin_required' });
      await expect(updateCustomRole(ROLE, INPUT)).rejects.toMatchObject({
        code: 'admin_required',
      });
      await expect(deleteCustomRole(ROLE)).rejects.toMatchObject({ code: 'admin_required' });
    }
    expect(db.calls.filter((c) => c.op !== 'select')).toEqual([]);
  });
});

describe('updateCustomRole', () => {
  it('keeps the role’s base, whatever is asked, in the workspace only', async () => {
    db.existing = { id: ROLE, base_role: 'analyst' };
    expect(await updateCustomRole(ROLE, { ...INPUT, permissions: ['daily'] })).toMatchObject({
      role: { members: 3 },
    });
    expect(wrote('update')?.payload).toEqual({
      name: 'Content editor',
      description: 'Writes and publishes',
      permissions: ['view', 'daily'],
    });
    expect(wrote('update')?.filters).toContainEqual(['organization_id', ORG]);
    db.calls = [];
    // On the Analyst base it holds, publish is too much.
    expect(await updateCustomRole(ROLE, INPUT)).toMatchObject({ code: 'invalid' });
    expect(wrote('update')).toBeUndefined();
  });

  it('answers not found for another workspace’s role or a bad id', async () => {
    expect(await updateCustomRole(ROLE, INPUT)).toMatchObject({ code: 'not_found' });
    expect(await updateCustomRole('nope', INPUT)).toMatchObject({ code: 'not_found' });
  });
});

describe('deleteCustomRole', () => {
  it('deletes in the workspace only, and logs its name', async () => {
    db.existing = { id: ROLE, name: 'Content editor' };
    expect(await deleteCustomRole(ROLE)).toEqual({ ok: true });
    expect(wrote('delete')?.filters).toEqual([
      ['id', ROLE],
      ['organization_id', ORG],
    ]);
    expect(db.activity).toMatchObject([
      { action: 'team.custom_role_deleted', details: { name: 'Content editor' } },
    ]);
    db.existing = null;
    expect(await deleteCustomRole(ROLE)).toMatchObject({ code: 'not_found' });
  });
});

describe('listCustomRoles', () => {
  it('lists the roles with their holders, for anyone, and who may change them', async () => {
    db.role = 'analyst';
    db.existing = {
      id: ROLE,
      name: 'Content editor',
      description: null,
      base_role: 'manager',
      permissions: ['view', 'publish'],
    };
    db.holders = [{ custom_role_id: ROLE }, { custom_role_id: ROLE }];
    expect(await listCustomRoles()).toEqual({
      roles: [
        {
          id: ROLE,
          name: 'Content editor',
          description: null,
          baseRole: 'manager',
          permissions: ['view', 'publish'],
          members: 2,
        },
      ],
      available: true,
      canManage: false,
    });
  });
});
