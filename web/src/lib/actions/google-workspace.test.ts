// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Settings › Team & access › Provisioning: Google Workspace (#3701). An Admin
 * of a plan with company sign-in connects the workspace's Google directory,
 * picks groups and syncs; one source per workspace; Google's refusals save
 * nothing; everything stays in the Admin's own workspace.
 */

const ME = 'a0000000-0000-4000-8000-000000000001';
const ORG = 'b0000000-0000-4000-8000-000000000001';
const OTHER_ORG = 'b0000000-0000-4000-8000-000000000002';

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  role: 'admin',
  allowed: true,
  serviceAccount: 'sync@ansvisor.iam.gserviceaccount.com' as string | null,
  tables: {} as Record<string, Row[]>,
  inserts: [] as { table: string; row: Row }[],
  activity: [] as Record<string, unknown>[],
  googleGroups: [] as { id: string; name: string; email: string; members: number }[],
  googleError: null as string | null,
  syncCalls: [] as { org: string; confirmRemovals: boolean }[],
  syncOutcome: { status: 'ok', added: 1, removed: 0, changed: 0, skipped: 0 } as Record<
    string,
    unknown
  >,
  createdGroups: [] as Row[],
}));

function from(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let deleting = false;
  const rows = () => (db.tables[table] ?? []).filter((row) => filters.every((f) => f(row)));
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: (col: string, val: unknown) => (filters.push((r) => r[col] === val), chain),
    is: (col: string, val: unknown) => (filters.push((r) => (r[col] ?? null) === val), chain),
    like: (col: string, pattern: string) => (
      filters.push((r) => String(r[col] ?? '').startsWith(pattern.replace(/%$/, ''))),
      chain
    ),
    in: (col: string, vals: unknown[]) => (filters.push((r) => vals.includes(r[col])), chain),
    delete: () => ((deleting = true), chain),
    insert: async (row: Row) => {
      db.inserts.push({ table, row });
      return { error: null };
    },
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => void) => {
      const found = rows();
      if (deleting) {
        db.tables[table] = (db.tables[table] ?? []).filter((r) => !found.includes(r));
      }
      resolve({ data: found, error: null, count: found.length });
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
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: (t: string) => from(t) } }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ name: 'Plan', allowed: db.allowed }),
}));
vi.mock('@/config/plans', () => ({
  hasFeature: (plan: { allowed: boolean }, feature: string) =>
    feature === 'sso_saml' && plan.allowed,
}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
vi.mock('@/lib/member-emails', () => ({ readMemberEmails: async () => new Map() }));
vi.mock('@/lib/activity-log/record', () => ({
  recordActivity: async (entry: Record<string, unknown>) => void db.activity.push(entry),
}));
vi.mock('@/lib/directory/google', () => {
  class DirectoryError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return {
    CUSTOMER_ID_RE: /^[A-Za-z0-9]{5,20}$/,
    DirectoryError,
    googleServiceAccountEmail: () => db.serviceAccount,
    listGoogleGroups: async () => {
      if (db.googleError) throw new DirectoryError(db.googleError);
      return db.googleGroups;
    },
  };
});
vi.mock('@/lib/directory/google-sync', () => ({
  GOOGLE_PREFIX: 'google:',
  syncGoogleWorkspace: async (org: string, opts: { confirmRemovals: boolean }) => {
    db.syncCalls.push({ org, confirmRemovals: opts.confirmRemovals });
    return db.syncOutcome;
  },
}));
vi.mock('@/lib/scim/endpoint', () => ({ getScimEndpoint: () => 'https://x/api/scim/v2' }));
vi.mock('@/lib/scim/groups', () => ({
  createGroup: async (ctx: { organizationId: string }, _e: string, body: Row) => {
    db.createdGroups.push({ ...body, organization_id: ctx.organizationId });
    return { status: 201, json: async () => ({ id: 'g-new' }) };
  },
  deleteGroup: async () => ({ status: 204 }),
}));
vi.mock('@/lib/actions/scim', () => ({
  saveScimGroupMapping: async () => ({ ok: true }),
}));

const {
  connectGoogleWorkspace,
  disconnectGoogleWorkspace,
  pickGoogleGroup,
  syncGoogleWorkspaceNow,
} = await import('./google-workspace');
const { assertWritable } = await import('@/lib/subscription-guard');

const connection = (over: Row = {}): Row => ({
  organization_id: ORG,
  customer_id: 'C01ab2cd3',
  status: 'ok',
  last_error: null,
  pending_removals: null,
  last_sync_at: null,
  last_success_at: null,
  connected_by: ME,
  created_at: '2026-12-23T10:00:00Z',
  ...over,
});

beforeEach(() => {
  db.role = 'admin';
  db.allowed = true;
  db.serviceAccount = 'sync@ansvisor.iam.gserviceaccount.com';
  db.inserts = [];
  db.activity = [];
  db.googleGroups = [{ id: 'g1', name: 'Marketing', email: 'mkt@acme.example', members: 4 }];
  db.googleError = null;
  db.syncCalls = [];
  db.syncOutcome = { status: 'ok', added: 1, removed: 0, changed: 0, skipped: 0 };
  db.createdGroups = [];
  vi.mocked(assertWritable).mockClear();
  db.tables = {
    sso_connections: [
      { id: 'c1', organization_id: ORG, sso_domains: [{ domain: 'acme.example' }] },
    ],
    scim_tokens: [],
    directory_connections: [],
    scim_groups: [],
    profiles: [{ id: ME, organization_id: ORG, full_name: 'Elif Kaya' }],
  };
});

describe('connecting Google Workspace', () => {
  it('saves the customer ID once Google lists its groups, and logs it', async () => {
    await expect(connectGoogleWorkspace(' C01ab2cd3 ')).resolves.toEqual({ ok: true, groups: 1 });
    expect(assertWritable).toHaveBeenCalled();
    expect(db.inserts).toEqual([
      {
        table: 'directory_connections',
        row: {
          organization_id: ORG,
          provider: 'google_workspace',
          customer_id: 'C01ab2cd3',
          connected_by: ME,
        },
      },
    ]);
    expect(db.activity).toEqual([
      expect.objectContaining({
        organizationId: ORG,
        action: 'team.google_workspace_connected',
        details: { customerId: 'C01ab2cd3' },
      }),
    ]);
  });

  it('saves nothing when Google refuses', async () => {
    db.googleError = 'not_authorized';
    await expect(connectGoogleWorkspace('C01ab2cd3')).resolves.toMatchObject({
      code: 'not_authorized',
    });
    expect(db.inserts).toEqual([]);
    expect(db.activity).toEqual([]);
  });

  it('refuses a bad customer ID, another plan, no company sign-in, and a second source', async () => {
    await expect(connectGoogleWorkspace('C0 1;')).resolves.toMatchObject({ code: 'invalid' });

    db.allowed = false;
    await expect(connectGoogleWorkspace('C01ab2cd3')).resolves.toMatchObject({ code: 'plan' });
    db.allowed = true;

    db.tables.sso_connections = [];
    await expect(connectGoogleWorkspace('C01ab2cd3')).resolves.toMatchObject({ code: 'no_sso' });
    db.tables.sso_connections = [{ id: 'c1', organization_id: ORG, sso_domains: [] }];

    db.tables.scim_tokens = [{ id: 't1', organization_id: ORG, revoked_at: null }];
    await expect(connectGoogleWorkspace('C01ab2cd3')).resolves.toMatchObject({
      code: 'scim_token',
    });
    db.tables.scim_tokens = [];

    db.tables.directory_connections = [connection()];
    await expect(connectGoogleWorkspace('C01ab2cd3')).resolves.toMatchObject({
      code: 'connected',
    });

    db.tables.directory_connections = [];
    db.serviceAccount = null;
    await expect(connectGoogleWorkspace('C01ab2cd3')).resolves.toMatchObject({
      code: 'not_configured',
    });
    expect(db.inserts).toEqual([]);
  });

  it('is for Admins only', async () => {
    db.role = 'manager';
    await expect(connectGoogleWorkspace('C01ab2cd3')).rejects.toMatchObject({
      code: 'admin_required',
    });
    expect(db.inserts).toEqual([]);
  });

  it("ignores another workspace's SCIM token and connection", async () => {
    db.tables.scim_tokens = [{ id: 't9', organization_id: OTHER_ORG, revoked_at: null }];
    db.tables.directory_connections = [connection({ organization_id: OTHER_ORG })];
    await expect(connectGoogleWorkspace('C01ab2cd3')).resolves.toEqual({ ok: true, groups: 1 });
  });
});

describe('disconnecting', () => {
  it("deletes the workspace's own connection only, and logs it", async () => {
    db.tables.directory_connections = [
      connection(),
      connection({ organization_id: OTHER_ORG, customer_id: 'Cother99' }),
    ];
    await expect(disconnectGoogleWorkspace()).resolves.toEqual({ ok: true });
    expect(db.tables.directory_connections).toEqual([
      expect.objectContaining({ organization_id: OTHER_ORG }),
    ]);
    expect(db.activity).toEqual([
      expect.objectContaining({
        action: 'team.google_workspace_disconnected',
        details: { customerId: 'C01ab2cd3' },
      }),
    ]);
  });

  it('says when nothing is connected', async () => {
    await expect(disconnectGoogleWorkspace()).resolves.toMatchObject({ code: 'not_connected' });
    expect(db.activity).toEqual([]);
  });
});

describe('picking a group', () => {
  const input = { googleId: 'g1', teamId: null, role: 'analyst', customRoleId: null, priority: 1 };

  it('makes a group for a group Google lists, in the own workspace', async () => {
    db.tables.directory_connections = [connection()];
    await expect(pickGoogleGroup(input as never)).resolves.toEqual({ ok: true });
    expect(db.createdGroups).toEqual([
      { displayName: 'Marketing', externalId: 'google:g1', organization_id: ORG },
    ]);
  });

  it("refuses a group Google doesn't list for the workspace", async () => {
    db.tables.directory_connections = [connection()];
    await expect(
      pickGoogleGroup({ ...input, googleId: 'g-elsewhere' } as never),
    ).resolves.toMatchObject({ code: 'not_found' });
    expect(db.createdGroups).toEqual([]);
  });

  it('needs a connection', async () => {
    await expect(pickGoogleGroup(input as never)).resolves.toMatchObject({
      code: 'not_connected',
    });
  });
});

describe('syncing now', () => {
  it('syncs the own workspace and says what changed', async () => {
    db.tables.directory_connections = [connection()];
    await expect(syncGoogleWorkspaceNow()).resolves.toEqual({
      ok: true,
      added: 1,
      removed: 0,
      changed: 0,
    });
    expect(db.syncCalls).toEqual([{ org: ORG, confirmRemovals: false }]);
  });

  it('waits a minute between syncs an Admin starts', async () => {
    db.tables.directory_connections = [connection({ last_sync_at: new Date().toISOString() })];
    await expect(syncGoogleWorkspaceNow()).resolves.toMatchObject({ code: 'busy' });
    expect(db.syncCalls).toEqual([]);
  });

  it("confirms a waiting sync's removals only when it waits, and logs the yes", async () => {
    db.tables.directory_connections = [connection({ status: 'paused', pending_removals: 9 })];
    db.syncOutcome = { status: 'ok', added: 0, removed: 9, changed: 0, skipped: 0 };
    await syncGoogleWorkspaceNow({ confirmRemovals: true });
    expect(db.syncCalls).toEqual([{ org: ORG, confirmRemovals: true }]);
    expect(db.activity).toEqual([
      expect.objectContaining({
        action: 'team.google_workspace_removals_confirmed',
        details: { removed: 9 },
      }),
    ]);

    db.syncCalls = [];
    db.activity = [];
    db.tables.directory_connections = [connection({ status: 'ok' })];
    await syncGoogleWorkspaceNow({ confirmRemovals: true });
    expect(db.syncCalls).toEqual([{ org: ORG, confirmRemovals: false }]);
    expect(db.activity).toEqual([]);
  });

  it('passes a waiting sync and a refusal on in words the page knows', async () => {
    db.tables.directory_connections = [connection()];
    db.syncOutcome = { status: 'paused', removals: 12 };
    await expect(syncGoogleWorkspaceNow()).resolves.toEqual({
      ok: false,
      status: 'paused',
      removals: 12,
    });
    db.syncOutcome = { status: 'failed', error: 'not_authorized' };
    await expect(syncGoogleWorkspaceNow()).resolves.toMatchObject({ code: 'not_authorized' });
    db.syncOutcome = { status: 'failed', error: 'something odd' };
    await expect(syncGoogleWorkspaceNow()).resolves.toMatchObject({ code: 'failed' });
  });
});
