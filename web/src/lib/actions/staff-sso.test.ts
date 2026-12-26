// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A workspace's company sign-in, the staff's actions (00639): staff only,
 * an SSO plan only, a domain in one workspace only, the provider added to
 * Supabase and tied to the workspace, nothing half made when a write fails,
 * and one log row each. Supabase and its Management API are stand-ins.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_CONNECTION = '99999999-9999-4999-8999-999999999999';
const BRAND = '33333333-3333-4333-8333-333333333333';
const PROVIDER = '44444444-4444-4444-8444-444444444444';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  sso: true,
  tables: {} as Record<string, Record<string, unknown>[]>,
  failInsert: null as string | null,
  inserts: [] as { table: string; payload: unknown }[],
  deletes: [] as { table: string; filters: [string, unknown][] }[],
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ limits: { features: state.sso ? ['sso_saml'] : [] } }),
}));
vi.mock('@/lib/sso-management', () => ({
  createSamlProvider: state.create,
  updateSamlProvider: state.update,
  deleteSamlProvider: state.remove,
}));

function from(table: string) {
  const filters: [string, unknown, 'eq' | 'in'][] = [];
  let mode: 'select' | 'delete' | 'update' = 'select';
  let payload: Row | null = null;
  const rows = () =>
    (state.tables[table] ?? []).filter((row) =>
      filters.every(([column, value, op]) =>
        op === 'in' ? (value as unknown[]).includes(row[column]) : row[column] === value,
      ),
    );
  const result = () => {
    if (mode === 'delete') {
      state.deletes.push({ table, filters: filters.map(([c, v]) => [c, v]) });
      const gone = new Set(rows());
      state.tables[table] = (state.tables[table] ?? []).filter((row) => !gone.has(row));
      return { data: null, error: null };
    }
    if (mode === 'update') {
      for (const row of rows()) Object.assign(row, payload);
      return { data: null, error: null };
    }
    return { data: rows(), error: null };
  };
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => (filters.push([column, value, 'eq']), builder),
    in: (column: string, value: unknown[]) => (filters.push([column, value, 'in']), builder),
    delete: () => ((mode = 'delete'), builder),
    update: (next: Row) => ((mode = 'update'), (payload = next), builder),
    insert: (next: Row | Row[]) => {
      state.inserts.push({ table, payload: next });
      const error = state.failInsert === table ? { message: `${table} insert failed` } : null;
      const list = Array.isArray(next) ? next : [next];
      const made = list.map((row) => ({ id: `${table}-${state.inserts.length}`, ...row }));
      if (!error) state.tables[table] = [...(state.tables[table] ?? []), ...made];
      const done = { data: made[0] ?? null, error };
      return {
        select: () => ({ single: async () => done }),
        then: (resolve: (value: unknown) => unknown) => resolve(done),
      };
    },
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown) => resolve(result()),
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));
const recordActivity = vi.hoisted(() => vi.fn(async (_: Record<string, unknown>) => true));
vi.mock('@/lib/activity-log/record', async (original) => ({
  ...(await original<typeof import('@/lib/activity-log/record')>()),
  recordActivity,
}));

const { saveSsoConnection, removeSsoConnection } = await import('./staff-sso');

const STAFF = { email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
const INPUT = {
  metadata: 'https://sirket.okta.com/app/1/sso/saml/metadata',
  domains: 'sirket.com, sirket.com.tr',
  defaultRole: 'analyst',
  brandScope: 'all',
  brandIds: [],
};

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  state.user = STAFF;
  state.sso = true;
  state.failInsert = null;
  state.inserts = [];
  state.deletes = [];
  state.tables = {
    organizations: [{ id: ORG }],
    brands: [{ id: BRAND, organization_id: ORG, is_demo: false }],
    sso_connections: [],
    sso_domains: [],
    staff_account_changes: [],
  };
  state.create.mockReset().mockResolvedValue({ ok: true, value: { id: PROVIDER } });
  state.update.mockReset().mockResolvedValue({ ok: true, value: null });
  state.remove.mockReset().mockResolvedValue({ ok: true, value: null });
});

describe('saveSsoConnection', () => {
  it('is there for staff only', async () => {
    state.user = { email: 'someone@customer.example', email_confirmed_at: '2026-01-01' };
    await expect(saveSsoConnection(ORG, INPUT)).rejects.toThrow('Not found');
    expect(state.create).not.toHaveBeenCalled();
  });

  it('adds the provider, ties it and its domains to the workspace, and logs it', async () => {
    expect(await saveSsoConnection(ORG, INPUT)).toEqual({ ok: true });
    expect(state.create).toHaveBeenCalledWith({
      domains: ['sirket.com', 'sirket.com.tr'],
      metadataUrl: 'https://sirket.okta.com/app/1/sso/saml/metadata',
    });
    expect(state.tables.sso_connections).toMatchObject([
      { organization_id: ORG, provider_id: PROVIDER, default_role: 'analyst', brand_scope: 'all' },
    ]);
    expect(state.tables.sso_domains.map((row) => row.domain)).toEqual([
      'sirket.com',
      'sirket.com.tr',
    ]);
    expect(state.tables.staff_account_changes).toMatchObject([
      { organization_id: ORG, staff_email: 'staff@ansvisor.example', action: 'sso_connected' },
    ]);
  });

  it('refuses a plan without SSO, a public or taken domain, and missing metadata', async () => {
    state.sso = false;
    expect(await saveSsoConnection(ORG, INPUT)).toEqual({ ok: false, reason: 'plan' });
    state.sso = true;

    expect(await saveSsoConnection(ORG, { ...INPUT, domains: 'gmail.com' })).toMatchObject({
      ok: false,
      reason: 'domains_public',
      domain: 'gmail.com',
    });

    state.tables.sso_domains = [{ domain: 'sirket.com', connection_id: OTHER_CONNECTION }];
    expect(await saveSsoConnection(ORG, INPUT)).toMatchObject({
      ok: false,
      reason: 'domain_taken',
      domain: 'sirket.com',
    });
    state.tables.sso_domains = [];

    expect(await saveSsoConnection(ORG, { ...INPUT, metadata: '' })).toEqual({
      ok: false,
      reason: 'metadata',
    });
    expect(state.create).not.toHaveBeenCalled();
  });

  it('takes only this workspace’s brands for new people', async () => {
    const other = '55555555-5555-4555-8555-555555555555';
    expect(
      await saveSsoConnection(ORG, { ...INPUT, brandScope: 'selected', brandIds: [other] }),
    ).toEqual({ ok: false, reason: 'brands' });
    expect(
      await saveSsoConnection(ORG, { ...INPUT, brandScope: 'selected', brandIds: [BRAND] }),
    ).toEqual({ ok: true });
    expect(state.tables.sso_connections[0]).toMatchObject({
      brand_scope: 'selected',
      brand_ids: [BRAND],
    });
  });

  it('leaves nothing half made when a write fails', async () => {
    state.failInsert = 'sso_domains';
    await expect(saveSsoConnection(ORG, INPUT)).rejects.toThrow('sso_domains insert failed');
    expect(state.tables.sso_connections).toEqual([]);
    expect(state.remove).toHaveBeenCalledWith(PROVIDER);
  });

  it('says what Supabase refused, and writes nothing', async () => {
    state.create.mockResolvedValue({ ok: false, reason: 'rejected', message: 'bad metadata' });
    expect(await saveSsoConnection(ORG, INPUT)).toEqual({
      ok: false,
      reason: 'rejected',
      message: 'bad metadata',
    });
    expect(state.tables.sso_connections).toEqual([]);
  });

  it('changes domains and settings of a connection, keeping its metadata when none is pasted', async () => {
    await saveSsoConnection(ORG, INPUT);
    state.tables.sso_connections[0].sso_domains = state.tables.sso_domains.map((row) => ({
      domain: row.domain,
    }));
    expect(
      await saveSsoConnection(ORG, {
        ...INPUT,
        metadata: '',
        domains: 'sirket.com',
        defaultRole: 'manager',
      }),
    ).toEqual({ ok: true });
    expect(state.update).toHaveBeenCalledWith(PROVIDER, { domains: ['sirket.com'] });
    expect(state.tables.sso_connections[0]).toMatchObject({ default_role: 'manager' });
    expect(state.tables.sso_domains.map((row) => row.domain)).toEqual(['sirket.com']);
    expect(state.tables.staff_account_changes.at(-1)).toMatchObject({ action: 'sso_changed' });
  });
});

describe('removeSsoConnection', () => {
  it('takes the provider out of Supabase and the workspace, and logs it', async () => {
    await saveSsoConnection(ORG, INPUT);
    state.tables.sso_connections[0].sso_domains = [{ domain: 'sirket.com' }];
    expect(await removeSsoConnection(ORG)).toEqual({ ok: true });
    expect(state.remove).toHaveBeenCalledWith(PROVIDER);
    expect(state.tables.sso_connections).toEqual([]);
    expect(state.tables.staff_account_changes.at(-1)).toMatchObject({
      action: 'sso_disconnected',
    });
    // The workspace's own log says Ansvisor did it, without the staff member (#3891).
    expect(recordActivity).toHaveBeenLastCalledWith(
      expect.objectContaining({
        actorId: null,
        action: 'security.sso_disconnected',
        details: expect.objectContaining({ byAnsvisor: true }),
      }),
    );
    expect(JSON.stringify(recordActivity.mock.calls).toLowerCase()).not.toContain('staff@');
  });

  it('says there is nothing to remove', async () => {
    expect(await removeSsoConnection(ORG)).toEqual({ ok: false, reason: 'not_found' });
  });
});
