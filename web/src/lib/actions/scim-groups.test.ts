// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Settings › Team & access › Provisioning (SCIM), #3483 part 7: an Admin
 * maps the groups the identity provider pushed to a team and a role (their
 * people follow at once), stops using one, and reads the sync log; always in
 * their own workspace, never by an id from the browser alone.
 */

const ME = 'a0000000-0000-4000-8000-000000000001';
const ANA = 'a0000000-0000-4000-8000-000000000002';
const NONAME = 'a0000000-0000-4000-8000-000000000003';
const ORG = 'b0000000-0000-4000-8000-000000000001';
const OTHER_ORG = 'b0000000-0000-4000-8000-000000000002';
const SEO = 'c0000000-0000-4000-8000-000000000001';
const SALES = 'c0000000-0000-4000-8000-000000000002';
const THEIRS = 'c0000000-0000-4000-8000-000000000003';
const TEAM = 'd0000000-0000-4000-8000-000000000001';
const THEIR_TEAM = 'd0000000-0000-4000-8000-000000000002';
const WRITER = 'e0000000-0000-4000-8000-000000000001';
const ID1 = 'f0000000-0000-4000-8000-000000000001';
const ID2 = 'f0000000-0000-4000-8000-000000000002';
const ID3 = 'f0000000-0000-4000-8000-000000000003';

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

const db = vi.hoisted(() => ({
  role: 'admin',
  allowed: true,
  tables: {} as Record<string, Row[]>,
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  activity: [] as Record<string, unknown>[],
  upsertError: null as { code: string; message: string } | null,
}));

/** Enough of PostgREST's builder for these actions, over in-memory tables. */
function from(table: string) {
  const filters: Filter[] = [];
  let head = false;
  let op: 'select' | 'delete' = 'select';
  let order: { col: string; asc: boolean } | null = null;
  let limit = Infinity;
  const run = () => {
    const all = db.tables[table] ?? [];
    const hit = all.filter((row) => filters.every((f) => f(row)));
    if (op === 'delete') {
      db.tables[table] = all.filter((row) => !hit.includes(row));
      return { data: hit, error: null, count: null };
    }
    let rows = [...hit];
    if (order) {
      const { col, asc } = order;
      rows.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (asc ? 1 : -1));
    }
    rows = rows.slice(0, limit);
    return { data: head ? null : rows, error: null, count: hit.length };
  };
  const chain: Record<string, unknown> = {
    select: (_cols?: string, opts?: { head?: boolean }) => ((head = Boolean(opts?.head)), chain),
    eq: (col: string, val: unknown) => (filters.push((r) => r[col] === val), chain),
    neq: (col: string, val: unknown) => (filters.push((r) => r[col] !== val), chain),
    gte: (col: string, val: string) => (filters.push((r) => String(r[col]) >= val), chain),
    in: (col: string, vals: unknown[]) => (filters.push((r) => vals.includes(r[col])), chain),
    order: (col: string, o?: { ascending?: boolean }) => (
      (order = { col, asc: o?.ascending ?? true }),
      chain
    ),
    limit: (n: number) => ((limit = n), chain),
    delete: () => ((op = 'delete'), chain),
    upsert: async (row: Row) => {
      if (db.upsertError) return { error: db.upsertError };
      const rows = (db.tables[table] ??= []);
      const at = rows.findIndex((r) => r.group_id === row.group_id);
      if (at >= 0) rows[at] = { ...rows[at], ...row };
      else rows.push(row);
      return { error: null };
    },
    maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => resolve(run()),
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
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (t: string) => from(t),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.rpcs.push({ fn, args });
      return { data: (args.p_identity_ids as string[] | undefined)?.length ?? 0, error: null };
    },
  },
}));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ allowed: db.allowed }),
}));
vi.mock('@/config/plans', () => ({
  hasFeature: (plan: { allowed: boolean }, feature: string) =>
    feature === 'sso_saml' && plan.allowed,
}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
vi.mock('@/lib/member-emails', () => ({
  readMemberEmails: async (ids: string[]) =>
    new Map(ids.map((id) => [id, `${id.slice(-1)}@acme.example`])),
}));
vi.mock('@/lib/activity-log/record', () => ({
  recordActivity: async (entry: Record<string, unknown>) => void db.activity.push(entry),
}));

const { getScimGroups, saveScimGroupMapping, removeScimGroupMapping, getScimLog } =
  await import('./scim');
const { assertWritable } = await import('@/lib/subscription-guard');

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

beforeEach(() => {
  db.role = 'admin';
  db.allowed = true;
  db.rpcs = [];
  db.activity = [];
  db.upsertError = null;
  vi.mocked(assertWritable).mockClear();
  db.tables = {
    scim_groups: [
      { id: SEO, organization_id: ORG, display_name: 'SEO' },
      { id: SALES, organization_id: ORG, display_name: 'Sales' },
      { id: THEIRS, organization_id: OTHER_ORG, display_name: 'Theirs' },
    ],
    scim_group_members: [
      { group_id: SEO, organization_id: ORG, identity_id: ID1 },
      { group_id: SEO, organization_id: ORG, identity_id: ID2 },
      { group_id: SALES, organization_id: ORG, identity_id: ID3 },
      { group_id: THEIRS, organization_id: OTHER_ORG, identity_id: ID3 },
    ],
    scim_group_mappings: [
      {
        group_id: SALES,
        organization_id: ORG,
        team_id: null,
        role: 'manager',
        custom_role_id: null,
        priority: 1,
      },
    ],
    teams: [
      { id: TEAM, organization_id: ORG, name: 'Growth' },
      { id: THEIR_TEAM, organization_id: OTHER_ORG, name: 'Theirs' },
    ],
    custom_roles: [{ id: WRITER, organization_id: ORG, name: 'Writer', base_role: 'analyst' }],
    scim_identities: [{ id: ID3, organization_id: ORG, user_name: 'deniz@acme.example' }],
    profiles: [
      { id: ANA, organization_id: ORG, full_name: 'Ana Lima' },
      { id: NONAME, organization_id: ORG, full_name: null },
    ],
    scim_events: [],
  };
});

describe('getScimGroups', () => {
  it('lists the workspace’s groups, mapped first by order, with their people', async () => {
    expect(await getScimGroups()).toEqual([
      {
        id: SALES,
        displayName: 'Sales',
        members: 1,
        mapping: { teamId: null, role: 'manager', customRoleId: null, priority: 1 },
      },
      { id: SEO, displayName: 'SEO', members: 2, mapping: null },
    ]);
  });

  it('shows nothing to anyone who isn’t an Admin', async () => {
    db.role = 'manager';
    expect(await getScimGroups()).toBeNull();
  });
});

describe('saveScimGroupMapping', () => {
  const input = {
    groupId: SEO,
    teamId: TEAM,
    role: 'analyst' as const,
    customRoleId: WRITER,
    priority: 2,
  };

  it('maps the group and gives its people the team and role at once', async () => {
    expect(await saveScimGroupMapping(input)).toEqual({ ok: true, changed: 2 });
    expect(assertWritable).toHaveBeenCalled();
    expect(db.tables.scim_group_mappings).toContainEqual(
      expect.objectContaining({
        group_id: SEO,
        organization_id: ORG,
        team_id: TEAM,
        role: 'analyst',
        custom_role_id: WRITER,
        priority: 2,
        created_by: ME,
      }),
    );
    expect(db.rpcs).toEqual([
      { fn: 'scim_apply_access', args: { p_organization_id: ORG, p_identity_ids: [ID1, ID2] } },
    ]);
    expect(db.activity).toEqual([
      expect.objectContaining({
        organizationId: ORG,
        action: 'team.scim_group_mapped',
        target: { type: 'scim_group', id: SEO },
        details: { name: 'SEO', role: 'analyst', priority: 2 },
      }),
    ]);
  });

  it('never maps another workspace’s group, or to its team', async () => {
    expect(await saveScimGroupMapping({ ...input, groupId: THEIRS })).toMatchObject({
      code: 'not_found',
    });
    expect(await saveScimGroupMapping({ ...input, teamId: THEIR_TEAM })).toMatchObject({
      code: 'invalid',
    });
    expect(db.rpcs).toEqual([]);
  });

  it('refuses a custom role on another role, and an order out of range', async () => {
    expect(await saveScimGroupMapping({ ...input, role: 'manager' })).toMatchObject({
      code: 'invalid',
    });
    expect(await saveScimGroupMapping({ ...input, priority: 0 })).toMatchObject({
      code: 'invalid',
    });
    expect(await saveScimGroupMapping({ ...input, priority: 1.5 })).toMatchObject({
      code: 'invalid',
    });
    expect(
      await saveScimGroupMapping({ ...input, role: 'owner' as never, customRoleId: null }),
    ).toMatchObject({ code: 'invalid' });
  });

  it('says when another group has the order', async () => {
    db.upsertError = { code: '23505', message: 'duplicate key' };
    expect(await saveScimGroupMapping(input)).toMatchObject({ code: 'priority_taken' });
    expect(db.rpcs).toEqual([]);
  });

  it('needs an Admin, on a plan with SCIM', async () => {
    db.allowed = false;
    expect(await saveScimGroupMapping(input)).toMatchObject({ code: 'plan' });
    db.role = 'manager';
    await expect(saveScimGroupMapping(input)).rejects.toMatchObject({ code: 'admin_required' });
  });
});

describe('removeScimGroupMapping', () => {
  it('stops using the group and gives its people their access again', async () => {
    expect(await removeScimGroupMapping(SALES)).toEqual({ ok: true, changed: 1 });
    expect(assertWritable).toHaveBeenCalled();
    expect(db.tables.scim_group_mappings).toEqual([]);
    expect(db.rpcs).toEqual([
      { fn: 'scim_apply_access', args: { p_organization_id: ORG, p_identity_ids: [ID3] } },
    ]);
    expect(db.activity).toEqual([
      expect.objectContaining({
        action: 'team.scim_group_unmapped',
        details: { name: 'Sales' },
      }),
    ]);
  });

  it('finds no mapping for an unmapped or another workspace’s group', async () => {
    expect(await removeScimGroupMapping(SEO)).toMatchObject({ code: 'not_found' });
    expect(await removeScimGroupMapping(THEIRS)).toMatchObject({ code: 'not_found' });
    expect(await removeScimGroupMapping('not-a-uuid')).toMatchObject({ code: 'not_found' });
    expect(db.rpcs).toEqual([]);
  });
});

describe('getScimLog', () => {
  it('names who each line is about, newest first, from the last 30 days', async () => {
    const ev = (over: Row) => ({
      organization_id: ORG,
      outcome: 'ok',
      reason: null,
      identity_id: null,
      group_id: null,
      user_id: null,
      detail: null,
      ...over,
    });
    db.tables.scim_events = [
      ev({ id: '1', at: ago(1), event: 'user_created', identity_id: ID3 }),
      ev({
        id: '2',
        at: ago(0.5),
        event: 'access_changed',
        user_id: ANA,
        group_id: SEO,
        detail: { role: 'analyst', custom_role_id: WRITER, team_id: TEAM },
      }),
      ev({
        id: '3',
        at: ago(0.2),
        event: 'group_members_added',
        group_id: SEO,
        detail: { count: 2 },
      }),
      ev({
        id: '4',
        at: ago(0.1),
        event: 'access_changed',
        outcome: 'skipped',
        reason: 'last_admin',
        user_id: NONAME,
      }),
      ev({ id: '5', at: ago(40), event: 'user_created', identity_id: ID3 }),
      ev({ id: '6', at: ago(0.1), event: 'user_created', organization_id: OTHER_ORG }),
    ];
    const log = await getScimLog();
    expect(log?.problems).toBe(1);
    expect(log?.entries.map((e) => [e.id, e.who])).toEqual([
      ['4', '3@acme.example'],
      ['3', 'SEO'],
      ['2', 'Ana Lima'],
      ['1', 'deniz@acme.example'],
    ]);
    expect(log?.entries[1]).toMatchObject({ count: 2 });
    expect(log?.entries[2]).toMatchObject({
      role: 'analyst',
      roleName: 'Writer',
      teamName: 'Growth',
    });
    expect(log?.entries[0]).toMatchObject({ outcome: 'skipped', reason: 'last_admin' });
  });

  it('shows nothing to anyone who isn’t an Admin', async () => {
    db.role = 'analyst';
    expect(await getScimLog()).toBeNull();
  });
});
