// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS } from '@/config/plans';
import { contractPlanColumns, type ContractPlanId } from '@/lib/agency-plans';
import { planFromOrgRow } from '@/lib/guards/plan-row';

/**
 * Settings › Activity log's reads (00602): only an Admin, only on a plan
 * with the log (Enterprise, self-host); the rows through the person's own
 * client, filtered by person, type and days, a page at a time; names from
 * the same workspace, "former" for anyone who left; the CSV's rows in pages.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const ADMIN = '22222222-2222-4222-8222-222222222222';
const ADA = '33333333-3333-4333-8333-333333333333';
const GONE = '44444444-4444-4444-8444-444444444444';
const BRAND = '55555555-5555-4555-8555-555555555555';
const DELETED_BRAND = '66666666-6666-4666-8666-666666666666';

type Call = { table: string; ops: [string, ...unknown[]][] };
let calls: Call[] = [];
let role = 'admin';
let logRows: Record<string, unknown>[] = [];
let logAnswer: (call: Call) => { data: unknown; error: unknown; count?: number };

/** A query that records what was asked of it and answers `answer(call)`. */
function query(table: string, answer: (call: Call) => unknown) {
  const call: Call = { table, ops: [] };
  calls.push(call);
  const chain: Record<string, unknown> = {};
  for (const op of ['select', 'eq', 'in', 'gte', 'lt', 'order', 'range', 'limit']) {
    chain[op] = (...args: unknown[]) => {
      call.ops.push([op, ...args]);
      return chain;
    };
  }
  chain.maybeSingle = async () => answer(call);
  chain.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve(answer(call)).then(resolve);
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: ADMIN } } }) },
    from: (table: string) =>
      query(table, (call) => {
        if (table === 'profiles') return { data: { organization_id: ORG, role }, error: null };
        if (table === 'brands')
          return { data: [{ id: BRAND, name: 'Example Brand' }], error: null };
        return logAnswer(call);
      }),
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) =>
      query(table, () => ({
        data: [
          { id: ADMIN, full_name: 'Ada Admin' },
          { id: ADA, full_name: '' },
        ],
        error: null,
      })),
  },
}));
vi.mock('@/lib/member-emails', () => ({
  readMemberEmails: async (ids: string[]) =>
    new Map(ids.map((id) => [id, id === ADA ? 'ada@example.com' : ''])),
}));
const plan = vi.hoisted(() => ({ current: 'enterprise' as string }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () =>
    plan.current.startsWith('agency_')
      ? planFromOrgRow({
          subscription_status: 'active',
          ...contractPlanColumns(plan.current as ContractPlanId, null),
        })
      : PLANS[plan.current as keyof typeof PLANS],
}));

const { exportActivityLog, getActivityLog } = await import('./activity-log');

const row = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  created_at: '2026-12-10T09:00:00Z',
  action: 'team.role_changed',
  actor_id: ADMIN,
  brand_id: null,
  target_type: 'member',
  target_id: ADA,
  details: { role: 'manager', previousRole: 'analyst' },
  ...over,
});

const logCall = () => calls.find((c) => c.table === 'workspace_activity_log')!;

beforeEach(() => {
  calls = [];
  role = 'admin';
  plan.current = 'enterprise';
  logRows = [row()];
  logAnswer = () => ({ data: logRows, error: null, count: logRows.length });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getActivityLog', () => {
  it("reads the workspace's rows newest first, with its people's names", async () => {
    logRows = [
      row(),
      row({
        id: 'r2',
        action: 'brand.deleted',
        actor_id: GONE,
        brand_id: DELETED_BRAND,
        target_type: 'brand',
        target_id: DELETED_BRAND,
        details: { name: 'Old Brand' },
      }),
      row({ id: 'r3', action: 'prompt.added', brand_id: BRAND, target_type: 'prompt' }),
    ];
    const read = await getActivityLog();
    expect(read).toMatchObject({ ok: true, total: 3, page: 0, pageSize: 50 });
    if (!read.ok) throw new Error('not read');
    expect(read.entries.map((e) => [e.action, e.actorName, e.targetName, e.brandName])).toEqual([
      ['team.role_changed', 'Ada Admin', 'ada@example.com', null],
      // Who left reads as no one; a deleted brand by the name it was logged with.
      ['brand.deleted', null, null, 'Old Brand'],
      ['prompt.added', 'Ada Admin', null, 'Example Brand'],
    ]);
    expect(read.people).toEqual([
      { id: ADMIN, name: 'Ada Admin' },
      { id: ADA, name: 'ada@example.com' },
    ]);
    expect(logCall().ops).toEqual([
      [
        'select',
        'id, created_at, action, actor_id, brand_id, target_type, target_id, details, ip_address',
        { count: 'exact' },
      ],
      ['eq', 'organization_id', ORG],
      ['order', 'created_at', { ascending: false }],
      ['order', 'id', { ascending: false }],
      ['range', 0, 49],
    ]);
    // Brand names only from the workspace.
    expect(calls.find((c) => c.table === 'brands')!.ops).toContainEqual([
      'eq',
      'organization_id',
      ORG,
    ]);
  });

  it('filters by person, by area or one action, and by days, a page at a time', async () => {
    await getActivityLog(
      {
        actorId: ADA,
        type: 'prompt',
        from: '2026-12-01T00:00:00.000Z',
        to: '2026-12-08T00:00:00.000Z',
      },
      2,
    );
    expect(logCall().ops).toEqual(
      expect.arrayContaining([
        ['eq', 'actor_id', ADA],
        [
          'in',
          'action',
          [
            'prompt.added',
            'prompt.deleted',
            'prompt.bulk_added',
            'prompt.bulk_deleted',
            'prompt.paused',
            'prompt.resumed',
            'prompt.bulk_paused',
            'prompt.bulk_resumed',
            'prompt.frequency_changed',
            'prompt.bulk_frequency_changed',
          ],
        ],
        ['gte', 'created_at', '2026-12-01T00:00:00.000Z'],
        ['lt', 'created_at', '2026-12-08T00:00:00.000Z'],
        ['range', 100, 149],
      ]),
    );
    calls = [];
    await getActivityLog({ type: 'cms.connected' });
    expect(logCall().ops).toContainEqual(['eq', 'action', 'cms.connected']);
  });

  it('refuses a filter it does not know, and reads nothing', async () => {
    expect(await getActivityLog({ type: 'everything' })).toEqual({ ok: false, failure: 'failed' });
    expect(await getActivityLog({ actorId: 'not-an-id' })).toEqual({
      ok: false,
      failure: 'failed',
    });
    expect(calls.some((c) => c.table === 'workspace_activity_log')).toBe(false);
  });

  it('is locked on a plan without it, with the plan that has it', async () => {
    for (const id of ['starter', 'growth']) {
      plan.current = id;
      expect(await getActivityLog()).toEqual({
        ok: false,
        failure: 'locked',
        requiredPlan: 'enterprise',
      });
    }
    plan.current = 'self_hosted';
    expect(await getActivityLog()).toMatchObject({ ok: true });
  });

  it.each(['agency_10', 'agency_25'])(
    'opens, filters and exports on %s, for its Admins (#3891)',
    async (id) => {
      vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
      plan.current = id;
      expect(await getActivityLog({ type: 'team' })).toMatchObject({ ok: true, total: 1 });
      expect(await exportActivityLog({ type: 'team' })).toMatchObject({ ok: true });
      role = 'manager';
      expect(await getActivityLog()).toEqual({ ok: false, failure: 'forbidden' });
      vi.unstubAllEnvs();
    },
  );

  it('is the Admins’ only', async () => {
    for (const other of ['manager', 'analyst', 'agency_partner']) {
      role = other;
      calls = [];
      expect(await getActivityLog()).toEqual({ ok: false, failure: 'forbidden' });
      expect(calls.some((c) => c.table === 'workspace_activity_log')).toBe(false);
    }
  });

  it('says so when the log could not be read', async () => {
    logAnswer = () => ({ data: null, error: { message: 'boom' } });
    expect(await getActivityLog()).toEqual({ ok: false, failure: 'failed' });
  });
});

describe('exportActivityLog', () => {
  it('reads the filtered rows a thousand at a time, up to 5,000', async () => {
    let served = 0;
    logAnswer = (call) => {
      const range = call.ops.find((op) => op[0] === 'range') as [string, number, number];
      const size = range[2] - range[1] + 1;
      const rows = Array.from({ length: size }, (_, i) => row({ id: `r${range[1] + i}` }));
      served += rows.length;
      return { data: rows, error: null };
    };
    const exported = await exportActivityLog({ type: 'team' });
    expect(exported).toMatchObject({ ok: true, truncated: true });
    if (!exported.ok) throw new Error('not read');
    expect(exported.entries).toHaveLength(5000);
    expect(served).toBe(5001);
    const ranges = calls
      .filter((c) => c.table === 'workspace_activity_log')
      .map((c) => c.ops.find((op) => op[0] === 'range'));
    expect(ranges).toEqual([
      ['range', 0, 999],
      ['range', 1000, 1999],
      ['range', 2000, 2999],
      ['range', 3000, 3999],
      ['range', 4000, 4999],
      ['range', 5000, 5000],
    ]);
  });

  it('stops at a short page', async () => {
    const exported = await exportActivityLog();
    expect(exported).toMatchObject({ ok: true, truncated: false });
    expect(calls.filter((c) => c.table === 'workspace_activity_log')).toHaveLength(1);
  });

  it('keeps the page’s gates', async () => {
    plan.current = 'growth';
    expect(await exportActivityLog()).toMatchObject({ ok: false, failure: 'locked' });
    plan.current = 'enterprise';
    role = 'manager';
    expect(await exportActivityLog()).toEqual({ ok: false, failure: 'forbidden' });
  });
});
