// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScimContext } from './auth';

/**
 * SCIM Groups, #3483 part 7: the PATCH shapes Okta and Microsoft Entra ID
 * send; members only of the workspace's SCIM Users; and after every change to
 * members, scim_apply_access (00676) for the people it touched, in the
 * token's workspace only.
 */

const ORG = 'b0000000-0000-4000-8000-000000000001';
const OTHER_ORG = 'b0000000-0000-4000-8000-000000000002';
const BASE = 'https://app.example.com/api/scim/v2';
const ctx: ScimContext = { organizationId: ORG, tokenId: 'tok', domains: ['acme.example'] };
const ADA = 'c0000000-0000-4000-8000-000000000001';
const BOB = 'c0000000-0000-4000-8000-000000000002';
const EVE = 'c0000000-0000-4000-8000-000000000009';
const GROUP = 'd0000000-0000-4000-8000-000000000001';

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  nextId: 1,
}));

function likeToRegExp(pattern: string) {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') out += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (c === '%') out += '.*';
    else if (c === '_') out += '.';
    else out += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, 'i');
}

function from(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  let payload: Row | Row[] = {};
  let range: [number, number] | null = null;
  const rows = () => (db.tables[table] ??= []);
  const matching = () => rows().filter((row) => filters.every((f) => f(row)));
  const run = () => {
    if (mode === 'insert') {
      const row: Row = {
        id: `d0000000-0000-4000-8000-00000000010${db.nextId++}`,
        created_at: '2026-12-23T10:00:00Z',
        updated_at: '2026-12-23T10:00:00Z',
        ...(payload as Row),
      };
      if (
        table === 'scim_groups' &&
        rows().some(
          (g) =>
            g.organization_id === row.organization_id &&
            String(g.display_name).toLowerCase() === String(row.display_name).toLowerCase(),
        )
      ) {
        return { data: null, error: { code: '23505', message: 'dup' } };
      }
      rows().push(row);
      return { data: row, error: null };
    }
    if (mode === 'upsert') {
      for (const row of payload as Row[]) {
        if (!rows().some((r) => r.group_id === row.group_id && r.identity_id === row.identity_id)) {
          rows().push(row);
        }
      }
      return { data: null, error: null };
    }
    if (mode === 'update') {
      for (const row of matching()) Object.assign(row, payload);
      return { data: null, error: null };
    }
    if (mode === 'delete') {
      const gone = matching();
      db.tables[table] = rows().filter((r) => !gone.includes(r));
      if (table === 'scim_groups') {
        db.tables.scim_group_members = (db.tables.scim_group_members ?? []).filter(
          (m) => !gone.some((g) => g.id === m.group_id),
        );
      }
      return { data: null, error: null };
    }
    const all = matching();
    return {
      data: range ? all.slice(range[0], range[1] + 1) : all,
      error: null,
      count: all.length,
    };
  };
  const chain: Record<string, unknown> = {
    select: () => chain,
    insert: (v: Row) => ((mode = 'insert'), (payload = v), chain),
    upsert: (v: Row[]) => ((mode = 'upsert'), (payload = v), chain),
    update: (v: Row) => ((mode = 'update'), (payload = v), chain),
    delete: () => ((mode = 'delete'), chain),
    eq: (col: string, val: unknown) => (filters.push((row) => row[col] === val), chain),
    in: (col: string, vals: unknown[]) => (filters.push((row) => vals.includes(row[col])), chain),
    ilike: (col: string, val: string) => (
      filters.push((row) => likeToRegExp(val).test(String(row[col]))),
      chain
    ),
    order: () => chain,
    range: (a: number, b: number) => ((range = [a, b]), chain),
    maybeSingle: async () => {
      const { data, error } = run();
      return { data: Array.isArray(data) ? (data[0] ?? null) : data, error };
    },
    single: async () => {
      const { data, error } = run();
      return { data: Array.isArray(data) ? data[0] : data, error };
    },
    then: (resolve: (v: unknown) => void) => resolve(run()),
  };
  return chain;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (t: string) => from(t),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.rpcs.push({ fn, args });
      return { data: 0, error: null };
    },
  },
}));

const groups = await import('./groups');

const patch = (...Operations: unknown[]) => ({
  schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
  Operations,
});
const json = async (res: Response) => JSON.parse(await res.text());
const members = () =>
  (db.tables.scim_group_members ?? []).map((m) => m.identity_id as string).sort();
const applied = () =>
  db.rpcs
    .filter((r) => r.fn === 'scim_apply_access')
    .map((r) => ({
      org: r.args.p_organization_id,
      ids: [...(r.args.p_identity_ids as string[])].sort(),
    }));
const events = () => (db.tables.scim_events ?? []).map((e) => e.event);

beforeEach(() => {
  db.rpcs = [];
  db.nextId = 1;
  db.tables = {
    scim_identities: [
      { id: ADA, organization_id: ORG, user_name: 'ada@acme.example' },
      { id: BOB, organization_id: ORG, user_name: 'bob@acme.example' },
      { id: EVE, organization_id: OTHER_ORG, user_name: 'eve@other.example' },
    ],
    scim_groups: [],
    scim_group_members: [],
    scim_events: [],
  };
});

const seedGroup = (org = ORG, ids: string[] = [ADA]) => {
  db.tables.scim_groups.push({
    id: GROUP,
    organization_id: org,
    display_name: 'SEO',
    external_id: null,
    created_at: '2026-12-20T10:00:00Z',
    updated_at: '2026-12-20T10:00:00Z',
  });
  for (const id of ids) {
    db.tables.scim_group_members.push({ group_id: GROUP, identity_id: id, organization_id: org });
  }
};

describe('parseGroupPatch', () => {
  it('reads Okta’s and Entra’s member operations', () => {
    expect(
      groups.parseGroupPatch(
        patch(
          { op: 'add', path: 'members', value: [{ value: ADA }, { value: BOB }] },
          { op: 'Remove', path: `members[value eq "${BOB}"]` },
          { op: 'remove', path: 'members', value: [{ value: ADA }] },
          { op: 'Replace', path: 'displayName', value: 'SEO team' },
          { op: 'replace', value: { id: GROUP, displayName: 'SEO team' } },
        ),
      ),
    ).toMatchObject({ add: [ADA, BOB], remove: [BOB, ADA], displayName: 'SEO team' });
    expect(
      groups.parseGroupPatch(patch({ op: 'replace', path: 'members', value: [{ value: ADA }] })),
    ).toMatchObject({ replace: [ADA] });
    expect(groups.parseGroupPatch(patch({ op: 'remove', path: 'members' }))).toMatchObject({
      removeAll: true,
    });
  });

  it('refuses what it can’t apply', () => {
    expect(groups.parseGroupPatch({ Operations: [] })).toMatchObject({ status: 400 });
    expect(
      groups.parseGroupPatch(patch({ op: 'add', path: 'members', value: [{ value: 'x' }] })),
    ).toMatchObject({ scimType: 'invalidValue' });
    expect(groups.parseGroupPatch(patch({ op: 'remove', path: 'displayName' }))).toMatchObject({
      scimType: 'mutability',
    });
  });
});

describe('createGroup', () => {
  it('pushes a group with its members, gives them its access, and answers 201', async () => {
    const res = await groups.createGroup(ctx, BASE, {
      displayName: 'SEO',
      externalId: '00g1',
      members: [{ value: ADA }, { value: BOB }],
    });
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(res.headers.get('location')).toBe(`${BASE}/Groups/${body.id}`);
    expect(body).toMatchObject({ displayName: 'SEO', externalId: '00g1' });
    expect(body.members).toEqual(
      expect.arrayContaining([
        { value: ADA, display: 'ada@acme.example', $ref: `${BASE}/Users/${ADA}` },
      ]),
    );
    expect(members()).toEqual([ADA, BOB]);
    expect(applied()).toEqual([{ org: ORG, ids: [ADA, BOB] }]);
    expect(events()).toEqual(['group_created', 'group_members_added']);
  });

  it('refuses a member who isn’t one of the workspace’s Users, creating nothing', async () => {
    const res = await groups.createGroup(ctx, BASE, {
      displayName: 'SEO',
      members: [{ value: ADA }, { value: EVE }],
    });
    expect(res.status).toBe(400);
    expect(db.tables.scim_groups).toEqual([]);
    expect(db.rpcs).toEqual([]);
  });

  it('answers 409 for a name already there, in any case', async () => {
    seedGroup();
    expect((await groups.createGroup(ctx, BASE, { displayName: 'seo' })).status).toBe(409);
  });
});

describe('reading Groups', () => {
  it('finds by displayName in any case, in the workspace only, members left out on ask', async () => {
    seedGroup();
    const body = await json(
      await groups.listGroups(ctx, BASE, { attribute: 'displayName', value: 'seo' }, 1, 100, false),
    );
    expect(body).toMatchObject({ totalResults: 1, Resources: [{ id: GROUP }] });
    expect(body.Resources[0]).not.toHaveProperty('members');
    db.tables.scim_groups[0].organization_id = OTHER_ORG;
    expect((await json(await groups.listGroups(ctx, BASE, null, 1, 100, true))).totalResults).toBe(
      0,
    );
    expect((await groups.getGroup(ctx, BASE, GROUP, true)).status).toBe(404);
  });
});

describe('changing Groups', () => {
  it('adds and removes members, applying access to those touched', async () => {
    seedGroup();
    await groups.patchGroup(
      ctx,
      BASE,
      GROUP,
      patch(
        { op: 'add', path: 'members', value: [{ value: BOB }] },
        { op: 'remove', path: `members[value eq "${ADA}"]` },
      ),
    );
    expect(members()).toEqual([BOB]);
    expect(applied()).toEqual([{ org: ORG, ids: [ADA, BOB] }]);
    expect(events()).toEqual(['group_members_added', 'group_members_removed']);
  });

  it('replaces the member list and the name', async () => {
    seedGroup(ORG, [ADA]);
    const res = await groups.replaceGroup(ctx, BASE, GROUP, {
      displayName: 'SEO team',
      members: [{ value: BOB }],
    });
    expect((await json(res)).displayName).toBe('SEO team');
    expect(members()).toEqual([BOB]);
    expect(events()).toEqual(['group_updated', 'group_members_added', 'group_members_removed']);
  });

  it('changes nothing of another workspace’s group, or with a stranger as member', async () => {
    seedGroup(OTHER_ORG, []);
    const add = patch({ op: 'add', path: 'members', value: [{ value: ADA }] });
    expect((await groups.patchGroup(ctx, BASE, GROUP, add)).status).toBe(404);
    db.tables.scim_groups[0].organization_id = ORG;
    const stranger = patch({ op: 'add', path: 'members', value: [{ value: EVE }] });
    expect((await groups.patchGroup(ctx, BASE, GROUP, stranger)).status).toBe(400);
    expect(members()).toEqual([]);
    expect(db.rpcs).toEqual([]);
  });

  it('deletes a group, then applies its members’ other groups', async () => {
    seedGroup(ORG, [ADA, BOB]);
    const res = await groups.deleteGroup(ctx, GROUP);
    expect(res.status).toBe(204);
    expect(db.tables.scim_groups).toEqual([]);
    expect(applied()).toEqual([{ org: ORG, ids: [ADA, BOB] }]);
    expect(events()).toEqual(['group_deleted']);
    expect((await groups.deleteGroup(ctx, GROUP)).status).toBe(404);
  });
});
