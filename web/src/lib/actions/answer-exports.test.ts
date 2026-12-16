import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Answer exports' server actions (00633): who may start one, the
 * workspace's limits, cancel and try again, and the signed download link.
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
  brand: { id: 'b1', organization_id: 'org1' } as { id: string; organization_id: string } | null,
  exportRow: null as Record<string, unknown> | null,
  open: 0,
  today: 0,
  plan: 'growth',
}));

function builder(client: 'user' | 'admin', table: string) {
  const q: Query = { table, client, op: 'select', filters: [] };
  queries.push(q);
  const chain: Record<string, unknown> = {};
  const filter = (name: string) => (col: string, value?: unknown) => {
    q.filters.push(`${name}:${col}=${JSON.stringify(value)}`);
    return chain;
  };
  const result = () => {
    if (q.head) {
      const open = q.filters.some((f) => f.startsWith('in:status'));
      return { count: open ? state.open : state.today, error: null };
    }
    if (table === 'brands') return { data: state.brand, error: null };
    if (table === 'answer_exports' && q.op === 'insert')
      return {
        data: {
          ...(q.payload as object),
          id: 'e-new',
          status: 'queued',
          days_done: 0,
          days_total: 30,
          row_count: 0,
          byte_size: 0,
          error: null,
          created_at: '2026-12-15T10:00:00Z',
          ready_at: null,
          expires_at: null,
        },
        error: null,
      };
    if (table === 'answer_exports') return { data: state.exportRow, error: null };
    if (table === 'profiles') return { data: [{ id: 'u1', full_name: 'Ada' }], error: null };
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
    in: filter('in'),
    gte: filter('gte'),
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => result(),
    single: async () => result(),
    then: (resolve: (v: unknown) => void) => resolve(result()),
  });
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => builder('user', table),
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: (table: string) => builder('admin', table) },
}));
const assertWritable = vi.fn(async () => {});
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/guards/plan-guard', async () => {
  const { PLANS } = await import('@/config/plans');
  return { getOrgPlan: async () => PLANS[state.plan as 'growth'] };
});

const actions = await import('./answer-exports');

const ID = '11111111-1111-4111-8111-111111111111';
const INPUT = { dayFrom: '2026-11-15', dayTo: '2026-12-14', format: 'csv' as const, filters: {} };

beforeEach(() => {
  queries.length = 0;
  assertWritable.mockClear();
  state.brand = { id: 'b1', organization_id: 'org1' };
  state.exportRow = null;
  state.open = 0;
  state.today = 0;
  state.plan = 'growth';
  vi.stubEnv('CRON_SECRET', 'secret');
});

const insert = () => queries.find((q) => q.op === 'insert');

describe('startAnswerExport', () => {
  it('queues the export for the brand’s own workspace, guarded', async () => {
    const res = await actions.startAnswerExport('b1', {
      ...INPUT,
      filters: { model: 'gpt-5', stage: 'compare' },
    });
    expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
    expect(res).toMatchObject({
      ok: true,
      export: { id: 'e-new', status: 'queued', requestedBy: 'Ada' },
    });
    expect(insert()).toMatchObject({
      client: 'admin',
      payload: {
        organization_id: 'org1',
        brand_id: 'b1',
        requested_by: 'u1',
        day_from: '2026-11-15',
        day_to: '2026-12-14',
        format: 'csv',
        layout: 'single',
        filters: { model: 'gpt-5', stage: 'compare' },
      },
    });
  });

  it('reads the brand with the person’s own client: one they can’t reach is not found', async () => {
    state.brand = null;
    expect(await actions.startAnswerExport('b2', INPUT)).toEqual({
      ok: false,
      failure: 'not_found',
    });
    expect(queries.find((q) => q.table === 'brands')?.client).toBe('user');
    expect(insert()).toBeUndefined();
  });

  it('refuses a plan without it, with the plan that has it', async () => {
    state.plan = 'starter';
    expect(await actions.startAnswerExport('b1', INPUT)).toMatchObject({
      ok: false,
      failure: 'locked',
      requiredPlan: 'growth',
    });
    expect(insert()).toBeUndefined();
  });

  it('keeps to two at a time and ten a day per workspace', async () => {
    state.open = 2;
    expect(await actions.startAnswerExport('b1', INPUT)).toEqual({ ok: false, failure: 'busy' });
    state.open = 0;
    state.today = 10;
    expect(await actions.startAnswerExport('b1', INPUT)).toEqual({ ok: false, failure: 'daily' });
    expect(
      queries.filter((q) => q.head).every((q) => q.filters.includes('eq:organization_id="org1"')),
    ).toBe(true);
    expect(insert()).toBeUndefined();
  });

  it('refuses a range over 92 days or in the wrong order', async () => {
    expect(
      await actions.startAnswerExport('b1', {
        ...INPUT,
        dayFrom: '2026-01-01',
        dayTo: '2026-12-01',
      }),
    ).toEqual({ ok: false, failure: 'range', problem: 'tooLong' });
    expect(
      await actions.startAnswerExport('b1', {
        ...INPUT,
        dayFrom: '2026-12-02',
        dayTo: '2026-12-01',
      }),
    ).toEqual({ ok: false, failure: 'range', problem: 'order' });
  });
});

it('keeps one file per day when asked', async () => {
  await actions.startAnswerExport('b1', { ...INPUT, layout: 'daily' });
  expect(insert()!.payload).toMatchObject({ layout: 'daily' });
});

describe('cancel and try again', () => {
  it('cancels only a queued export, limited to its workspace', async () => {
    state.exportRow = { id: ID, organization_id: 'org1', status: 'queued' };
    expect(await actions.cancelAnswerExport(ID)).toEqual({ ok: true });
    const update = queries.find((q) => q.op === 'update')!;
    expect(update.payload).toEqual({ status: 'cancelled' });
    expect(update.filters).toEqual(
      expect.arrayContaining(['eq:organization_id="org1"', 'eq:status="queued"']),
    );

    state.exportRow = { id: ID, organization_id: 'org1', status: 'running' };
    expect(await actions.cancelAnswerExport(ID)).toEqual({ ok: false, failure: 'failed' });
  });

  it('starts an expired export again from the start', async () => {
    state.exportRow = { id: ID, organization_id: 'org1', status: 'expired' };
    expect(await actions.retryAnswerExport(ID)).toEqual({ ok: true });
    expect(queries.find((q) => q.op === 'update')!.payload).toMatchObject({
      status: 'queued',
      days_done: 0,
      row_count: 0,
    });
  });

  it('starts a failed export again from where it stopped', async () => {
    state.exportRow = { id: ID, organization_id: 'org1', status: 'failed' };
    expect(await actions.retryAnswerExport(ID)).toEqual({ ok: true });
    expect(queries.find((q) => q.op === 'update')!.payload).not.toHaveProperty('days_done');
  });

  it('treats an id that isn’t one as not found', async () => {
    expect(await actions.cancelAnswerExport('nope')).toEqual({ ok: false, failure: 'not_found' });
    expect(queries).toEqual([]);
  });
});

describe('answerExportDownloadUrl', () => {
  it('signs a ready export’s link for ten minutes, as the API checks it', async () => {
    state.exportRow = {
      id: ID,
      organization_id: 'org1',
      status: 'ready',
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    };
    const res = await actions.answerExportDownloadUrl(ID);
    expect(res.ok).toBe(true);
    const url = new URL((res as { url: string }).url, 'http://app.test');
    expect(url.pathname).toMatch(new RegExp(`/api/answer-exports/${ID}/download$`));
    const expires = Number(url.searchParams.get('expires'));
    expect(expires - Date.now() / 1000).toBeGreaterThan(590);
    expect(url.searchParams.get('signature')).toBe(
      createHmac('sha256', 'secret').update(`answer-export:${ID}:${expires}`).digest('hex'),
    );
    expect(assertWritable).not.toHaveBeenCalled();
  });

  it('gives no link for an export not ready, or past its time', async () => {
    state.exportRow = { id: ID, organization_id: 'org1', status: 'running', expires_at: null };
    expect(await actions.answerExportDownloadUrl(ID)).toEqual({ ok: false, failure: 'not_found' });
    state.exportRow = {
      id: ID,
      organization_id: 'org1',
      status: 'ready',
      expires_at: new Date(Date.now() - 1000).toISOString(),
    };
    expect(await actions.answerExportDownloadUrl(ID)).toEqual({ ok: false, failure: 'not_found' });
  });
});
