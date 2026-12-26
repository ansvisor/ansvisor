// @vitest-environment node
import { generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Google Workspace sync (#3701), replaying the Directory API's answers
 * (members.list with derived membership, users.get) through the real sync
 * and lib/scim, as the SCIM replay tests do for Okta and Microsoft Entra ID:
 * only the database and the plan check are faked. Covers the first sync,
 * someone changing groups, someone suspended, deleted or leaving every
 * picked group, Google failing (nothing changes), a sync that would remove
 * many people (it waits), and another workspace left alone.
 */

const ORG = 'b0000000-0000-4000-8000-000000000001';
const OTHER_ORG = 'b0000000-0000-4000-8000-000000000002';
const DOMAIN = 'acme.example';

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  /** What scim_apply_access gave each identity last: its mapped group's team and role. */
  access: {} as Record<string, { team: string | null; role: string } | null>,
  gives: true,
}));

const lower = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : v);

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

/** PostgREST's or=(a.is.null,a.lt.X), the only shape the sync sends. */
function orFilter(expr: string) {
  const parts = expr.split(',').map((p) => {
    const [col, op, ...rest] = p.split('.');
    const value = rest.join('.');
    return (row: Row) =>
      op === 'is' ? row[col] == null : op === 'lt' ? String(row[col] ?? '') < value : false;
  });
  return (row: Row) => parts.some((f) => f(row));
}

function from(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  let payload: Row | Row[] = {};
  let returning = false;
  const rows = () => (db.tables[table] ??= []);
  const matching = () => rows().filter((row) => filters.every((f) => f(row)));
  const dup = { data: null, error: { code: '23505', message: 'duplicate key' } };
  const run = () => {
    if (mode === 'insert') {
      const row: Row = {
        id: crypto.randomUUID(),
        at: new Date().toISOString(),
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
      const hit = matching();
      for (const row of hit) {
        if (clashes(table, { ...row, ...(payload as Row) }, row.id)) return dup;
      }
      for (const row of hit) Object.assign(row, payload);
      return { data: returning ? hit.map((r) => ({ ...r })) : null, error: null };
    }
    if (mode === 'delete') {
      const gone = matching();
      db.tables[table] = rows().filter((r) => !gone.includes(r));
      return { data: null, error: null };
    }
    const all = matching();
    return { data: all, error: null, count: all.length };
  };
  const chain: Record<string, unknown> = {
    select: () => ((returning = true), chain),
    insert: (v: Row) => ((mode = 'insert'), (payload = v), chain),
    upsert: (v: Row[]) => ((mode = 'upsert'), (payload = v), chain),
    update: (v: Row) => ((mode = 'update'), (payload = v), chain),
    delete: () => ((mode = 'delete'), chain),
    eq: (col: string, val: unknown) => (filters.push((row) => row[col] === val), chain),
    in: (col: string, vals: unknown[]) => (filters.push((row) => vals.includes(row[col])), chain),
    like: (col: string, val: string) => (
      filters.push((row) => String(row[col] ?? '').startsWith(val.replace(/%$/, ''))),
      chain
    ),
    or: (expr: string) => (filters.push(orFilter(expr)), chain),
    order: () => chain,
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

/** 00676 in short: the lowest-order mapped group of the identity's groups wins. */
function applyAccess(org: unknown, ids: string[]) {
  for (const id of ids) {
    const groups = (db.tables.scim_group_members ?? [])
      .filter((m) => m.identity_id === id && m.organization_id === org)
      .map((m) => m.group_id);
    const mapping = (db.tables.scim_group_mappings ?? [])
      .filter((m) => groups.includes(m.group_id))
      .sort((a, b) => Number(a.priority) - Number(b.priority))[0];
    db.access[id] = mapping
      ? { team: mapping.team_id as string | null, role: mapping.role as string }
      : null;
  }
  return ids.length;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (t: string) => from(t),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'scim_member_for_email') return { data: null, error: null };
      if (fn === 'scim_apply_access') {
        return {
          data: applyAccess(args.p_organization_id, args.p_identity_ids as string[]),
          error: null,
        };
      }
      if (fn === 'scim_deactivate_identity') {
        const row = (db.tables.scim_identities ?? []).find(
          (r) => r.id === args.p_identity_id && r.organization_id === args.p_organization_id,
        );
        if (!row) return { data: { found: false }, error: null };
        if (row.last_admin) {
          db.tables.scim_events.push({
            organization_id: args.p_organization_id,
            event: 'user_skipped',
            outcome: 'skipped',
            reason: 'last_admin',
          });
          return { data: { found: true, refused: 'last_admin' }, error: null };
        }
        row.active = false;
        db.tables.scim_events.push({
          organization_id: args.p_organization_id,
          event: 'user_deactivated',
          identity_id: row.id,
        });
        return { data: { found: true, removed: 1, signed_out: true }, error: null };
      }
      return { data: null, error: { message: `unknown ${fn}` } };
    },
  },
}));

vi.mock('@/lib/scim/auth', async () => {
  const { scimError } = await import('@/lib/scim/http');
  return {
    scimPlanGives: async () => db.gives,
    planRefusal: () => scimError(403, 'plan'),
  };
});

vi.stubEnv('NEXT_PUBLIC_APP_URL', '');

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  GOOGLE_WORKSPACE_SYNC_KEY: JSON.stringify({
    client_email: 'directory-sync@ansvisor-test.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  }),
} as unknown as NodeJS.ProcessEnv;

const { syncGoogleWorkspace } = await import('@/lib/directory/google-sync');
const { clearGoogleToken } = await import('@/lib/directory/google');

// ─── Google, as the Directory API answers ───────────────────────────────────

interface GooglePerson {
  id: string;
  primaryEmail: string;
  name?: { givenName?: string; familyName?: string };
  suspended?: boolean;
  archived?: boolean;
}

const google = {
  people: {} as Record<string, GooglePerson>,
  /** Group id → member user ids (derived membership already flattened). */
  groups: {} as Record<string, string[]>,
  /** A path that answers with this error instead. */
  failing: null as null | { match: RegExp; status: number; reason: string },
  calls: 0,
};

const fetchImpl = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(String(input));
  if (url.href === 'https://oauth2.googleapis.com/token') {
    return Response.json({ access_token: 'ya29.test', expires_in: 3600 });
  }
  google.calls++;
  if (google.failing?.match.test(url.pathname)) {
    const { status, reason } = google.failing;
    return Response.json({ error: { code: status, errors: [{ reason }] } }, { status });
  }
  const members = /\/groups\/([^/]+)\/members$/.exec(url.pathname);
  if (members) {
    expect(url.searchParams.get('includeDerivedMembership')).toBe('true');
    const ids = google.groups[members[1]];
    if (!ids) return Response.json({ error: { code: 404 } }, { status: 404 });
    return Response.json({
      kind: 'admin#directory#members',
      members: ids.map((id) => ({
        kind: 'admin#directory#member',
        id,
        email: google.people[id]?.primaryEmail ?? `${id}@${DOMAIN}`,
        role: 'MEMBER',
        type: 'USER',
        status: 'ACTIVE',
      })),
    });
  }
  const user = /\/users\/([^/]+)$/.exec(url.pathname);
  if (user) {
    const person = google.people[user[1]];
    return person
      ? Response.json({ kind: 'admin#directory#user', ...person })
      : Response.json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, { status: 404 });
  }
  return Response.json({ error: { code: 400 } }, { status: 400 });
});

const deps = { fetchImpl: fetchImpl as unknown as typeof fetch, env };

// ─── Ansvisor's side ────────────────────────────────────────────────────────

const TEAM_CONTENT = 'c0000000-0000-4000-8000-000000000001';
const TEAM_SEO = 'c0000000-0000-4000-8000-000000000002';

function person(id: string, local: string, extra: Partial<GooglePerson> = {}) {
  google.people[id] = {
    id,
    primaryEmail: `${local}@${DOMAIN}`,
    name: { givenName: local[0].toUpperCase() + local.slice(1), familyName: 'Test' },
    ...extra,
  };
}

/** A picked group (scim_groups with google:<id>) and its mapping, as Settings saves them. */
function pick(googleId: string, name: string, team: string | null, role: string, priority: number) {
  const id = crypto.randomUUID();
  db.tables.scim_groups.push({
    id,
    organization_id: ORG,
    display_name: name,
    external_id: `google:${googleId}`,
  });
  db.tables.scim_group_mappings.push({
    group_id: id,
    organization_id: ORG,
    team_id: team,
    role,
    priority,
  });
  return id;
}

const identities = (org = ORG) =>
  (db.tables.scim_identities ?? []).filter((r) => r.organization_id === org);
const identityOf = (googleId: string) =>
  identities().find((r) => r.external_id === `google:${googleId}`);
const accessOf = (googleId: string) => db.access[identityOf(googleId)?.id as string];
const events = (name: string) =>
  (db.tables.scim_events ?? []).filter((e) => e.organization_id === ORG && e.event === name);
const connection = () => db.tables.directory_connections.find((c) => c.organization_id === ORG)!;

beforeEach(() => {
  clearGoogleToken();
  fetchImpl.mockClear();
  db.access = {};
  db.gives = true;
  google.people = {};
  google.groups = {};
  google.failing = null;
  google.calls = 0;
  db.tables = {
    sso_connections: [
      { id: 'sso1', organization_id: ORG, sso_domains: [{ domain: DOMAIN }] },
      { id: 'sso2', organization_id: OTHER_ORG, sso_domains: [{ domain: 'other.example' }] },
    ],
    directory_connections: [
      {
        organization_id: ORG,
        provider: 'google_workspace',
        customer_id: 'C01ab2cd3',
        status: 'pending',
        sync_started_at: null,
      },
    ],
    scim_groups: [],
    scim_group_mappings: [],
    scim_group_members: [],
    scim_identities: [],
    scim_events: [],
  };
});

/** Content (Ada, Bo) and SEO (Cy) picked; Dee is off-domain, Eve suspended. */
function firstWorkspace() {
  person('1001', 'ada');
  person('1002', 'bo');
  person('1003', 'cy');
  google.people['1004'] = { id: '1004', primaryEmail: 'dee@gmail.example' };
  person('1005', 'eve', { suspended: true });
  google.groups = { g01: ['1001', '1002', '1005'], g02: ['1003', '1004'] };
  const content = pick('g01', 'Content', TEAM_CONTENT, 'manager', 1);
  const seo = pick('g02', 'SEO', TEAM_SEO, 'analyst', 2);
  return { content, seo };
}

describe('the first sync', () => {
  it('adds the picked groups’ people with their team and role, and skips the rest', async () => {
    const { content, seo } = firstWorkspace();
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toEqual({ status: 'ok', added: 3, removed: 0, changed: 0, skipped: 1 });

    expect(
      identities()
        .map((r) => r.email)
        .sort(),
    ).toEqual([`ada@${DOMAIN}`, `bo@${DOMAIN}`, `cy@${DOMAIN}`]);
    expect(identityOf('1001')).toMatchObject({
      user_name: `ada@${DOMAIN}`,
      given_name: 'Ada',
      family_name: 'Test',
      active: true,
    });
    // Nobody suspended or outside the sign-in domains.
    expect(identityOf('1004')).toBeUndefined();
    expect(identityOf('1005')).toBeUndefined();

    expect(accessOf('1001')).toEqual({ team: TEAM_CONTENT, role: 'manager' });
    expect(accessOf('1003')).toEqual({ team: TEAM_SEO, role: 'analyst' });
    const members = (g: string) =>
      db.tables.scim_group_members.filter((m) => m.group_id === g).length;
    expect(members(content)).toBe(2);
    expect(members(seo)).toBe(1);

    expect(connection()).toMatchObject({
      status: 'ok',
      last_error: null,
      pending_removals: null,
      sync_started_at: null,
    });
    expect(connection().last_success_at).toEqual(expect.any(String));
    expect(events('user_created')).toHaveLength(3);
    expect(events('sync_finished')[0]).toMatchObject({
      detail: { added: 3, removed: 0, changed: 0, skipped: 1 },
    });
    // The sync log never holds an e-mail address.
    expect(JSON.stringify(db.tables.scim_events)).not.toContain('@');
  });

  it('changes nothing on a second sync when Google didn’t change', async () => {
    firstWorkspace();
    await syncGoogleWorkspace(ORG, { deps });
    const before = JSON.stringify(identities());
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toMatchObject({ status: 'ok', added: 0, removed: 0, changed: 0 });
    expect(JSON.stringify(identities())).toBe(before);
    expect(events('group_members_added')).toHaveLength(2);
  });
});

describe('someone changing groups', () => {
  it('gets the new group’s team and role at the next sync', async () => {
    firstWorkspace();
    await syncGoogleWorkspace(ORG, { deps });
    // Bo moves from Content to SEO in Google.
    google.groups.g01 = ['1001', '1005'];
    google.groups.g02 = ['1003', '1004', '1002'];
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toMatchObject({ status: 'ok', added: 0, removed: 0 });
    expect(identityOf('1002')?.active).toBe(true);
    expect(accessOf('1002')).toEqual({ team: TEAM_SEO, role: 'analyst' });
  });

  it('keeps the lowest order when someone is in two picked groups', async () => {
    firstWorkspace();
    google.groups.g02 = ['1003', '1001'];
    await syncGoogleWorkspace(ORG, { deps });
    expect(accessOf('1001')).toEqual({ team: TEAM_CONTENT, role: 'manager' });
  });

  it('follows a renamed e-mail and name without making a second person', async () => {
    firstWorkspace();
    await syncGoogleWorkspace(ORG, { deps });
    google.people['1001'] = {
      id: '1001',
      primaryEmail: `ada.lovelace@${DOMAIN}`,
      name: { givenName: 'Ada', familyName: 'Lovelace' },
    };
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toMatchObject({ added: 0, changed: 1 });
    expect(identities()).toHaveLength(3);
    expect(identityOf('1001')).toMatchObject({
      email: `ada.lovelace@${DOMAIN}`,
      user_name: `ada.lovelace@${DOMAIN}`,
      family_name: 'Lovelace',
    });
  });
});

describe('someone leaving', () => {
  it('turns off whoever is suspended, deleted or in no picked group; history stays', async () => {
    firstWorkspace();
    await syncGoogleWorkspace(ORG, { deps });
    person('1006', 'fay');
    person('1007', 'gus');
    person('1008', 'hal');
    person('1009', 'ivy');
    person('1010', 'jo');
    google.groups.g01.push('1006', '1007', '1008', '1009', '1010');
    await syncGoogleWorkspace(ORG, { deps });
    expect(identities().filter((r) => r.active)).toHaveLength(8);

    google.people['1001'].suspended = true; // suspended
    delete google.people['1002']; // deleted
    google.groups.g02 = ['1004']; // Cy left SEO, and every picked group
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toMatchObject({ status: 'ok', removed: 3, added: 0 });
    for (const id of ['1001', '1002', '1003']) {
      // Turned off, not deleted: their identity and history stay.
      expect(identityOf(id)).toMatchObject({ active: false });
    }
    expect(identityOf('1006')?.active).toBe(true);
    expect(events('user_deactivated')).toHaveLength(3);
    // Out of their groups first: no team or role left from Google.
    expect(accessOf('1003')).toBeNull();
  });

  it('turns them back on when they come back', async () => {
    firstWorkspace();
    await syncGoogleWorkspace(ORG, { deps });
    google.groups.g02 = ['1004'];
    await syncGoogleWorkspace(ORG, { deps });
    expect(identityOf('1003')?.active).toBe(false);
    google.groups.g02 = ['1003'];
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toMatchObject({ changed: 1, removed: 0 });
    expect(identityOf('1003')?.active).toBe(true);
    expect(accessOf('1003')).toEqual({ team: TEAM_SEO, role: 'analyst' });
  });

  it('never turns off the last Admin', async () => {
    firstWorkspace();
    await syncGoogleWorkspace(ORG, { deps });
    identityOf('1003')!.last_admin = true;
    google.groups.g02 = [];
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toMatchObject({ status: 'ok', removed: 0 });
    expect(identityOf('1003')?.active).toBe(true);
    expect(events('user_skipped')[0]).toMatchObject({ reason: 'last_admin' });
  });
});

describe('when Google fails', () => {
  it.each([
    ['the role was taken away', 403, 'forbidden', 'not_authorized'],
    ['Google is busy', 429, 'rateLimitExceeded', 'rate_limited'],
    ['Google broke', 500, 'backendError', 'failed'],
  ])('changes nothing when %s', async (_why, status, reason, code) => {
    firstWorkspace();
    await syncGoogleWorkspace(ORG, { deps });
    const before = JSON.stringify([db.tables.scim_identities, db.tables.scim_group_members]);
    // Everyone left SEO, but SEO can't be read: nobody may be removed.
    google.groups.g02 = [];
    google.failing = { match: /groups\/g02\/members/, status, reason };
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toEqual({ status: 'failed', error: code });
    expect(JSON.stringify([db.tables.scim_identities, db.tables.scim_group_members])).toBe(before);
    expect(connection()).toMatchObject({
      status: 'failed',
      last_error: code,
      sync_started_at: null,
    });
    // The good sync is still the last good one.
    expect(connection().last_success_at).toEqual(expect.any(String));
    expect(events('sync_failed')).toHaveLength(1);

    // Failing again the same way isn't logged again every hour.
    await syncGoogleWorkspace(ORG, { deps });
    expect(events('sync_failed')).toHaveLength(1);
  });

  it('changes nothing when a person can’t be read', async () => {
    firstWorkspace();
    google.failing = { match: /users\/1002$/, status: 500, reason: 'backendError' };
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toEqual({ status: 'failed', error: 'failed' });
    expect(identities()).toHaveLength(0);
  });

  it('stops when company sign-in is gone', async () => {
    firstWorkspace();
    db.tables.sso_connections = db.tables.sso_connections.filter((s) => s.organization_id !== ORG);
    expect(await syncGoogleWorkspace(ORG, { deps })).toEqual({ status: 'failed', error: 'no_sso' });
    expect(google.calls).toBe(0);
  });
});

describe('a sync that would remove many people', () => {
  function tenPeople() {
    const ids = Array.from({ length: 10 }, (_, i) => String(2001 + i));
    ids.forEach((id, i) => person(id, `p${i}`));
    google.groups = { g01: [...ids] };
    pick('g01', 'Everyone', null, 'analyst', 1);
    return ids;
  }

  it('waits for an Admin, then removes them on their yes', async () => {
    const ids = tenPeople();
    await syncGoogleWorkspace(ORG, { deps });
    google.groups.g01 = ids.slice(0, 4); // 6 of 10 gone at once

    expect(await syncGoogleWorkspace(ORG, { deps })).toEqual({ status: 'paused', removals: 6 });
    expect(identities().filter((r) => r.active)).toHaveLength(10);
    expect(connection()).toMatchObject({ status: 'paused', pending_removals: 6 });
    expect(events('sync_paused')).toHaveLength(1);
    // Still waiting an hour later: logged once.
    await syncGoogleWorkspace(ORG, { deps });
    expect(events('sync_paused')).toHaveLength(1);

    const outcome = await syncGoogleWorkspace(ORG, { deps, confirmRemovals: true });
    expect(outcome).toMatchObject({ status: 'ok', removed: 6 });
    expect(identities().filter((r) => r.active)).toHaveLength(4);
    expect(connection()).toMatchObject({ status: 'ok', pending_removals: null });
  });

  it('doesn’t wait for a few', async () => {
    const ids = tenPeople();
    await syncGoogleWorkspace(ORG, { deps });
    google.groups.g01 = ids.slice(0, 8);
    expect(await syncGoogleWorkspace(ORG, { deps })).toMatchObject({ status: 'ok', removed: 2 });
  });
});

describe('limits', () => {
  it('adds nobody without the plan, but still turns people off', async () => {
    firstWorkspace();
    await syncGoogleWorkspace(ORG, { deps });
    db.gives = false;
    person('1011', 'kim');
    google.groups.g01.push('1011');
    google.groups.g02 = ['1004'];
    const outcome = await syncGoogleWorkspace(ORG, { deps });
    expect(outcome).toMatchObject({ status: 'ok', added: 0, removed: 1 });
    expect(identityOf('1011')).toBeUndefined();
    expect(identityOf('1003')?.active).toBe(false);
  });

  it('doesn’t run twice at once', async () => {
    firstWorkspace();
    connection().sync_started_at = new Date().toISOString();
    expect(await syncGoogleWorkspace(ORG, { deps })).toEqual({ status: 'busy' });
    expect(google.calls).toBe(0);
  });

  it('takes over a sync that crashed long ago', async () => {
    firstWorkspace();
    connection().sync_started_at = new Date(Date.now() - 60 * 60_000).toISOString();
    expect(await syncGoogleWorkspace(ORG, { deps })).toMatchObject({ status: 'ok', added: 3 });
  });

  it('says not connected for a workspace without Google', async () => {
    expect(await syncGoogleWorkspace(OTHER_ORG, { deps })).toEqual({ status: 'not_connected' });
  });

  it('leaves another workspace’s people and identities from other providers alone', async () => {
    firstWorkspace();
    db.tables.scim_identities.push(
      {
        id: crypto.randomUUID(),
        organization_id: OTHER_ORG,
        user_name: 'zed@other.example',
        external_id: 'google:1001',
        active: true,
      },
      {
        id: crypto.randomUUID(),
        organization_id: ORG,
        user_name: `okta@${DOMAIN}`,
        email: `okta@${DOMAIN}`,
        external_id: '00uokta',
        active: true,
      },
    );
    await syncGoogleWorkspace(ORG, { deps });
    expect(identities(OTHER_ORG)[0]).toMatchObject({
      active: true,
      user_name: 'zed@other.example',
    });
    expect(identities().find((r) => r.external_id === '00uokta')).toMatchObject({ active: true });
  });
});
