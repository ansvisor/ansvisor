// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Teams (00670, 00672; #3649 part 4a) in Settings › Team & access: Admins
 * make, change and delete them and put people in one, on a plan with teams,
 * always within their own workspace; everyone reads them.
 */

const ME = 'a0000000-0000-4000-8000-000000000001';
const PERSON = 'a0000000-0000-4000-8000-000000000002';
const STRANGER = 'a0000000-0000-4000-8000-000000000009';
const ORG = 'b0000000-0000-4000-8000-000000000001';
const OTHER_ORG = 'b0000000-0000-4000-8000-000000000002';
const TEAM = 'c0000000-0000-4000-8000-000000000001';
const OTHER_TEAM = 'c0000000-0000-4000-8000-000000000009';
const B1 = 'd0000000-0000-4000-8000-000000000001';
const B2 = 'd0000000-0000-4000-8000-000000000002';
const DEMO = 'd0000000-0000-4000-8000-000000000003';
const ELSEWHERE = 'd0000000-0000-4000-8000-000000000009';

type Row = Record<string, unknown>;
interface Write {
  table: string;
  op: 'insert' | 'update' | 'delete' | 'upsert';
  payload: unknown;
  filters: [string, unknown][];
}

const db = vi.hoisted(() => ({
  role: 'admin',
  available: true,
  tables: {} as Record<string, Row[]>,
  writes: [] as Write[],
  insertError: null as { code?: string; message: string } | null,
  activity: [] as Record<string, unknown>[],
}));

function from(table: string) {
  const filters: [string, (row: Row) => boolean, unknown][] = [];
  let op: Write['op'] | 'select' = 'select';
  let payload: unknown = null;
  const rows = () =>
    (db.tables[table] ?? []).filter((row) => filters.every(([, keep]) => keep(row)));
  const answer = () => {
    if (op === 'select') return { data: rows(), error: null };
    db.writes.push({ table, op, payload, filters: filters.map(([c, , v]) => [c, v]) });
    if (op === 'insert') {
      if (db.insertError) return { data: null, error: db.insertError };
      const row = { id: TEAM, ...(payload as Row) };
      (db.tables[table] ??= []).push(row);
      return { data: [row], error: null };
    }
    if (op === 'delete') {
      const gone = rows();
      db.tables[table] = (db.tables[table] ?? []).filter((row) => !gone.includes(row));
      return { data: gone, error: null };
    }
    if (op === 'update') {
      const changed = rows();
      for (const row of changed) Object.assign(row, payload);
      return { data: changed, error: null };
    }
    // upsert
    const list = Array.isArray(payload) ? payload : [payload];
    for (const row of list as Row[]) {
      if (table === 'team_members') {
        db.tables[table] = (db.tables[table] ?? []).filter((r) => r.user_id !== row.user_id);
      }
      (db.tables[table] ??= []).push(row);
    }
    return { data: list, error: null };
  };
  const chain: Record<string, unknown> = {
    select: () => chain,
    insert: (p: unknown) => ((op = 'insert'), (payload = p), chain),
    update: (p: unknown) => ((op = 'update'), (payload = p), chain),
    upsert: (p: unknown) => ((op = 'upsert'), (payload = p), chain),
    delete: () => ((op = 'delete'), chain),
    eq: (column: string, value: unknown) => (
      filters.push([column, (row) => row[column] === value, value]),
      chain
    ),
    in: (column: string, values: unknown[]) => (
      filters.push([column, (row) => values.includes(row[column]), values]),
      chain
    ),
    not: (column: string, _op: string, list: string) => {
      const values = list.slice(1, -1).split(',');
      filters.push([`not.${column}`, (row) => !values.includes(row[column] as string), values]);
      return chain;
    },
    order: () => chain,
    single: async () => {
      const a = answer();
      return { ...a, data: a.data?.[0] ?? null };
    },
    maybeSingle: async () => {
      const a = answer();
      return { ...a, data: a.data?.[0] ?? null };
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

const { createTeam, deleteTeam, listTeams, setMemberTeam, updateTeam } = await import('./teams');
const { assertWritable } = await import('@/lib/subscription-guard');

beforeEach(() => {
  db.role = 'admin';
  db.available = true;
  db.writes = [];
  db.insertError = null;
  db.activity = [];
  vi.mocked(assertWritable).mockClear();
  db.tables = {
    brands: [
      { id: B1, organization_id: ORG, is_demo: false },
      { id: B2, organization_id: ORG, is_demo: false },
      { id: DEMO, organization_id: ORG, is_demo: true },
      { id: ELSEWHERE, organization_id: OTHER_ORG, is_demo: false },
    ],
    profiles: [
      { id: ME, organization_id: ORG },
      { id: PERSON, organization_id: ORG },
      { id: STRANGER, organization_id: OTHER_ORG },
    ],
    teams: [],
    team_brands: [],
    team_members: [],
  };
});

const existingTeam = (brand_scope = 'selected', brands: string[] = [B1]) => {
  db.tables.teams.push({ id: TEAM, organization_id: ORG, name: 'EMEA', brand_scope });
  db.tables.team_brands.push(
    ...brands.map((brand_id) => ({ team_id: TEAM, organization_id: ORG, brand_id })),
  );
};

const teamBrands = () => db.tables.team_brands.map((row) => row.brand_id).sort();

describe('createTeam', () => {
  it('makes a team in the Admin’s workspace with the workspace’s own brands, and logs it', async () => {
    const result = await createTeam({
      name: '  EMEA ',
      brands: { scope: 'selected', brandIds: [B1, ELSEWHERE, DEMO, B1] },
    });
    expect(result).toEqual({
      team: {
        id: TEAM,
        name: 'EMEA',
        brands: { scope: 'selected', brandIds: [B1] },
        memberIds: [],
      },
    });
    expect(db.writes.find((w) => w.table === 'teams')?.payload).toEqual({
      organization_id: ORG,
      name: 'EMEA',
      brand_scope: 'selected',
      created_by: ME,
    });
    // Another workspace's brand, and the demo brand, are left out.
    expect(db.tables.team_brands).toEqual([
      { team_id: TEAM, organization_id: ORG, brand_id: B1, added_by: ME },
    ]);
    expect(db.activity).toMatchObject([
      { action: 'team.team_created', target: { type: 'team', id: TEAM }, details: { brands: 1 } },
    ]);
    expect(assertWritable).toHaveBeenCalled();
  });

  it('keeps All brands without a brand list', async () => {
    const result = await createTeam({ name: 'All', brands: { scope: 'all', brandIds: [B1] } });
    expect(result).toMatchObject({ team: { brands: { scope: 'all', brandIds: [] } } });
    expect(db.tables.team_brands).toEqual([]);
  });

  it('refuses no brand of the workspace, a name in use, the limit, and a bad name', async () => {
    expect(
      await createTeam({ name: 'X', brands: { scope: 'selected', brandIds: [ELSEWHERE] } }),
    ).toMatchObject({ code: 'no_brands' });
    existingTeam();
    expect(
      await createTeam({ name: 'emea', brands: { scope: 'all', brandIds: [] } }),
    ).toMatchObject({ code: 'name_taken' });
    db.insertError = { code: '23514', message: 'teams: a workspace has at most 50 teams' };
    expect(await createTeam({ name: 'Y', brands: { scope: 'all', brandIds: [] } })).toMatchObject({
      code: 'limit',
    });
    expect(await createTeam({ name: '   ', brands: { scope: 'all', brandIds: [] } })).toMatchObject(
      { code: 'invalid' },
    );
  });

  it('is for Admins on a plan with teams', async () => {
    db.available = false;
    expect(await createTeam({ name: 'X', brands: { scope: 'all', brandIds: [] } })).toMatchObject({
      code: 'plan',
    });
    db.role = 'manager';
    await expect(
      createTeam({ name: 'X', brands: { scope: 'all', brandIds: [] } }),
    ).rejects.toMatchObject({ digest: 'admin_required' });
    expect(db.writes).toEqual([]);
  });
});

describe('updateTeam', () => {
  it('sets the name and exactly the brands chosen, adding before taking away', async () => {
    existingTeam('selected', [B1]);
    const result = await updateTeam(TEAM, {
      name: 'Europe',
      brands: { scope: 'selected', brandIds: [B2] },
    });
    expect(result).toMatchObject({ team: { name: 'Europe', brands: { brandIds: [B2] } } });
    expect(teamBrands()).toEqual([B2]);
    const order = db.writes.map((w) => `${w.table}.${w.op}`);
    expect(order).toEqual(['team_brands.upsert', 'teams.update', 'team_brands.delete']);
    // Every write is kept to the Admin's workspace.
    for (const write of db.writes) {
      if (write.op === 'upsert') {
        for (const row of write.payload as Row[]) expect(row.organization_id).toBe(ORG);
      } else {
        expect(write.filters).toContainEqual(['organization_id', ORG]);
      }
    }
  });

  it('gives All brands and drops the list', async () => {
    existingTeam('selected', [B1, B2]);
    await updateTeam(TEAM, { name: 'EMEA', brands: { scope: 'all', brandIds: [] } });
    expect(db.tables.teams[0].brand_scope).toBe('all');
    expect(teamBrands()).toEqual([]);
  });

  it('says not found for another workspace’s team, or an id that isn’t one, writing nothing', async () => {
    db.tables.teams.push({ id: OTHER_TEAM, organization_id: OTHER_ORG, name: 'Theirs' });
    for (const id of [OTHER_TEAM, 'not-an-id']) {
      expect(
        await updateTeam(id, { name: 'Mine', brands: { scope: 'all', brandIds: [] } }),
      ).toMatchObject({ code: 'not_found' });
    }
    expect(db.writes).toEqual([]);
  });

  it('lets a team keep its own name, refusing another team’s', async () => {
    existingTeam();
    db.tables.teams.push({ id: OTHER_TEAM, organization_id: ORG, name: 'SEO' });
    expect(
      await updateTeam(TEAM, { name: 'EMEA', brands: { scope: 'all', brandIds: [] } }),
    ).toHaveProperty('team');
    expect(
      await updateTeam(TEAM, { name: 'seo', brands: { scope: 'all', brandIds: [] } }),
    ).toMatchObject({ code: 'name_taken' });
  });
});

describe('deleteTeam', () => {
  it('deletes the workspace’s team and logs it, open while read-only', async () => {
    existingTeam();
    expect(await deleteTeam(TEAM)).toEqual({ ok: true });
    expect(db.tables.teams).toEqual([]);
    expect(db.activity).toMatchObject([{ action: 'team.team_deleted', details: { name: 'EMEA' } }]);
    expect(assertWritable).not.toHaveBeenCalled();
  });

  it('says not found for another workspace’s team', async () => {
    db.tables.teams.push({ id: OTHER_TEAM, organization_id: OTHER_ORG, name: 'Theirs' });
    expect(await deleteTeam(OTHER_TEAM)).toMatchObject({ code: 'not_found' });
    expect(db.tables.teams).toHaveLength(1);
  });
});

describe('setMemberTeam', () => {
  it('puts a person of the workspace in a team, moving them from the one they were in', async () => {
    existingTeam();
    db.tables.teams.push({ id: OTHER_TEAM, organization_id: ORG, name: 'SEO' });
    db.tables.team_members.push({ user_id: PERSON, organization_id: ORG, team_id: OTHER_TEAM });
    expect(await setMemberTeam(PERSON, TEAM)).toEqual({ ok: true });
    expect(db.tables.team_members).toMatchObject([
      { user_id: PERSON, organization_id: ORG, team_id: TEAM, added_by: ME },
    ]);
    expect(db.activity).toMatchObject([
      { action: 'team.member_team_changed', target: { id: PERSON }, details: { team: 'EMEA' } },
    ]);
  });

  it('takes someone out of their team', async () => {
    existingTeam();
    db.tables.team_members.push({ user_id: PERSON, organization_id: ORG, team_id: TEAM });
    expect(await setMemberTeam(PERSON, null)).toEqual({ ok: true });
    expect(db.tables.team_members).toEqual([]);
    expect(db.activity).toMatchObject([{ details: { team: null } }]);
  });

  it('refuses another workspace’s person or team, writing nothing', async () => {
    existingTeam();
    db.tables.teams.push({ id: OTHER_TEAM, organization_id: OTHER_ORG, name: 'Theirs' });
    expect(await setMemberTeam(STRANGER, TEAM)).toMatchObject({ code: 'member_not_found' });
    expect(await setMemberTeam(PERSON, OTHER_TEAM)).toMatchObject({ code: 'not_found' });
    expect(db.writes).toEqual([]);
  });

  it('is for Admins', async () => {
    db.role = 'manager';
    await expect(setMemberTeam(PERSON, TEAM)).rejects.toMatchObject({ digest: 'admin_required' });
  });
});

describe('listTeams', () => {
  it('lists the workspace’s teams with their brands and people, for anyone', async () => {
    db.role = 'analyst';
    existingTeam('selected', [B1, B2]);
    db.tables.teams.push({ id: OTHER_TEAM, organization_id: OTHER_ORG, name: 'Theirs' });
    db.tables.team_members.push({ user_id: PERSON, organization_id: ORG, team_id: TEAM });
    expect(await listTeams()).toEqual({
      teams: [
        {
          id: TEAM,
          name: 'EMEA',
          brands: { scope: 'selected', brandIds: [B1, B2] },
          memberIds: [PERSON],
        },
      ],
      available: true,
      canManage: false,
    });
  });
});
