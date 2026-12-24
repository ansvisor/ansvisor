import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Stream to your SIEM's server actions (00681, #3488): only an Admin on a
 * plan with it, only the workspace's own stream, the plan check before each
 * change, the token passed to the API and never read back, and each change
 * written to the activity log.
 */

type Query = { table: string; op: string; filters: string[]; payload?: unknown };
const queries: Query[] = [];
const state = vi.hoisted(() => ({
  profile: { organization_id: 'org1', role: 'admin' } as {
    organization_id: string;
    role: string;
  } | null,
  hasFeature: true,
  stream: null as Record<string, unknown> | null,
  deliveries: [] as Record<string, unknown>[],
}));

const ORG = '44444444-4444-4444-8444-444444444444';
const STREAM = '55555555-5555-4555-8555-555555555555';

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
    if (table === 'log_streams' && q.op === 'select') return { data: state.stream, error: null };
    if (table === 'log_stream_deliveries') return { data: state.deliveries, error: null };
    return { data: null, error: null };
  };
  Object.assign(chain, {
    select: () => chain,
    update: (payload: unknown) => ((q.op = 'update'), (q.payload = payload), chain),
    delete: () => ((q.op = 'delete'), chain),
    eq: filter('eq'),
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
  supabaseAdmin: {
    from: (table: string) => builder(table),
    rpc: vi.fn(async () => ({ data: 3, error: null })),
  },
}));
const assertWritable = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: vi.fn(async () => ({})) }));
vi.mock('@/config/plans', () => ({
  hasFeature: () => state.hasFeature,
  getMinimumPlanForFeature: () => 'enterprise',
}));
const recordActivity = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/lib/activity-log/record', () => ({ recordActivity }));

const fetchMock = vi.fn();
const actions = await import('./log-stream');

const SPLUNK = {
  destination: 'splunk' as const,
  url: 'https://splunk.acme.com:8088',
  options: { index: 'security' },
  sources: ['activity' as const, 'scim' as const],
};

const apiCalls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    path: String(url).replace(/^.*\/api\/internal\/log-streams/, ''),
    body: init?.body ? JSON.parse(init.body as string) : undefined,
    auth: (init?.headers as Record<string, string>)?.Authorization,
  }));

function apiAnswers(answers: Record<string, unknown>) {
  fetchMock.mockReset().mockImplementation(async (url: string) => {
    const path = String(url).replace(/^.*\/api\/internal\/log-streams/, '');
    return { ok: true, status: 200, json: async () => answers[path] ?? { success: true } };
  });
}

beforeEach(() => {
  queries.length = 0;
  state.profile = { organization_id: ORG, role: 'admin' };
  state.hasFeature = true;
  state.stream = null;
  state.deliveries = [];
  assertWritable.mockClear();
  recordActivity.mockClear();
  vi.stubEnv('CRON_SECRET', 'secret');
  vi.stubGlobal('fetch', fetchMock);
  apiAnswers({});
});

describe('who may', () => {
  it('locks it on a plan without the stream, and refuses anyone but an Admin', async () => {
    state.hasFeature = false;
    expect(await actions.getLogStream()).toEqual({
      ok: false,
      failure: 'locked',
      requiredPlan: 'enterprise',
    });
    state.hasFeature = true;
    state.profile = { organization_id: ORG, role: 'manager' };
    expect(await actions.getLogStream()).toEqual({ ok: false, failure: 'forbidden' });
    expect(await actions.saveLogStream({ ...SPLUNK, token: 'hec-token-1234' })).toEqual({
      ok: false,
      failure: 'forbidden',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks the plan before every change', async () => {
    state.stream = { id: STREAM, destination: 'splunk', failures: 0, status: 'streaming' };
    await actions.saveLogStream({ ...SPLUNK, token: 'hec-token-1234' });
    await actions.testLogStream();
    await actions.setLogStreamPaused(true);
    await actions.retryLogStream();
    await actions.removeLogStream();
    expect(assertWritable).toHaveBeenCalledTimes(5);
  });
});

describe('the read', () => {
  it('gives the stream without its token, with what waits and the last day', async () => {
    state.stream = {
      id: STREAM,
      destination: 'splunk',
      url: 'https://splunk.acme.com:8088',
      options: { index: 'security' },
      sources: ['activity', 'scim'],
      status: 'streaming',
      secret_last4: 'a91f',
      secret_set_at: '2026-12-23T11:20:00Z',
      secret_set_by: null,
      failures: 0,
      failing_since: null,
      last_error: null,
      last_error_status: null,
      last_success_at: '2026-12-23T14:05:00Z',
      next_attempt_at: '2026-12-23T14:06:00Z',
      created_at: '2026-12-23T11:20:00Z',
    };
    state.deliveries = [
      {
        at: '2026-12-23T14:05:00Z',
        kind: 'batch',
        events: 12,
        ok: true,
        http_status: 200,
        error: null,
        duration_ms: 284,
      },
      {
        at: '2026-12-23T14:01:00Z',
        kind: 'batch',
        events: 3,
        ok: false,
        http_status: null,
        error: 'weird',
        duration_ms: 15000,
      },
    ];
    const res = await actions.getLogStream();
    if (!res.ok || !res.stream) throw new Error('no stream');
    expect(res.stream).toMatchObject({ tokenLast4: 'a91f', waiting: 3, status: 'streaming' });
    expect(res.stream.deliveries[1].error).toBe('failed');
    expect(res.stream.sent24h).toEqual({ events: 15, batches: 2 });
    expect(JSON.stringify(res)).not.toContain('secret"');
    const read = queries.find((q) => q.table === 'log_streams');
    expect(read?.filters).toContain(`eq:organization_id=${JSON.stringify(ORG)}`);
  });

  it('is empty when nothing is set up', async () => {
    expect(await actions.getLogStream()).toEqual({ ok: true, stream: null });
  });
});

describe('saving', () => {
  it('sends the stream and token to the API for the person’s own workspace, logs it, and starts a pass', async () => {
    apiAnswers({ '/save': { success: true, ok: true, streamId: STREAM, created: true } });
    expect(await actions.saveLogStream({ ...SPLUNK, token: ' hec-token-1234 ' })).toEqual({
      ok: true,
    });
    const calls = apiCalls();
    expect(calls[0]).toEqual({
      path: '/save',
      auth: 'Bearer secret',
      body: {
        organizationId: ORG,
        actorId: 'u1',
        stream: {
          destination: 'splunk',
          url: 'https://splunk.acme.com:8088',
          options: { index: 'security' },
        },
        token: 'hec-token-1234',
        sources: ['activity', 'scim'],
      },
    });
    expect(calls[1]).toMatchObject({ path: '/run', body: { organizationId: ORG } });
    expect(recordActivity).toHaveBeenCalledWith({
      organizationId: ORG,
      actorId: 'u1',
      action: 'stream.created',
      target: { type: 'log_stream', id: STREAM },
      details: { destination: 'splunk', sources: ['activity', 'scim'] },
    });
    expect(JSON.stringify(recordActivity.mock.calls)).not.toContain('hec-token');
  });

  it('refuses a non-https address and bad names before calling the API', async () => {
    const bad = await actions.saveLogStream({ ...SPLUNK, url: 'http://splunk.acme.com' });
    expect(bad).toEqual({ ok: false, invalid: ['url'] });
    expect(
      await actions.saveLogStream({
        destination: 'https',
        url: 'https://siem.example',
        options: { headerName: 'bad header' },
        sources: ['activity'],
      }),
    ).toEqual({ ok: false, invalid: ['headerName'] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends Datadog only its site, and gives the API’s refusal back', async () => {
    apiAnswers({ '/save': { success: true, ok: false, error: 'token_required' } });
    expect(
      await actions.saveLogStream({
        destination: 'datadog',
        url: 'https://ignored.example',
        options: { site: 'datadoghq.eu', index: 'x' },
        sources: ['scim'],
      }),
    ).toEqual({ ok: false, error: 'token_required' });
    expect(apiCalls()[0].body.stream).toEqual({
      destination: 'datadog',
      options: { site: 'datadoghq.eu' },
    });
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe('a test event', () => {
  it('tries the stream as typed, and reads the API’s answer', async () => {
    apiAnswers({
      '/test': { success: true, ok: false, status: 401, error: 'unauthorized', ms: 80 },
    });
    expect(await actions.testLogStream({ ...SPLUNK, token: 'typed-token-1' })).toEqual({
      ok: false,
      error: 'unauthorized',
      status: 401,
    });
    expect(apiCalls()[0].body).toMatchObject({ organizationId: ORG, token: 'typed-token-1' });
  });

  it('tries the saved stream without input', async () => {
    apiAnswers({ '/test': { success: true, ok: true, status: 200, error: null, ms: 312 } });
    expect(await actions.testLogStream()).toEqual({ ok: true, status: 200, ms: 312 });
    expect(apiCalls()[0].body).toEqual({ organizationId: ORG });
  });
});

describe('pause, retry, remove', () => {
  beforeEach(() => {
    state.stream = { id: STREAM, destination: 'elastic', failures: 2, status: 'retrying' };
  });

  it('pauses and resumes the workspace’s own row, logging each', async () => {
    await actions.setLogStreamPaused(true);
    let update = queries.find((q) => q.table === 'log_streams' && q.op === 'update');
    expect(update?.payload).toMatchObject({ status: 'paused' });
    expect(update?.filters).toEqual([
      `eq:id=${JSON.stringify(STREAM)}`,
      `eq:organization_id=${JSON.stringify(ORG)}`,
    ]);
    queries.length = 0;
    await actions.setLogStreamPaused(false);
    update = queries.find((q) => q.table === 'log_streams' && q.op === 'update');
    expect(update?.payload).toMatchObject({ status: 'retrying' });
    expect(
      recordActivity.mock.calls.map((c) => (c as unknown as [{ action: string }])[0].action),
    ).toEqual(['stream.paused', 'stream.resumed']);
  });

  it('tries again now', async () => {
    expect(await actions.retryLogStream()).toEqual({ ok: true });
    expect(apiCalls()).toEqual([expect.objectContaining({ path: '/run' })]);
  });

  it('removes the stream and logs it', async () => {
    expect(await actions.removeLogStream()).toEqual({ ok: true });
    const del = queries.find((q) => q.op === 'delete');
    expect(del?.filters).toContain(`eq:organization_id=${JSON.stringify(ORG)}`);
    expect(recordActivity).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'stream.removed' }),
    );
  });
});
