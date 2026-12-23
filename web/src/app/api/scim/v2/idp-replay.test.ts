// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The requests Okta's SCIM 2.0 spec test and Microsoft Entra ID's provisioning
 * (and its SCIM Validator) send, in their order, through the real route
 * handlers and lib/scim: only the database and the token check are faked.
 * Bodies follow Okta's and Microsoft's published examples, quirks included:
 * Entra's "Replace" and "False", dotted keys in a no-path value, `$ref: null`
 * members and the enterprise extension; Okta's `members[value eq "…"]` and a
 * rename that carries the group's id. A real run with each provider's tool
 * still needs a workspace with company sign-in connected (#3483).
 */

const ORG = 'b0000000-0000-4000-8000-000000000001';
const DOMAIN = 'acme.example';
const HOST = 'https://app.example.com/api/scim/v2';

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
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

const lower = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : v);

/** 00674's unique keys, per workspace. */
function clashes(table: string, row: Row, except?: unknown): boolean {
  const same = (db.tables[table] ?? []).filter(
    (o) => o.id !== except && o.organization_id === row.organization_id,
  );
  if (table === 'scim_identities') {
    return same.some(
      (o) =>
        lower(o.user_name) === lower(row.user_name) ||
        (row.email != null && o.email === row.email) ||
        (row.external_id != null && o.external_id === row.external_id),
    );
  }
  if (table === 'scim_groups') {
    return same.some(
      (o) =>
        lower(o.display_name) === lower(row.display_name) ||
        (row.external_id != null && o.external_id === row.external_id),
    );
  }
  return false;
}

function from(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  let payload: Row | Row[] = {};
  let range: [number, number] | null = null;
  const rows = () => (db.tables[table] ??= []);
  const matching = () => rows().filter((row) => filters.every((f) => f(row)));
  const dup = { data: null, error: { code: '23505', message: 'duplicate key' } };
  const run = () => {
    if (mode === 'insert') {
      const row: Row = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...(payload as Row),
      };
      if (clashes(table, row)) return dup;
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
      for (const row of matching()) {
        if (clashes(table, { ...row, ...(payload as Row) }, row.id)) return dup;
      }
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
      if (fn === 'scim_member_for_email') return { data: null, error: null };
      if (fn === 'scim_apply_access') return { data: 0, error: null };
      if (fn === 'scim_deactivate_identity') {
        const identities = (db.tables.scim_identities ??= []);
        const row = identities.find(
          (r) => r.id === args.p_identity_id && r.organization_id === args.p_organization_id,
        );
        if (!row) return { data: { found: false }, error: null };
        if (args.p_delete) {
          identities.splice(identities.indexOf(row), 1);
          db.tables.scim_group_members = (db.tables.scim_group_members ?? []).filter(
            (m) => m.identity_id !== row.id,
          );
        } else row.active = false;
        return { data: { found: true, removed: 0, signed_out: true }, error: null };
      }
      return { data: null, error: { message: `unknown ${fn}` } };
    },
  },
}));

vi.mock('@/lib/scim/auth', async () => {
  const { scimError } = await import('@/lib/scim/http');
  return {
    authenticateScim: async (req: Request) =>
      /^bearer scim_/i.test(req.headers.get('authorization') ?? '')
        ? { organizationId: ORG, tokenId: 'tok', domains: [DOMAIN] }
        : scimError(401, 'Send the workspace’s SCIM token as a Bearer token.'),
    scimPlanGives: async () => true,
    planRefusal: () => scimError(403, 'plan'),
  };
});

vi.stubEnv('NEXT_PUBLIC_APP_URL', '');

const users = await import('./Users/route');
const user = await import('./Users/[id]/route');
const groups = await import('./Groups/route');
const group = await import('./Groups/[id]/route');

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A SCIM answer, as loosely as the providers read it. */
interface ScimAnswer {
  id: string;
  schemas: string[];
  status: string;
  detail: string;
  scimType: string;
  totalResults: number;
  itemsPerPage: number;
  startIndex: number;
  Resources: ScimAnswer[];
  members: { value: string; display?: string; $ref?: string }[];
  [key: string]: unknown;
}

/** One request as the provider sends it; the answer's status, headers and JSON. */
async function send(method: Method, path: string, body?: unknown, auth = 'Bearer scim_test') {
  const req = new Request(`${HOST}${path}`, {
    method,
    headers: {
      ...(auth && { Authorization: auth }),
      Accept: 'application/scim+json',
      ...(body !== undefined && { 'Content-Type': 'application/scim+json; charset=utf-8' }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const [, resource, id] = /^\/(Users|Groups)(?:\/([^?]+))?/.exec(path) ?? [];
  const mod = (resource === 'Users'
    ? id
      ? user
      : users
    : id
      ? group
      : groups) as unknown as Record<Method, (r: Request, c?: unknown) => Promise<Response>>;
  const handler = mod[method];
  if (!handler) throw new Error(`no ${method} ${path}`);
  const res = id
    ? await handler(req, { params: Promise.resolve({ id: decodeURIComponent(id) }) })
    : await handler(req);
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    json: (text ? JSON.parse(text) : null) as ScimAnswer,
  };
}

const q = (filter: string) => `filter=${encodeURIComponent(filter)}`;

const SCHEMAS = {
  user: 'urn:ietf:params:scim:schemas:core:2.0:User',
  enterprise: 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User',
  group: 'urn:ietf:params:scim:schemas:core:2.0:Group',
  list: 'urn:ietf:params:scim:api:messages:2.0:ListResponse',
  patch: 'urn:ietf:params:scim:api:messages:2.0:PatchOp',
  error: 'urn:ietf:params:scim:api:messages:2.0:Error',
};

const patch = (...Operations: unknown[]) => ({ schemas: [SCHEMAS.patch], Operations });

/** What both providers check on every list answer. */
function expectList(json: ScimAnswer, total: number) {
  expect(json.schemas).toEqual([SCHEMAS.list]);
  expect(json.totalResults).toBe(total);
  expect(Array.isArray(json.Resources)).toBe(true);
  expect(json.itemsPerPage).toBe(json.Resources.length);
  expect(typeof json.startIndex).toBe('number');
}

/** What both providers check on an error answer. */
function expectError(res: { status: number; json: ScimAnswer }, status: number) {
  expect(res.status).toBe(status);
  expect(res.json.schemas).toEqual([SCHEMAS.error]);
  expect(res.json.status).toBe(String(status));
  expect(typeof res.json.detail).toBe('string');
}

beforeEach(() => {
  db.tables = {};
});

describe('Okta: the SCIM 2.0 spec test, then provisioning and Group Push', () => {
  const oktaUser = (n: string) => ({
    schemas: [SCHEMAS.user],
    userName: `${n}@${DOMAIN}`,
    name: { givenName: 'Grace', familyName: 'Hopper' },
    emails: [{ primary: true, value: `${n}@${DOMAIN}`, type: 'work' }],
    displayName: 'Grace Hopper',
    locale: 'en-US',
    externalId: `00u${n}`,
    groups: [],
    password: 'never-kept',
    active: true,
  });

  it('passes the spec test’s required checks, in its order', async () => {
    // A user already there, as in any workspace the test runs against.
    expect((await send('POST', '/Users', oktaUser('existing'))).status).toBe(201);

    // 1. The first page.
    const first = await send('GET', '/Users?count=1&startIndex=1');
    expect(first.status).toBe(200);
    expectList(first.json, 1);
    expect(first.json.Resources[0]).toMatchObject({ userName: `existing@${DOMAIN}` });

    // 2. A random user isn't there.
    const random = await send('GET', `/Users?${q(`userName eq "random9271@${DOMAIN}"`)}`);
    expect(random.status).toBe(200);
    expectList(random.json, 0);

    // 3. Create with realistic values.
    const created = await send('POST', '/Users', oktaUser('grace'));
    expect(created.status).toBe(201);
    expect(created.headers.get('content-type')).toBe('application/scim+json');
    const id = created.json.id as string;
    expect(created.headers.get('location')).toBe(`${HOST}/Users/${id}`);
    expect(created.json).toMatchObject({
      schemas: [SCHEMAS.user],
      userName: `grace@${DOMAIN}`,
      active: true,
      name: { givenName: 'Grace', familyName: 'Hopper' },
      emails: [{ value: `grace@${DOMAIN}`, primary: true, type: 'work' }],
      externalId: '00ugrace',
      meta: { resourceType: 'User', location: `${HOST}/Users/${id}` },
    });
    expect(JSON.stringify(created.json)).not.toContain('never-kept');

    // 4. It reads back by id, and by filter.
    expect((await send('GET', `/Users/${id}`)).json).toMatchObject({ id, active: true });
    const found = await send('GET', `/Users?${q(`userName eq "grace@${DOMAIN}"`)}&startIndex=1`);
    expectList(found.json, 1);
    expect(found.json.Resources[0].id).toBe(id);

    // 5. The same user again is a conflict.
    expectError(await send('POST', '/Users', oktaUser('grace')), 409);
    expect((await send('POST', '/Users', oktaUser('grace'))).json.scimType).toBe('uniqueness');

    // 6. userName isn't case-sensitive.
    const upper = await send('GET', `/Users?${q(`userName eq "GRACE@${DOMAIN.toUpperCase()}"`)}`);
    expectList(upper.json, 1);

    // 7. The Groups endpoint answers.
    const groupList = await send('GET', '/Groups?count=1&startIndex=1');
    expect(groupList.status).toBe(200);
    expectList(groupList.json, 0);

    // 8. A random id is a SCIM 404.
    expectError(await send('GET', '/Users/010101001010101'), 404);
    expectError(await send('GET', `/Users/${crypto.randomUUID()}`), 404);
  });

  it('updates a profile by PUT, turns the person off and on by PATCH', async () => {
    const id = (await send('POST', '/Users', oktaUser('grace'))).json.id as string;

    const put = await send('PUT', `/Users/${id}`, {
      ...oktaUser('grace'),
      id,
      name: { givenName: 'Grace B.', familyName: 'Hopper' },
    });
    expect(put.status).toBe(200);
    expect(put.json.name).toMatchObject({ givenName: 'Grace B.', familyName: 'Hopper' });

    const off = await send(
      'PATCH',
      `/Users/${id}`,
      patch({ op: 'replace', value: { active: false } }),
    );
    expect(off.status).toBe(200);
    expect(off.json.active).toBe(false);
    expect((await send('GET', `/Users/${id}`)).json.active).toBe(false);

    const on = await send(
      'PATCH',
      `/Users/${id}`,
      patch({ op: 'replace', value: { active: true } }),
    );
    expect(on.status).toBe(200);
    expect(on.json.active).toBe(true);
  });

  it('pushes a group: finds, creates, renames, adds and removes members, deletes', async () => {
    const ada = (await send('POST', '/Users', oktaUser('ada'))).json.id as string;
    const bob = (await send('POST', '/Users', oktaUser('bob'))).json.id as string;

    const none = await send(
      'GET',
      `/Groups?${q('displayName eq "Engineering"')}&startIndex=1&count=100`,
    );
    expectList(none.json, 0);

    const created = await send('POST', '/Groups', {
      schemas: [SCHEMAS.group],
      displayName: 'Engineering',
      members: [{ value: ada, display: `ada@${DOMAIN}` }],
    });
    expect(created.status).toBe(201);
    const gid = created.json.id as string;
    expect(created.headers.get('location')).toBe(`${HOST}/Groups/${gid}`);
    expect(created.json).toMatchObject({
      schemas: [SCHEMAS.group],
      displayName: 'Engineering',
      members: [{ value: ada, display: `ada@${DOMAIN}` }],
      meta: { resourceType: 'Group' },
    });

    // Okta renames with the whole group in a no-path replace, its id included.
    const renamed = await send(
      'PATCH',
      `/Groups/${gid}`,
      patch({ op: 'replace', value: { id: gid, displayName: 'Engineering EU' } }),
    );
    expect(renamed.status).toBe(200);
    expect(renamed.json.displayName).toBe('Engineering EU');

    const added = await send(
      'PATCH',
      `/Groups/${gid}`,
      patch({ op: 'add', path: 'members', value: [{ value: bob, display: `bob@${DOMAIN}` }] }),
    );
    expect(added.json.members.map((m: { value: string }) => m.value).sort()).toEqual(
      [ada, bob].sort(),
    );

    const removed = await send(
      'PATCH',
      `/Groups/${gid}`,
      patch({ op: 'remove', path: `members[value eq "${ada}"]` }),
    );
    expect(removed.json.members).toEqual([
      { value: bob, display: `bob@${DOMAIN}`, $ref: `${HOST}/Users/${bob}` },
    ]);

    const found = await send('GET', `/Groups?${q('displayName eq "engineering eu"')}`);
    expectList(found.json, 1);

    expect((await send('DELETE', `/Groups/${gid}`)).status).toBe(204);
    expectError(await send('GET', `/Groups/${gid}`), 404);
  });

  it('refuses a request without the token', async () => {
    expectError(await send('GET', '/Users?count=1&startIndex=1', undefined, ''), 401);
  });
});

describe('Microsoft Entra ID: provisioning and the SCIM Validator', () => {
  const guid = '0a21f0f2-8d2a-4f8e-bf98-7363c4aed4ef';
  const entraUser = (n: string, over: Record<string, unknown> = {}) => ({
    schemas: [SCHEMAS.user, SCHEMAS.enterprise],
    externalId: `${n}-${guid}`,
    userName: `Test_User_${n}@${DOMAIN}`,
    active: true,
    emails: [{ primary: true, type: 'work', value: `Test_User_${n}@${DOMAIN}` }],
    meta: { resourceType: 'User' },
    name: { formatted: 'givenName familyName', familyName: 'familyName', givenName: 'givenName' },
    roles: [],
    [SCHEMAS.enterprise]: { department: 'Sales', employeeNumber: '42' },
    ...over,
  });

  it('matches, creates, reads and updates a user the way Entra does', async () => {
    // Entra asks before it creates, by userName and by externalId.
    const ask = await send('GET', `/Users?${q(`userName eq "Test_User_ab@${DOMAIN}"`)}`);
    expectList(ask.json, 0);
    // Some Entra versions send spaces as "+".
    const plus = await send('GET', `/Users?filter=userName+eq+%22Test_User_ab%40${DOMAIN}%22`);
    expectList(plus.json, 0);

    const created = await send('POST', '/Users', entraUser('ab'));
    expect(created.status).toBe(201);
    const id = created.json.id as string;
    expect(created.json).toMatchObject({
      userName: `Test_User_ab@${DOMAIN}`,
      externalId: `ab-${guid}`,
      active: true,
    });

    const byExternal = await send('GET', `/Users?${q(`externalId eq "ab-${guid}"`)}`);
    expectList(byExternal.json, 1);
    const byEmail = await send(
      'GET',
      `/Users?${q(`emails[type eq "work"].value eq "test_user_ab@${DOMAIN}"`)}`,
    );
    expectList(byEmail.json, 1);
    // The validator's "existing user, other case" check.
    const otherCase = await send('GET', `/Users?${q(`userName eq "TEST_USER_AB@${DOMAIN}"`)}`);
    expectList(otherCase.json, 1);

    // Multi-valued and single-valued updates, capitalised ops, in one PATCH.
    const updated = await send(
      'PATCH',
      `/Users/${id}`,
      patch(
        { op: 'Replace', path: 'emails[type eq "work"].value', value: `updated@${DOMAIN}` },
        { op: 'Replace', path: 'name.familyName', value: 'updatedFamilyName' },
        { op: 'Replace', path: 'userName', value: `5b50642d@${DOMAIN}` },
        { op: 'Add', path: `${SCHEMAS.enterprise}:manager`, value: 'some-manager-id' },
        { op: 'Replace', path: `${SCHEMAS.enterprise}:department`, value: 'Marketing' },
        { op: 'Add', path: 'roles', value: [{ primary: 'False', value: 'Reader' }] },
      ),
    );
    expect(updated.status).toBe(200);
    expect(updated.json).toMatchObject({
      userName: `5b50642d@${DOMAIN}`,
      emails: [{ value: `updated@${DOMAIN}` }],
      name: { familyName: 'updatedFamilyName', givenName: 'givenName' },
    });

    // A no-path Add whose value has dotted attribute names.
    const dotted = await send(
      'PATCH',
      `/Users/${id}`,
      patch({
        op: 'Add',
        value: {
          'name.givenName': 'Barbara',
          'emails[type eq "work"].value': `barbara@${DOMAIN}`,
          displayName: 'Barbara Jensen',
        },
      }),
    );
    expect(dotted.status).toBe(200);
    expect(dotted.json).toMatchObject({
      name: { givenName: 'Barbara' },
      emails: [{ value: `barbara@${DOMAIN}` }],
    });
  });

  it('turns a user off with "False" and with false, then deletes them', async () => {
    const a = (await send('POST', '/Users', entraUser('a'))).json.id as string;
    const b = (await send('POST', '/Users', entraUser('b'))).json.id as string;

    const asText = await send(
      'PATCH',
      `/Users/${a}`,
      patch({ op: 'Replace', path: 'active', value: 'False' }),
    );
    expect(asText.status).toBe(200);
    expect(asText.json.active).toBe(false);
    const asBool = await send(
      'PATCH',
      `/Users/${b}`,
      patch({ op: 'replace', path: 'active', value: false }),
    );
    expect(asBool.json.active).toBe(false);

    expect((await send('DELETE', `/Users/${a}`)).status).toBe(204);
    expectError(await send('GET', `/Users/${a}`), 404);
    expectError(await send('DELETE', `/Users/${a}`), 404);
  });

  it('creates a user turned off', async () => {
    const created = await send('POST', '/Users', entraUser('off', { active: 'False' }));
    expect(created.status).toBe(201);
    expect(created.json.active).toBe(false);
  });

  it('refuses a filter it can’t answer, as a SCIM invalidFilter', async () => {
    const res = await send('GET', `/Users?${q('userName sw "Test"')}`);
    expectError(res, 400);
    expect(res.json.scimType).toBe('invalidFilter');
  });

  it('creates, checks, renames and changes a group’s members the way Entra does', async () => {
    const ada = (await send('POST', '/Users', entraUser('ada'))).json.id as string;
    const bob = (await send('POST', '/Users', entraUser('bob'))).json.id as string;

    const ask = await send(
      'GET',
      `/Groups?excludedAttributes=members&${q('displayName eq "displayName"')}`,
    );
    expectList(ask.json, 0);

    const created = await send('POST', '/Groups', {
      schemas: [
        SCHEMAS.group,
        'http://schemas.microsoft.com/2006/11/ResourceManagement/ADSCIM/Group',
      ],
      externalId: '8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159',
      displayName: 'displayName',
      meta: { resourceType: 'Group' },
    });
    expect(created.status).toBe(201);
    const gid = created.json.id as string;
    expect(created.json).toMatchObject({
      displayName: 'displayName',
      externalId: '8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159',
      members: [],
    });

    // Checked without its members.
    const check = await send('GET', `/Groups/${gid}?excludedAttributes=members`);
    expect(check.status).toBe(200);
    expect(check.json).not.toHaveProperty('members');
    const listed = await send(
      'GET',
      `/Groups?excludedAttributes=members&${q('displayName eq "DISPLAYNAME"')}`,
    );
    expectList(listed.json, 1);
    expect(listed.json.Resources[0]).not.toHaveProperty('members');
    const byExternal = await send(
      'GET',
      `/Groups?${q('externalId eq "8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159"')}`,
    );
    expectList(byExternal.json, 1);

    const renamed = await send(
      'PATCH',
      `/Groups/${gid}`,
      patch({ op: 'Replace', path: 'displayName', value: 'updatedDisplayName' }),
    );
    expect([200, 204]).toContain(renamed.status);
    expect((await send('GET', `/Groups/${gid}`)).json.displayName).toBe('updatedDisplayName');

    const added = await send(
      'PATCH',
      `/Groups/${gid}`,
      patch({
        op: 'Add',
        path: 'members',
        value: [
          { $ref: null, value: ada },
          { $ref: null, value: bob },
        ],
      }),
    );
    expect(added.status).toBe(200);
    expect(added.json.members).toHaveLength(2);

    const removed = await send(
      'PATCH',
      `/Groups/${gid}`,
      patch({ op: 'Remove', path: 'members', value: [{ $ref: null, value: ada }] }),
    );
    expect(removed.json.members.map((m: { value: string }) => m.value)).toEqual([bob]);

    // A member that isn't one of the workspace's Users is refused, not stored.
    const stranger = await send(
      'PATCH',
      `/Groups/${gid}`,
      patch({ op: 'Add', path: 'members', value: [{ value: crypto.randomUUID() }] }),
    );
    expectError(stranger, 400);
    expect((await send('GET', `/Groups/${gid}`)).json.members).toHaveLength(1);

    // Deleting a user takes them out of their groups.
    expect((await send('DELETE', `/Users/${bob}`)).status).toBe(204);
    expect((await send('GET', `/Groups/${gid}`)).json.members).toEqual([]);

    expect((await send('DELETE', `/Groups/${gid}`)).status).toBe(204);
    expectError(await send('GET', `/Groups/${gid}`), 404);
  });

  it('answers a duplicate group as a uniqueness conflict', async () => {
    const body = { schemas: [SCHEMAS.group], displayName: 'Sales' };
    expect((await send('POST', '/Groups', body)).status).toBe(201);
    const again = await send('POST', '/Groups', { ...body, displayName: 'SALES' });
    expectError(again, 409);
    expect(again.json.scimType).toBe('uniqueness');
  });
});
