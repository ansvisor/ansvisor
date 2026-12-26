// @vitest-environment node
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Settings › Team & access › Provisioning (SCIM), #3483 part 5: an Admin of
 * a plan with company sign-in, whose sign-in is connected, makes the
 * workspace's SCIM token (shown once, kept as a hash), replaces or revokes
 * it; always in their own workspace.
 */

const ME = 'a0000000-0000-4000-8000-000000000001';
const LEFT = 'a0000000-0000-4000-8000-000000000002';
const ORG = 'b0000000-0000-4000-8000-000000000001';
const OTHER_ORG = 'b0000000-0000-4000-8000-000000000002';

type Row = Record<string, unknown>;

const PROFILE_COLUMNS = new Set(['id', 'full_name', 'role', 'organization_id', 'avatar_url']);

const db = vi.hoisted(() => ({
  role: 'admin',
  allowed: true,
  tables: {} as Record<string, Row[]>,
  reads: [] as { table: string; filters: [string, unknown][] }[],
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  revokeAnswer: true,
  activity: [] as Record<string, unknown>[],
}));

function from(table: string) {
  const filters: [string, unknown][] = [];
  const rows = () =>
    (db.tables[table] ?? []).filter((row) =>
      filters.every(([col, val]) => (val === null ? row[col] == null : row[col] === val)),
    );
  const chain: Record<string, unknown> = {
    // profiles has no e-mail: reading a column it lacks fails, as PostgREST does.
    select: (columns = '*') => {
      const unknown = columns
        .split(',')
        .map((c: string) => c.trim())
        .filter((c: string) => table === 'profiles' && !PROFILE_COLUMNS.has(c));
      if (unknown.length > 0) throw new Error(`column profiles.${unknown[0]} does not exist`);
      return chain;
    },
    eq: (col: string, val: unknown) => (filters.push([col, val]), chain),
    is: (col: string, val: unknown) => (filters.push([col, val]), chain),
    maybeSingle: async () => {
      db.reads.push({ table, filters: [...filters] });
      return { data: rows()[0] ?? null, error: null };
    },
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
      return { data: fn === 'revoke_scim_token' ? db.revokeAnswer : 'token-id', error: null };
    },
  },
}));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ name: 'Plan', allowed: db.allowed }),
}));
vi.mock('@/config/plans', () => ({
  hasFeature: (plan: { allowed: boolean }, feature: string) =>
    feature === 'sso_saml' && plan.allowed,
}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
// E-mails live in auth, not on profiles.
vi.mock('@/lib/member-emails', () => ({
  readMemberEmails: async (ids: string[]) =>
    new Map(ids.map((id) => [id, `${id.slice(-1)}@acme.example`])),
}));
vi.mock('@/lib/activity-log/record', () => ({
  recordActivity: async (entry: Record<string, unknown>) => void db.activity.push(entry),
}));

const { createScimToken, getScimSettings, revokeScimToken } = await import('./scim');
const { assertWritable } = await import('@/lib/subscription-guard');

beforeEach(() => {
  db.role = 'admin';
  db.allowed = true;
  db.reads = [];
  db.rpcs = [];
  db.revokeAnswer = true;
  db.activity = [];
  vi.mocked(assertWritable).mockClear();
  db.tables = {
    sso_connections: [{ id: 'c1', organization_id: ORG }],
    scim_tokens: [],
    profiles: [
      { id: ME, organization_id: ORG, full_name: 'Elif Kaya' },
      { id: LEFT, organization_id: OTHER_ORG, full_name: 'Gone' },
    ],
  };
});

const token = (over: Row = {}) => ({
  organization_id: ORG,
  last_four: 'k7Qz',
  created_at: '2026-12-21T10:00:00Z',
  created_by: ME,
  last_used_at: null,
  revoked_at: null,
  ...over,
});

describe('getScimSettings', () => {
  it('reads the workspace’s token in use, never the token, with who made it', async () => {
    db.tables.scim_tokens = [
      token({ last_four: 'old1', revoked_at: '2026-12-20T00:00:00Z' }),
      token(),
      token({ organization_id: OTHER_ORG, last_four: 'othr' }),
    ];
    expect(await getScimSettings()).toEqual({
      allowed: true,
      ssoConnected: true,
      token: {
        lastFour: 'k7Qz',
        createdAt: '2026-12-21T10:00:00Z',
        createdByName: 'Elif Kaya',
        lastUsedAt: null,
      },
    });
    for (const read of db.reads) expect(read.filters).toContainEqual(['organization_id', ORG]);
  });

  it('names someone without a name by their e-mail', async () => {
    db.tables.profiles[0].full_name = null;
    db.tables.scim_tokens = [token()];
    expect(await getScimSettings()).toMatchObject({ token: { createdByName: '1@acme.example' } });
  });

  it('names no one who left the workspace, and says what is missing', async () => {
    db.tables.scim_tokens = [token({ created_by: LEFT })];
    db.tables.sso_connections = [];
    db.allowed = false;
    expect(await getScimSettings()).toMatchObject({
      allowed: false,
      ssoConnected: false,
      token: { createdByName: null },
    });
  });

  it('is for Admins', async () => {
    db.role = 'manager';
    expect(await getScimSettings()).toBeNull();
    expect(db.reads).toEqual([]);
  });
});

describe('createScimToken', () => {
  it('makes a token, keeps only its hash and last four, and logs it', async () => {
    const result = await createScimToken();
    if (!('token' in result)) throw new Error('refused');
    expect(result.token).toMatch(/^scim_[A-Za-z0-9_-]{43}$/);
    expect(result.lastFour).toBe(result.token.slice(-4));
    expect(db.rpcs).toEqual([
      {
        fn: 'replace_scim_token',
        args: {
          p_organization_id: ORG,
          p_hash: createHash('sha256').update(result.token).digest('hex'),
          p_last_four: result.lastFour,
          p_actor: ME,
        },
      },
    ]);
    // The token is in the answer alone: not in the log.
    expect(db.activity).toEqual([
      expect.objectContaining({
        organizationId: ORG,
        actorId: ME,
        action: 'team.scim_token_created',
        details: { lastFour: result.lastFour },
      }),
    ]);
    expect(JSON.stringify(db.activity)).not.toContain(result.token);
    expect(assertWritable).toHaveBeenCalled();
  });

  it('says it replaced the token in use', async () => {
    db.tables.scim_tokens = [token()];
    await createScimToken();
    expect(db.activity[0]).toMatchObject({ action: 'team.scim_token_replaced' });
  });

  it('refuses a plan without company sign-in, and a sign-in not connected, making nothing', async () => {
    db.allowed = false;
    expect(await createScimToken()).toMatchObject({ code: 'plan' });
    db.allowed = true;
    db.tables.sso_connections = [{ id: 'c2', organization_id: OTHER_ORG }];
    expect(await createScimToken()).toMatchObject({ code: 'no_sso' });
    expect(db.rpcs).toEqual([]);
  });

  it('refuses a token while Google Workspace is connected: one source per workspace', async () => {
    db.tables.directory_connections = [
      { organization_id: OTHER_ORG },
      { organization_id: ORG, customer_id: 'C01ab2cd3' },
    ];
    expect(await createScimToken()).toMatchObject({ code: 'google_connected' });
    expect(db.rpcs).toEqual([]);
    db.tables.directory_connections = [{ organization_id: OTHER_ORG }];
    expect(await createScimToken()).toHaveProperty('token');
  });

  it('is for Admins', async () => {
    db.role = 'manager';
    await expect(createScimToken()).rejects.toMatchObject({ digest: 'admin_required' });
    expect(db.rpcs).toEqual([]);
  });
});

describe('revokeScimToken', () => {
  it('stops the workspace’s token and logs it, open while read-only', async () => {
    db.tables.scim_tokens = [token()];
    expect(await revokeScimToken()).toEqual({ ok: true });
    expect(db.rpcs).toEqual([
      { fn: 'revoke_scim_token', args: { p_organization_id: ORG, p_actor: ME } },
    ]);
    expect(db.activity[0]).toMatchObject({
      action: 'team.scim_token_revoked',
      details: { lastFour: 'k7Qz' },
    });
    expect(assertWritable).not.toHaveBeenCalled();
  });

  it('says there was none, logging nothing', async () => {
    db.revokeAnswer = false;
    expect(await revokeScimToken()).toMatchObject({ code: 'not_found' });
    expect(db.activity).toEqual([]);
  });

  it('is for Admins', async () => {
    db.role = 'analyst';
    await expect(revokeScimToken()).rejects.toMatchObject({ digest: 'admin_required' });
    expect(db.rpcs).toEqual([]);
  });
});
