import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Data warehouse export's server actions (00645): only an Admin on a plan
 * with it, only the workspace's own brands and connection, the plan check
 * before each change, and the API's routes with CRON_SECRET.
 */

type Query = { table: string; op: string; filters: string[]; payload?: unknown };
const queries: Query[] = [];
const state = vi.hoisted(() => ({
  profile: { organization_id: 'org1', role: 'admin' } as {
    organization_id: string;
    role: string;
  } | null,
  hasFeature: true,
  brands: [] as { id: string; name: string; slug: string }[],
  exportRow: null as Record<string, unknown> | null,
  files: [] as Record<string, unknown>[],
}));

const B1 = '11111111-1111-4111-8111-111111111111';
const B2 = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const ORG = '44444444-4444-4444-8444-444444444444';

function builder(table: string) {
  const q: Query = { table, op: 'select', filters: [] };
  queries.push(q);
  const chain: Record<string, unknown> = {};
  const filter = (name: string) => (col: string, value?: unknown) => {
    q.filters.push(`${name}:${col}=${JSON.stringify(value)}`);
    return chain;
  };
  const result = () => {
    if (table === 'profiles') return { data: state.profile, error: null };
    if (table === 'brands') return { data: state.brands, error: null };
    if (table === 'warehouse_exports' && q.op === 'select')
      return { data: state.exportRow, error: null };
    if (table === 'warehouse_export_files' && q.op === 'select')
      return { data: state.files, error: null };
    if (table === 'warehouse_exports' && state.exportRow && q.op !== 'insert')
      return { data: [state.exportRow], error: null };
    return { data: null, error: null };
  };
  Object.assign(chain, {
    select: () => chain,
    insert: (payload: unknown) => ((q.op = 'insert'), (q.payload = payload), chain),
    update: (payload: unknown) => ((q.op = 'update'), (q.payload = payload), chain),
    upsert: (payload: unknown) => ((q.op = 'upsert'), (q.payload = payload), chain),
    delete: () => ((q.op = 'delete'), chain),
    eq: filter('eq'),
    in: filter('in'),
    gte: filter('gte'),
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => result(),
    then: (resolve: (v: unknown) => void) => resolve(result()),
  });
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => builder(table),
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: (table: string) => builder(table) },
}));
const assertWritable = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: vi.fn(async () => ({})) }));
vi.mock('@/config/plans', () => ({
  hasFeature: () => state.hasFeature,
  getMinimumPlanForFeature: () => 'enterprise',
}));

const recordActivity = vi.hoisted(() => vi.fn(async (_: Record<string, unknown>) => true));
vi.mock('@/lib/activity-log/record', async (original) => ({
  ...(await original<typeof import('@/lib/activity-log/record')>()),
  recordActivity,
}));
const logged = () => recordActivity.mock.calls.map(([entry]) => [entry.action, entry.details]);

const fetchMock = vi.fn();
const actions = await import('./warehouse-export');

const S3 = {
  provider: 's3' as const,
  bucket: 'acme-analytics',
  prefix: '/ansvisor/',
  region: 'eu-west-1',
  roleArn: 'arn:aws:iam::555000111222:role/ansvisor-export',
};

const BQ = {
  provider: 'bigquery' as const,
  project: 'acme-data',
  dataset: 'ansvisor',
};

const apiCalls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    path: String(url).replace(/^.*\/api\/internal\/warehouse-exports/, ''),
    body: init?.body ? JSON.parse(init.body as string) : undefined,
    auth: (init?.headers as Record<string, string>)?.Authorization,
  }));

beforeEach(() => {
  queries.length = 0;
  state.profile = { organization_id: ORG, role: 'admin' };
  state.hasFeature = true;
  state.brands = [
    { id: B1, name: 'Acme', slug: 'acme' },
    { id: B2, name: 'Acme Tea', slug: 'acme-tea' },
  ];
  state.exportRow = null;
  state.files = [];
  assertWritable.mockClear();
  vi.stubEnv('CRON_SECRET', 'secret');
  fetchMock.mockReset().mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url.endsWith('/identity')
        ? { awsAccountId: '123456789012', gcsServiceAccount: 'sa@x.iam.gserviceaccount.com' }
        : url.endsWith('/test')
          ? { ok: true, url: 's3://acme-analytics/ansvisor/_ansvisor_test/x.json' }
          : { success: true },
  }));
  vi.stubGlobal('fetch', fetchMock);
});

describe('who may use it', () => {
  it('is locked on a plan without it, with the plan that has it', async () => {
    state.hasFeature = false;
    expect(await actions.getWarehouseExport()).toEqual({
      ok: false,
      failure: 'locked',
      requiredPlan: 'enterprise',
    });
  });

  it('is for Admins only', async () => {
    state.profile = { organization_id: ORG, role: 'member' };
    expect(await actions.getWarehouseExport()).toEqual({ ok: false, failure: 'forbidden' });
    expect(await actions.saveWarehouseExport({ ...S3, brandIds: null })).toEqual({
      ok: false,
      failure: 'forbidden',
    });
    expect(queries.some((q) => q.op !== 'select')).toBe(false);
  });

  it('checks the plan before every change', async () => {
    state.exportRow = { id: 'e1', provider: 's3', brand_ids: null };
    await actions.saveWarehouseExport({ ...S3, brandIds: null });
    await actions.setWarehouseExportPaused(true);
    await actions.retryWarehouseExport();
    await actions.disconnectWarehouseExport();
    await actions.testWarehouseExport(S3);
    await actions.writeWarehouseExportDay({
      day: new Date().toISOString().slice(0, 10),
      brandId: null,
    });
    expect(assertWritable).toHaveBeenCalledTimes(6);
  });
});

describe('getWarehouseExport', () => {
  it('reads the workspace’s own connection, brands and who to give access to', async () => {
    const res = await actions.getWarehouseExport();
    expect(res).toMatchObject({
      ok: true,
      view: {
        organizationId: ORG,
        externalId: `ansvisor-${ORG}`,
        awsAccountId: '123456789012',
        connection: null,
        files: [],
      },
    });
    const exp = queries.find((q) => q.table === 'warehouse_exports')!;
    expect(exp.filters).toContain(`eq:organization_id="${ORG}"`);
    expect(apiCalls()[0]).toMatchObject({ path: '/identity', auth: 'Bearer secret' });
  });
});

describe('testWarehouseExport', () => {
  it('writes a test file to the bucket as typed, for the workspace', async () => {
    expect(await actions.testWarehouseExport(S3)).toEqual({
      ok: true,
      url: 's3://acme-analytics/ansvisor/_ansvisor_test/x.json',
    });
    expect(apiCalls()[0]).toEqual({
      path: '/test',
      auth: 'Bearer secret',
      body: {
        organizationId: ORG,
        connection: { ...S3, prefix: 'ansvisor' },
      },
    });
  });

  it('on BigQuery, sends the project and dataset to be checked, no bucket', async () => {
    await actions.testWarehouseExport(BQ);
    expect(apiCalls()[0].body).toEqual({
      organizationId: ORG,
      connection: { provider: 'bigquery', project: 'acme-data', dataset: 'ansvisor' },
    });
    expect(await actions.testWarehouseExport({ ...BQ, dataset: 'my-set' })).toEqual({
      ok: false,
      error: 'dataset',
    });
  });

  it('refuses a field that isn’t right before calling', async () => {
    expect(await actions.testWarehouseExport({ ...S3, roleArn: 'nope' })).toEqual({
      ok: false,
      error: 'role_arn',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says why the bucket refused', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: false, error: 'role_denied' }),
    });
    expect(await actions.testWarehouseExport(S3)).toEqual({ ok: false, error: 'role_denied' });
  });
});

describe('saveWarehouseExport', () => {
  it('connects with 30 days of history and starts a pass', async () => {
    expect(await actions.saveWarehouseExport({ ...S3, brandIds: null, backfill: true })).toEqual({
      ok: true,
    });
    const insert = queries.find((q) => q.table === 'warehouse_exports' && q.op === 'insert')!;
    const row = insert.payload as Record<string, unknown>;
    expect(row).toMatchObject({
      organization_id: ORG,
      provider: 's3',
      bucket: 'acme-analytics',
      prefix: 'ansvisor',
      format: 'ndjson',
      brand_ids: null,
      created_by: 'u1',
    });
    const start = Date.parse(`${row.start_day}T00:00:00Z`);
    expect(Math.round((Date.now() - start) / 86_400_000)).toBeGreaterThanOrEqual(30);
    expect(apiCalls().map((c) => c.path)).toEqual(['/run']);
  });

  it('connects a BigQuery dataset: no bucket, the project and dataset kept', async () => {
    await actions.saveWarehouseExport({ ...BQ, format: 'csv', brandIds: null });
    const insert = queries.find((q) => q.table === 'warehouse_exports' && q.op === 'insert')!;
    expect(insert.payload).toMatchObject({
      provider: 'bigquery',
      bucket: null,
      prefix: '',
      bq_project: 'acme-data',
      bq_dataset: 'ansvisor',
      format: 'ndjson',
      region: null,
      role_arn: null,
    });
  });

  it('keeps picked brands to the workspace’s own', async () => {
    await actions.saveWarehouseExport({ ...S3, brandIds: [B1, OTHER] });
    const insert = queries.find((q) => q.op === 'insert')!;
    expect((insert.payload as { brand_ids: string[] }).brand_ids).toEqual([B1]);
  });

  it('changes the saved connection, never another workspace’s', async () => {
    state.exportRow = { id: 'e1', status: 'failed' };
    await actions.saveWarehouseExport({ ...S3, provider: 'gcs', brandIds: null });
    const update = queries.find((q) => q.table === 'warehouse_exports' && q.op === 'update')!;
    expect(update.filters).toContain(`eq:organization_id="${ORG}"`);
    expect(update.payload).toMatchObject({
      provider: 'gcs',
      region: null,
      role_arn: null,
      status: 'active',
      last_error: null,
    });
  });
});

describe('writeWarehouseExportDay', () => {
  const today = new Date().toISOString().slice(0, 10);

  it('queues the day for the export’s brands', async () => {
    state.exportRow = { id: 'e1', provider: 's3', brand_ids: [B2] };
    const res = await actions.writeWarehouseExportDay({ day: today, brandId: null });
    expect(res).toEqual({ ok: true, queued: 1 });
    const upsert = queries.find((q) => q.op === 'upsert')!;
    expect(upsert.payload).toEqual([
      expect.objectContaining({ export_id: 'e1', brand_id: B2, day: today, status: 'queued' }),
    ]);
  });

  it('refuses a brand outside the workspace, and a day out of range', async () => {
    state.exportRow = { id: 'e1', provider: 's3', brand_ids: null };
    expect(await actions.writeWarehouseExportDay({ day: today, brandId: OTHER })).toEqual({
      ok: false,
      error: 'no_brands',
    });
    expect(await actions.writeWarehouseExportDay({ day: '2020-01-01', brandId: null })).toEqual({
      ok: false,
      error: 'range',
    });
    expect(queries.some((q) => q.op === 'upsert')).toBe(false);
  });

  it('won’t ask GCS to replace a file that’s there', async () => {
    state.exportRow = { id: 'e1', provider: 'gcs', brand_ids: null };
    state.files = [{ brand_id: B1, status: 'written' }];
    expect(await actions.writeWarehouseExportDay({ day: today, brandId: B1 })).toEqual({
      ok: false,
      error: 'gcs_replace',
    });
  });

  it('writes a written S3 day whole again, and leaves a failed one its files', async () => {
    state.exportRow = { id: 'e1', provider: 's3', brand_ids: null };
    state.files = [
      { brand_id: B1, status: 'written' },
      { brand_id: B2, status: 'failed' },
    ];
    await actions.writeWarehouseExportDay({ day: today, brandId: null });
    const [again, rest] = queries.filter((q) => q.op === 'upsert');
    expect(again.payload).toEqual([expect.objectContaining({ brand_id: B1, written_keys: [] })]);
    expect((rest.payload as Record<string, unknown>[])[0]).not.toHaveProperty('written_keys');
  });

  it('loads a BigQuery day again in place: the tables it loaded stay known', async () => {
    state.exportRow = { id: 'e1', provider: 'bigquery', brand_ids: null };
    state.files = [{ brand_id: B1, status: 'written' }];
    expect(await actions.writeWarehouseExportDay({ day: today, brandId: B1 })).toEqual({
      ok: true,
      queued: 1,
    });
    const upserts = queries.filter((q) => q.op === 'upsert');
    expect(upserts).toHaveLength(1);
    expect((upserts[0].payload as Record<string, unknown>[])[0]).not.toHaveProperty('written_keys');
  });
});

describe('the activity log (#3891)', () => {
  it('has the export connected, paused, resumed and disconnected, without its access', async () => {
    recordActivity.mockClear();
    state.exportRow = null;
    await actions.saveWarehouseExport({ ...S3, brandIds: null });
    state.exportRow = { id: 'e1', provider: 's3', status: 'active' };
    await actions.setWarehouseExportPaused(true);
    await actions.setWarehouseExportPaused(false);
    await actions.disconnectWarehouseExport();
    expect(logged()).toEqual([
      ['integration.connected', { provider: 's3', name: 'acme-analytics' }],
      ['integration.paused', { provider: 's3', name: undefined }],
      ['integration.resumed', { provider: 's3', name: undefined }],
      ['integration.disconnected', { provider: 's3', name: undefined }],
    ]);
    expect(JSON.stringify(recordActivity.mock.calls)).not.toContain('arn:aws');
  });
});
