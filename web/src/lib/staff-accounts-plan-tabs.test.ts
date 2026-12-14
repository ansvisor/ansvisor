// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The staff Accounts page's plan tabs: every account on Starter (with a
 * sign-up that has no plan yet), on Growth, or in its free trial, which
 * only that tab lists; the newest first, a page at a time, with how many
 * there are in all, and each account's brands. Supabase is a stand-in that
 * records each query's calls.
 */

type Call = [string, ...unknown[]];

const state = vi.hoisted(() => ({
  queries: [] as { table: string; calls: Call[] }[],
  organizations: [] as Record<string, unknown>[],
  brands: [] as Record<string, unknown>[],
  count: 0,
}));

function from(table: string) {
  const query = { table, calls: [] as Call[] };
  state.queries.push(query);
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'neq', 'in', 'is', 'order', 'range', 'limit']) {
    builder[method] = (...args: unknown[]) => (query.calls.push([method, ...args]), builder);
  }
  builder.then = (resolve: (value: unknown) => unknown) =>
    resolve(
      table === 'organizations'
        ? { data: state.organizations, error: null, count: state.count }
        : table === 'brands'
          ? { data: state.brands, error: null }
          : { data: [], error: null },
    );
  return builder;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from, rpc: async () => ({ data: [], error: null }) },
}));
vi.mock('@/lib/member-emails', () => ({ readMemberEmails: async () => new Map() }));

const { PLAN_TAB_PAGE_SIZE, listPlanTab, pageOf, planTabOf } = await import('./staff-accounts');

const ORG = '11111111-1111-4111-8111-111111111111';

const callsTo = (table: string) => state.queries.find((q) => q.table === table)!.calls;

beforeEach(() => {
  state.queries = [];
  state.count = 0;
  state.organizations = [];
  state.brands = [];
});

describe('planTabOf and pageOf', () => {
  it('read a tab and a page, and nothing else', () => {
    expect(planTabOf('starter')).toBe('starter');
    expect(planTabOf('growth')).toBe('growth');
    expect(planTabOf('trial')).toBe('trial');
    expect(planTabOf('hand-made')).toBeNull();
    expect(planTabOf('enterprise')).toBeNull();
    expect(planTabOf(undefined)).toBeNull();

    expect(pageOf('3')).toBe(3);
    for (const raw of [undefined, '', '0', '-2', '1.5', 'x']) expect(pageOf(raw)).toBe(1);
  });
});

describe('listPlanTab', () => {
  it('lists Starter’s and a plan-less sign-up’s accounts out of their trial, the newest first', async () => {
    await listPlanTab('starter', 1);
    expect(callsTo('organizations')).toEqual([
      ['select', expect.stringContaining('trial_without_card'), { count: 'exact' }],
      ['in', 'plan', ['starter', 'free']],
      ['neq', 'subscription_status', 'trialing'],
      ['order', 'created_at', { ascending: false }],
      ['order', 'id'],
      ['range', 0, PLAN_TAB_PAGE_SIZE - 1],
    ]);
  });

  it('lists Growth’s accounts out of their trial, a page at a time', async () => {
    await listPlanTab('growth', 3);
    const calls = callsTo('organizations');
    expect(calls).toContainEqual(['in', 'plan', ['growth']]);
    expect(calls).toContainEqual(['neq', 'subscription_status', 'trialing']);
    expect(calls).toContainEqual(['range', 2 * PLAN_TAB_PAGE_SIZE, 3 * PLAN_TAB_PAGE_SIZE - 1]);
  });

  it('lists every account in its free trial, whatever its plan', async () => {
    await listPlanTab('trial', 1);
    const calls = callsTo('organizations');
    expect(calls).toContainEqual(['eq', 'subscription_status', 'trialing']);
    expect(calls.some(([method]) => method === 'in' || method === 'neq')).toBe(false);
  });

  it('says how many accounts the tab has, and names each one’s brands, never its demo brand', async () => {
    state.count = 73;
    state.organizations = [
      {
        id: ORG,
        name: 'Example Workspace',
        plan: 'growth',
        subscription_status: 'trialing',
        trial_without_card: true,
        contract_plan: null,
        plan_overrides: null,
      },
    ];
    state.brands = [
      { organization_id: ORG, id: 'b1', name: 'Alpha', is_active: true, staff_stopped_at: null },
      {
        organization_id: ORG,
        id: 'b2',
        name: 'Beta',
        is_active: false,
        staff_stopped_at: '2026-12-14T10:00:00Z',
      },
    ];
    const listed = await listPlanTab('trial', 2);

    expect(listed.total).toBe(73);
    expect(listed.page).toBe(2);
    expect(listed.accounts).toHaveLength(1);
    const [account] = listed.accounts;
    expect(account.noCardTrial).toBe(true);
    expect(account.brandsUsed).toBe(2);
    expect(account.brandStates).toEqual([
      { id: 'b1', name: 'Alpha', active: true, stoppedAt: null },
      { id: 'b2', name: 'Beta', active: false, stoppedAt: '2026-12-14T10:00:00Z' },
    ]);
    expect(callsTo('brands')).toEqual([
      ['select', 'organization_id, id, name, is_active, staff_stopped_at'],
      ['in', 'organization_id', [ORG]],
      ['eq', 'is_demo', false],
      ['order', 'name'],
    ]);
  });
});
