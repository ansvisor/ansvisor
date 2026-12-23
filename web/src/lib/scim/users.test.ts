// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScimContext } from './auth';

/**
 * SCIM Users, #3483 part 6: what Okta and Microsoft Entra ID send, read the
 * way they mean it; only e-mails on the workspace's company sign-in domains;
 * a member with the same e-mail is the same person; turning someone off or
 * deleting them goes through scim_deactivate_identity (00675); turning them
 * back on needs the plan; and nothing reaches another workspace's people.
 */

const ORG = 'b0000000-0000-4000-8000-000000000001';
const OTHER_ORG = 'b0000000-0000-4000-8000-000000000002';
const MEMBER = 'a0000000-0000-4000-8000-000000000001';
const BASE = 'https://app.example.com/api/scim/v2';
const ctx: ScimContext = { organizationId: ORG, tokenId: 'tok', domains: ['acme.example'] };

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  identities: [] as Record<string, unknown>[],
  events: [] as Record<string, unknown>[],
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  memberFor: {} as Record<string, string>,
  refuse: null as string | null,
  planGives: true,
  nextId: 1,
}));

function unique(row: Row, except?: unknown): boolean {
  return db.identities.some(
    (other) =>
      other.id !== except &&
      other.organization_id === row.organization_id &&
      ((String(other.user_name).toLowerCase() === String(row.user_name).toLowerCase() &&
        row.user_name !== undefined) ||
        (row.email && other.email === row.email) ||
        (row.external_id && other.external_id === row.external_id) ||
        (row.user_id && other.user_id === row.user_id)),
  );
}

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
  let mode: 'select' | 'insert' | 'update' = 'select';
  let payload: Row = {};
  let range: [number, number] | null = null;
  const rows = () => (table === 'scim_identities' ? db.identities : db.events);
  const matching = () => rows().filter((row) => filters.every((f) => f(row)));
  const run = () => {
    if (mode === 'insert') {
      if (table === 'scim_events') {
        db.events.push(payload);
        return { data: null, error: null };
      }
      if (unique(payload)) return { data: null, error: { code: '23505', message: 'dup' } };
      const row = {
        id: `c0000000-0000-4000-8000-00000000000${db.nextId++}`,
        created_at: '2026-12-23T10:00:00Z',
        updated_at: '2026-12-23T10:00:00Z',
        ...payload,
      };
      db.identities.push(row);
      return { data: row, error: null };
    }
    if (mode === 'update') {
      for (const row of matching()) {
        if (unique({ ...row, ...payload }, row.id)) {
          return { data: null, error: { code: '23505', message: 'dup' } };
        }
        Object.assign(row, payload);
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
    insert: (value: Row) => ((mode = 'insert'), (payload = value), chain),
    update: (value: Row) => ((mode = 'update'), (payload = value), chain),
    eq: (col: string, val: unknown) => (filters.push((row) => row[col] === val), chain),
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
      if (fn === 'scim_member_for_email') {
        return { data: db.memberFor[args.p_email as string] ?? null, error: null };
      }
      if (fn === 'scim_deactivate_identity') {
        const row = db.identities.find(
          (r) => r.id === args.p_identity_id && r.organization_id === args.p_organization_id,
        );
        if (!row) return { data: { found: false }, error: null };
        if (db.refuse)
          return { data: { found: true, refused: db.refuse, removed: 0 }, error: null };
        if (args.p_delete) db.identities.splice(db.identities.indexOf(row), 1);
        else row.active = false;
        return { data: { found: true, removed: 1, signed_out: true }, error: null };
      }
      return { data: null, error: { message: `unknown ${fn}` } };
    },
  },
}));
vi.mock('@/lib/scim/auth', async () => {
  const { scimError } = await import('./http');
  return {
    scimPlanGives: async () => db.planGives,
    planRefusal: () => scimError(403, 'plan'),
  };
});

const users = await import('./users');

const identity = (over: Row = {}): Row => ({
  id: 'c0000000-0000-4000-8000-000000000101',
  organization_id: ORG,
  user_id: null,
  user_name: 'ada@acme.example',
  external_id: '00u1',
  email: 'ada@acme.example',
  given_name: 'Ada',
  family_name: 'Lovelace',
  active: true,
  created_at: '2026-12-20T10:00:00Z',
  updated_at: '2026-12-20T10:00:00Z',
  ...over,
});
const ADA = 'c0000000-0000-4000-8000-000000000101';

const OKTA_USER = {
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
  userName: 'Grace@acme.example',
  name: { givenName: 'Grace', familyName: 'Hopper' },
  emails: [{ primary: true, value: 'Grace@acme.example', type: 'work' }],
  displayName: 'Grace Hopper',
  locale: 'en-US',
  externalId: '00u2',
  groups: [],
  active: true,
};

const patch = (...Operations: unknown[]) => ({
  schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
  Operations,
});

beforeEach(() => {
  db.identities = [];
  db.events = [];
  db.rpcs = [];
  db.memberFor = {};
  db.refuse = null;
  db.planGives = true;
  db.nextId = 1;
});

const json = async (res: Response) => JSON.parse(await res.text());

describe('reading what the provider sends', () => {
  it('reads an Okta User', () => {
    expect(users.parseUserResource(OKTA_USER)).toEqual({
      userName: 'Grace@acme.example',
      externalId: '00u2',
      email: 'grace@acme.example',
      givenName: 'Grace',
      familyName: 'Hopper',
      active: true,
    });
  });

  it('refuses a User without a userName, or with active not a boolean', () => {
    expect(users.parseUserResource({ ...OKTA_USER, userName: ' ' })).toMatchObject({
      status: 400,
      scimType: 'invalidValue',
    });
    expect(users.parseUserResource({ ...OKTA_USER, active: 'maybe' })).toMatchObject({
      status: 400,
    });
  });

  const current = {
    userName: 'ada@acme.example',
    externalId: '00u1',
    email: 'ada@acme.example',
    givenName: 'Ada',
    familyName: 'Lovelace',
    active: true,
  };

  it('applies Okta’s and Entra’s PATCH shapes, leaving what it doesn’t keep', () => {
    expect(
      users.applyUserPatch(current, patch({ op: 'replace', value: { active: false } })),
    ).toMatchObject({ active: false });
    expect(
      users.applyUserPatch(
        current,
        patch(
          { op: 'Replace', path: 'active', value: 'False' },
          { op: 'Add', path: 'emails[type eq "work"].value', value: 'Ada.L@acme.example' },
          { op: 'Replace', path: 'name.familyName', value: 'King' },
          { op: 'Add', path: 'title', value: 'Countess' },
          { op: 'Remove', path: 'externalId' },
        ),
      ),
    ).toEqual({
      ...current,
      active: false,
      email: 'ada.l@acme.example',
      familyName: 'King',
      externalId: null,
    });
  });

  it('refuses a PATCH it can’t apply', () => {
    expect(users.applyUserPatch(current, { Operations: [] })).toMatchObject({ status: 400 });
    expect(users.applyUserPatch(current, patch({ op: 'move', path: 'active' }))).toMatchObject({
      scimType: 'invalidSyntax',
    });
    expect(users.applyUserPatch(current, patch({ op: 'remove', path: 'userName' }))).toMatchObject({
      scimType: 'mutability',
    });
    expect(users.applyUserPatch(current, patch({ op: 'remove' }))).toMatchObject({
      scimType: 'noTarget',
    });
  });
});

describe('createUser', () => {
  it('adds an identity, tied to the member with the e-mail, and answers 201', async () => {
    db.memberFor['grace@acme.example'] = MEMBER;
    const res = await users.createUser(ctx, BASE, OKTA_USER);
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(res.headers.get('location')).toBe(`${BASE}/Users/${body.id}`);
    expect(res.headers.get('content-type')).toBe('application/scim+json');
    expect(body).toMatchObject({
      userName: 'Grace@acme.example',
      externalId: '00u2',
      active: true,
      name: { givenName: 'Grace', familyName: 'Hopper' },
      emails: [{ value: 'grace@acme.example', primary: true }],
      meta: { resourceType: 'User' },
    });
    expect(db.identities[0]).toMatchObject({ organization_id: ORG, user_id: MEMBER });
    expect(db.rpcs[0]).toEqual({
      fn: 'scim_member_for_email',
      args: { p_organization_id: ORG, p_email: 'grace@acme.example' },
    });
    expect(db.events).toEqual([
      expect.objectContaining({ event: 'user_created', detail: { linked: true } }),
    ]);
    // The sync log never keeps an e-mail address.
    expect(JSON.stringify(db.events)).not.toContain('@');
  });

  it('refuses an e-mail off the workspace’s domains, logging it without the address', async () => {
    const res = await users.createUser(ctx, BASE, {
      ...OKTA_USER,
      userName: 'eve@evil.example',
      emails: [{ value: 'eve@evil.example', primary: true }],
    });
    expect(res.status).toBe(400);
    expect((await json(res)).detail).toContain('evil.example is not one of');
    expect(db.identities).toEqual([]);
    expect(db.events).toEqual([
      expect.objectContaining({
        event: 'user_skipped',
        outcome: 'skipped',
        reason: 'other_domain',
      }),
    ]);
    expect(JSON.stringify(db.events)).not.toContain('@');
  });

  it('answers 409 for a userName already there, in any case', async () => {
    db.identities.push(
      identity({ user_name: 'grace@acme.example', email: null, external_id: null }),
    );
    const res = await users.createUser(ctx, BASE, OKTA_USER);
    expect(res.status).toBe(409);
    expect((await json(res)).scimType).toBe('uniqueness');
  });

  it('turns off a User created inactive', async () => {
    const res = await users.createUser(ctx, BASE, { ...OKTA_USER, active: false });
    expect(res.status).toBe(201);
    expect((await json(res)).active).toBe(false);
    expect(db.rpcs.map((r) => r.fn)).toContain('scim_deactivate_identity');
  });
});

describe('reading Users', () => {
  it('finds by userName in any case, in the workspace only', async () => {
    db.identities.push(
      identity(),
      identity({ id: 'c0000000-0000-4000-8000-000000000102', organization_id: OTHER_ORG }),
    );
    const res = await users.listUsers(
      ctx,
      BASE,
      { attribute: 'userName', value: 'ADA@acme.example' },
      1,
      100,
    );
    const body = await json(res);
    expect(body).toMatchObject({ totalResults: 1, startIndex: 1, itemsPerPage: 1 });
    expect(body.Resources[0].id).toBe(ADA);
  });

  it('pages, and counts with count=0', async () => {
    for (let i = 0; i < 3; i++) {
      db.identities.push(
        identity({
          id: `c0000000-0000-4000-8000-00000000020${i}`,
          user_name: `u${i}`,
          email: null,
          external_id: null,
        }),
      );
    }
    expect(await json(await users.listUsers(ctx, BASE, null, 2, 1))).toMatchObject({
      totalResults: 3,
      startIndex: 2,
      itemsPerPage: 1,
      Resources: [{ userName: 'u1' }],
    });
    expect(await json(await users.listUsers(ctx, BASE, null, 1, 0))).toMatchObject({
      totalResults: 3,
      Resources: [],
    });
  });

  it('says not found for another workspace’s User, or an id that isn’t one', async () => {
    db.identities.push(identity({ organization_id: OTHER_ORG }));
    expect((await users.getUser(ctx, BASE, ADA)).status).toBe(404);
    expect((await users.getUser(ctx, BASE, 'nope')).status).toBe(404);
  });
});

describe('changing Users', () => {
  it('turns someone off through scim_deactivate_identity, in the workspace', async () => {
    db.identities.push(identity({ user_id: MEMBER }));
    const res = await users.patchUser(
      ctx,
      BASE,
      ADA,
      patch({ op: 'replace', path: 'active', value: false }),
    );
    expect(res.status).toBe(200);
    expect((await json(res)).active).toBe(false);
    expect(db.rpcs).toEqual([
      {
        fn: 'scim_deactivate_identity',
        args: { p_organization_id: ORG, p_identity_id: ADA, p_delete: false },
      },
    ]);
  });

  it('refuses taking out the last Admin, changing nothing', async () => {
    db.identities.push(identity({ user_id: MEMBER }));
    db.refuse = 'last_admin';
    const res = await users.patchUser(
      ctx,
      BASE,
      ADA,
      patch({ op: 'replace', value: { active: false, 'name.familyName': 'King' } }),
    );
    expect(res.status).toBe(400);
    expect((await json(res)).detail).toContain('last Admin');
    expect(db.identities[0]).toMatchObject({ active: true, family_name: 'Lovelace' });
  });

  it('turns someone back on with the plan only', async () => {
    db.identities.push(identity({ active: false }));
    db.planGives = false;
    const on = patch({ op: 'replace', path: 'active', value: true });
    expect((await users.patchUser(ctx, BASE, ADA, on)).status).toBe(403);
    expect(db.identities[0].active).toBe(false);
    db.planGives = true;
    const res = await users.patchUser(ctx, BASE, ADA, on);
    expect((await json(res)).active).toBe(true);
    expect(db.events).toEqual([expect.objectContaining({ event: 'user_reactivated' })]);
  });

  it('replaces a User, logging which fields changed, and refuses another domain', async () => {
    db.identities.push(identity());
    const res = await users.replaceUser(ctx, BASE, ADA, {
      userName: 'ada@acme.example',
      name: { givenName: 'Ada', familyName: 'King' },
      emails: [{ value: 'ada@acme.example', primary: true }],
    });
    expect(res.status).toBe(200);
    expect(db.identities[0]).toMatchObject({ family_name: 'King', external_id: null });
    expect(db.events).toEqual([
      expect.objectContaining({
        event: 'user_updated',
        detail: { fields: ['external_id', 'family_name'] },
      }),
    ]);
    const moved = await users.replaceUser(ctx, BASE, ADA, {
      userName: 'ada@other.example',
    });
    expect(moved.status).toBe(400);
    expect(db.identities[0].user_name).toBe('ada@acme.example');
  });

  it('deletes through scim_deactivate_identity, 204, and 404 for another workspace’s', async () => {
    db.identities.push(identity());
    const res = await users.deleteUser(ctx, ADA);
    expect(res.status).toBe(204);
    expect(db.rpcs[0].args).toEqual({ p_organization_id: ORG, p_identity_id: ADA, p_delete: true });
    expect(db.identities).toEqual([]);
    db.identities.push(identity({ organization_id: OTHER_ORG }));
    expect((await users.deleteUser(ctx, ADA)).status).toBe(404);
    expect(db.identities).toHaveLength(1);
  });
});
