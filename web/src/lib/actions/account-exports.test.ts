import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Account exports' server actions (00642): only an Admin, only the
 * workspace's own brands, the workspace's limits, cancel and try again, the
 * signed download link and the activity log.
 */

type Query = {
  table: string;
  client: 'user' | 'admin';
  op: string;
  filters: string[];
  payload?: unknown;
  head?: boolean;
};
const queries: Query[] = [];
const state = vi.hoisted(() => ({
  profile: { organization_id: 'org1', role: 'admin' } as {
    organization_id: string;
    role: string;
  } | null,
  brands: [
    { id: 'b1', name: 'Acme' },
    { id: 'b2', name: 'Acme Tea' },
  ],
  exportRow: null as Record<string, unknown> | null,
  open: 0,
  recent: 0,
  answers: 1000,
}));

const B1 = '11111111-1111-4111-8111-111111111111';
const B2 = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const ID = '44444444-4444-4444-8444-444444444444';

function builder(client: 'user' | 'admin', table: string) {
  const q: Query = { table, client, op: 'select', filters: [] };
  queries.push(q);
  const chain: Record<string, unknown> = {};
  const filter = (name: string) => (col: string, value?: unknown) => {
    q.filters.push(`${name}:${col}=${JSON.stringify(value)}`);
    return chain;
  };
  const result = () => {
    if (q.head && table === 'prompt_results') return { count: state.answers, error: null };
    if (q.head) {
      const open = q.filters.some((f) => f.startsWith('in:status'));
      return { count: open ? state.open : state.recent, error: null };
    }
    if (table === 'profiles' && q.client === 'user') return { data: state.profile, error: null };
    if (table === 'profiles') return { data: [{ id: 'u1', full_name: 'Ada' }], error: null };
    if (table === 'brands') {
      // The workspace's own brands among those asked for (the query's in: filter).
      const asked = q.filters.find((f) => f.startsWith('in:id='));
      const ids = asked ? (JSON.parse(asked.slice('in:id='.length)) as string[]) : null;
      return {
        data: state.brands.filter((b) => !ids || ids.includes(b.id)),
        error: null,
      };
    }
    if (table === 'account_exports' && q.op === 'insert')
      return {
        data: {
          ...(q.payload as object),
          id: ID,
          status: 'queued',
          sections_done: 0,
          sections_total: null,
          row_count: 0,
          byte_size: 0,
          error: null,
          created_at: '2026-12-17T10:00:00Z',
          ready_at: null,
          expires_at: null,
        },
        error: null,
      };
    if (table === 'account_exports' && q.op === 'select' && q.client === 'user')
      return { data: state.exportRow ? [state.exportRow] : [], error: null };
    return { data: null, error: null };
  };
  Object.assign(chain, {
    select: (_cols: string, opts?: { head?: boolean }) => {
      if (opts?.head) q.head = true;
      return chain;
    },
    insert: (payload: unknown) => ((q.op = 'insert'), (q.payload = payload), chain),
    update: (payload: unknown) => ((q.op = 'update'), (q.payload = payload), chain),
    eq: filter('eq'),
    neq: filter('neq'),
    in: filter('in'),
    gte: filter('gte'),
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => {
      const r = result() as { data: unknown };
      return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data };
    },
    single: async () => result(),
    then: (resolve: (v: unknown) => void) => resolve(result()),
  });
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'ada@example.com' } } }) },
    from: (table: string) => builder('user', table),
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: (table: string) => builder('admin', table) },
}));
const recordActivity = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/lib/activity-log/record', () => ({ recordActivity }));

const actions = await import('./account-exports');

const readyRow = (over: Record<string, unknown> = {}) => ({
  id: ID,
  organization_id: 'org1',
  requested_by: 'u1',
  scope: 'brands',
  brand_ids: [B1],
  format: 'csv',
  status: 'ready',
  sections_done: 30,
  sections_total: 30,
  row_count: 1200,
  byte_size: 5_000_000,
  error: null,
  created_at: '2026-12-17T10:00:00Z',
  ready_at: '2026-12-17T10:20:00Z',
  expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  ...over,
});

beforeEach(() => {
  queries.length = 0;
  recordActivity.mockClear();
  state.profile = { organization_id: 'org1', role: 'admin' };
  state.brands = [
    { id: B1, name: 'Acme' },
    { id: B2, name: 'Acme Tea' },
  ];
  state.exportRow = null;
  state.open = 0;
  state.recent = 0;
  state.answers = 1000;
  vi.stubEnv('CRON_SECRET', 'secret');
});

const insert = () => queries.find((q) => q.op === 'insert');
const update = () => queries.find((q) => q.op === 'update');

describe('startAccountExport', () => {
  it('queues a whole-workspace export and logs it', async () => {
    const res = await actions.startAccountExport({ scope: 'workspace' });
    expect(res).toMatchObject({
      ok: true,
      export: { id: ID, status: 'queued', requestedBy: 'Ada' },
    });
    expect(insert()).toMatchObject({
      client: 'admin',
      payload: {
        organization_id: 'org1',
        requested_by: 'u1',
        scope: 'workspace',
        brand_ids: [],
        format: 'csv',
      },
    });
    expect(recordActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org1',
        actorId: 'u1',
        action: 'data.export_started',
        details: { scope: 'workspace', brands: 'all', format: 'csv' },
      }),
    );
  });

  it('keeps the brands to the workspace’s own: another workspace’s id is dropped', async () => {
    const res = await actions.startAccountExport({ scope: 'brands', brandIds: [B1, OTHER] });
    expect(res.ok).toBe(true);
    const brandRead = queries.find((q) => q.table === 'brands');
    expect(brandRead?.filters).toContain('eq:organization_id="org1"');
    expect(insert()?.payload).toMatchObject({ scope: 'brands', brand_ids: [B1] });
  });

  it('refuses when none of the brands is the workspace’s, or none is picked', async () => {
    expect(await actions.startAccountExport({ scope: 'brands', brandIds: [OTHER] })).toEqual({
      ok: false,
      failure: 'not_found',
    });
    expect(await actions.startAccountExport({ scope: 'brands', brandIds: [] })).toEqual({
      ok: false,
      failure: 'no_brands',
    });
    expect(insert()).toBeUndefined();
  });

  it('is for Admins only', async () => {
    state.profile = { organization_id: 'org1', role: 'manager' };
    expect(await actions.startAccountExport({ scope: 'workspace' })).toEqual({
      ok: false,
      failure: 'forbidden',
    });
    expect(insert()).toBeUndefined();
  });

  it('keeps to one at a time, three in seven days, and 4 GB', async () => {
    state.open = 1;
    expect(await actions.startAccountExport({ scope: 'workspace' })).toEqual({
      ok: false,
      failure: 'busy',
    });
    state.open = 0;
    state.recent = 3;
    expect(await actions.startAccountExport({ scope: 'workspace' })).toEqual({
      ok: false,
      failure: 'weekly',
    });
    state.recent = 0;
    state.answers = 5_000_000;
    expect(await actions.startAccountExport({ scope: 'workspace' })).toEqual({
      ok: false,
      failure: 'too_large',
    });
    expect(insert()).toBeUndefined();
  });
});

describe('estimateAccountExport', () => {
  it('counts the brands’ answers and gives the person’s own address', async () => {
    const res = await actions.estimateAccountExport({ scope: 'workspace' });
    expect(res).toMatchObject({ ok: true, brands: 2, answers: 1000, email: 'ada@example.com' });
  });
});

describe('cancel and try again', () => {
  it('cancels a queued or running export, nothing else', async () => {
    state.exportRow = readyRow({ status: 'running' });
    expect(await actions.cancelAccountExport(ID)).toEqual({ ok: true });
    expect(update()).toMatchObject({ client: 'admin', payload: { status: 'cancelled' } });
    expect(update()?.filters).toContain('eq:organization_id="org1"');

    queries.length = 0;
    state.exportRow = readyRow();
    expect(await actions.cancelAccountExport(ID)).toEqual({ ok: false, failure: 'failed' });
    expect(update()).toBeUndefined();
  });

  it('goes on from where a failed one stopped, and starts an expired or too-large one over', async () => {
    state.exportRow = readyRow({ status: 'failed', error: 'error', sections_done: 12 });
    expect(await actions.retryAccountExport(ID)).toEqual({ ok: true });
    expect(update()?.payload).toEqual({ status: 'queued', error: null, heartbeat_at: null });

    queries.length = 0;
    state.exportRow = readyRow({ status: 'expired' });
    expect(await actions.retryAccountExport(ID)).toEqual({ ok: true });
    expect(update()?.payload).toMatchObject({ status: 'queued', sections_done: 0, row_count: 0 });
  });

  it('reads nothing for a person who isn’t an Admin', async () => {
    state.profile = { organization_id: 'org1', role: 'analyst' };
    state.exportRow = readyRow({ status: 'queued' });
    expect(await actions.cancelAccountExport(ID)).toEqual({ ok: false, failure: 'not_found' });
    expect(await actions.cancelAccountExport('nope')).toEqual({ ok: false, failure: 'not_found' });
  });
});

describe('accountExportDownloadUrl', () => {
  it('signs a ten-minute link for this Admin, as the API checks it, and logs the download', async () => {
    state.exportRow = readyRow();
    const res = await actions.accountExportDownloadUrl(ID);
    expect(res.ok).toBe(true);
    const url = new URL((res as { url: string }).url, 'http://localhost');
    expect(url.pathname.endsWith(`/api/account-exports/${ID}/download`)).toBe(true);
    expect(url.searchParams.get('u')).toBe('u1');
    const expires = url.searchParams.get('expires')!;
    expect(Number(expires) - Date.now() / 1000).toBeGreaterThan(590);
    expect(url.searchParams.get('signature')).toBe(
      createHmac('sha256', 'secret').update(`account-export:${ID}:u1:${expires}`).digest('hex'),
    );
    expect(recordActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'data.export_downloaded',
        details: { scope: 'brands', brands: 1 },
      }),
    );
  });

  it('gives no link for one not ready or past its time', async () => {
    state.exportRow = readyRow({ status: 'running' });
    expect(await actions.accountExportDownloadUrl(ID)).toEqual({ ok: false, failure: 'not_found' });
    state.exportRow = readyRow({ expires_at: '2026-01-01T00:00:00Z' });
    expect(await actions.accountExportDownloadUrl(ID)).toEqual({ ok: false, failure: 'not_found' });
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe('listAccountExports', () => {
  it('lists the workspace’s exports with their brands’ names', async () => {
    state.exportRow = readyRow();
    const res = await actions.listAccountExports();
    expect(res).toMatchObject({
      ok: true,
      exports: [{ id: ID, scope: 'brands', brands: ['Acme'], status: 'ready', requestedBy: 'Ada' }],
    });
  });
});
