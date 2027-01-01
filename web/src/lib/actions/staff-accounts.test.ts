// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contractPlanOverrides } from '@/lib/agency-plans';

/**
 * The staff's contract plan actions (00618): staff only, the typed name,
 * Stripe checked and its metadata written before the workspace, one log
 * row each. Supabase and Stripe are stand-ins.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const CUSTOMER = 'cus_Example123';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  orgs: [] as Record<string, unknown>[],
  updates: [] as { table: string; payload: Record<string, unknown>; filters: unknown[] }[],
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
}));

const stripeMock = vi.hoisted(() => ({
  customers: { retrieve: vi.fn() },
  subscriptions: { list: vi.fn(), update: vi.fn() },
}));

const followUps = vi.hoisted(() => ({
  align: vi.fn(async () => ({ platforms: [], models: [], promptCount: 0 })),
  sync: vi.fn(async () => undefined),
  revalidate: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: followUps.revalidate }));
vi.mock('@/lib/plan-engines', () => ({ alignPromptsToPlanForOrg: followUps.align }));
vi.mock('@/lib/billing/add-on-sync', () => ({ syncAddOns: followUps.sync }));
vi.mock('@/lib/stripe', () => ({
  stripe: stripeMock,
  PRICE_IDS: {
    starter: { monthly: 'price_starter_month', annual: 'price_starter_year' },
    growth: { monthly: 'price_growth_month', annual: 'price_growth_year' },
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));

/** A query on the organizations table, as far as the actions read and write it. */
function from(table: string) {
  const filters: [string, string, unknown][] = [];
  let update: Row | null = null;
  const rows = () =>
    state.orgs.filter((row) =>
      filters.every(([op, column, value]) =>
        op === 'eq' ? row[column] === value : row[column] !== value,
      ),
    );
  const run = () => {
    if (update) {
      state.updates.push({ table, payload: update, filters: [...filters] });
      for (const row of rows()) Object.assign(row, update);
      return { data: null, error: null };
    }
    return { data: rows(), error: null };
  };
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => (filters.push(['eq', column, value]), builder),
    neq: (column: string, value: unknown) => (filters.push(['neq', column, value]), builder),
    limit: () => builder,
    update: (payload: Row) => ((update = payload), builder),
    insert: async (payload: Row) => {
      state.inserts.push({ table, payload });
      return { error: null };
    },
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown) => resolve(run()),
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));

const {
  assignContractPlan,
  changeContractPlan,
  removeContractPlan,
  setAgencyPlans,
  setPlanLimit,
  setPlanPlatforms,
  startAccount,
  stopAccount,
} = await import('./staff-accounts');

const STAFF = { email: 'staff@ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };

function org(overrides: Row = {}): Row {
  return {
    id: ORG,
    name: 'Example Agency',
    plan: 'growth',
    contract_plan: null,
    subscription_status: 'active',
    stripe_customer_id: CUSTOMER,
    stripe_subscription_id: 'sub_old',
    ...overrides,
  };
}

function subscription(overrides: Row = {}) {
  return {
    id: 'sub_contract',
    status: 'active',
    cancel_at_period_end: false,
    metadata: {},
    items: {
      data: [{ price: { id: 'price_agency', metadata: {} }, current_period_end: 1_800_000_000 }],
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_example');
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  state.user = STAFF;
  state.orgs = [org()];
  state.updates = [];
  state.inserts = [];
  stripeMock.customers.retrieve.mockReset().mockResolvedValue({ id: CUSTOMER });
  stripeMock.subscriptions.list.mockReset().mockResolvedValue({ data: [subscription()] });
  stripeMock.subscriptions.update
    .mockReset()
    .mockImplementation(async (id: string, params: { metadata: Row }) =>
      subscription({ id, metadata: params.metadata }),
    );
  followUps.align.mockClear();
  followUps.sync.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

const assign = (name = 'Example Agency', customer = CUSTOMER) =>
  assignContractPlan(ORG, 'agency_10', customer, name);

describe('who may', () => {
  it('tells anyone but staff nothing is there, before reading anything', async () => {
    for (const user of [
      null,
      { email: 'admin@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
      { email: 'staff@ansvisor.example', email_confirmed_at: null },
    ]) {
      state.user = user;
      await expect(assign()).rejects.toThrow('Not found');
      await expect(changeContractPlan(ORG, 'agency_25', 'Example Agency')).rejects.toThrow(
        'Not found',
      );
      await expect(removeContractPlan(ORG, 'Example Agency')).rejects.toThrow('Not found');
    }
    expect(stripeMock.customers.retrieve).not.toHaveBeenCalled();
    expect(state.updates).toEqual([]);
  });
});

describe('assignContractPlan', () => {
  it('writes the subscription’s metadata, then the workspace, then one log row', async () => {
    state.orgs[0].trial_without_card = true;
    expect(await assign()).toEqual({ ok: true });

    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith('sub_contract', {
      metadata: { organization_id: ORG, plan_id: 'enterprise', contract_plan: 'agency_10' },
    });
    const orgUpdate = state.updates.find((u) => u.table === 'organizations');
    expect(orgUpdate?.payload).toEqual({
      plan: 'enterprise',
      plan_overrides: contractPlanOverrides('agency_10'),
      contract_plan: 'agency_10',
      stripe_customer_id: CUSTOMER,
      stripe_subscription_id: 'sub_contract',
      subscription_status: 'active',
      subscription_ends_at: new Date(1_800_000_000 * 1000).toISOString(),
      cancel_at_period_end: false,
      trial_without_card: false,
    });
    expect(orgUpdate?.filters).toEqual([['eq', 'id', ORG]]);
    expect(followUps.align).toHaveBeenCalledWith(ORG, 'enterprise');
    expect(followUps.sync).toHaveBeenCalledWith('sub_contract');
    expect(state.inserts).toEqual([
      {
        table: 'staff_account_changes',
        payload: {
          organization_id: ORG,
          staff_email: 'staff@ansvisor.example',
          action: 'contract_plan_assigned',
          details: {
            before: {
              plan: 'growth',
              contract_plan: null,
              stripe_customer_id: CUSTOMER,
              stripe_subscription_id: 'sub_old',
            },
            after: {
              plan: 'enterprise',
              contract_plan: 'agency_10',
              stripe_customer_id: CUSTOMER,
              stripe_subscription_id: 'sub_contract',
            },
          },
        },
      },
    ]);
  });

  it('refuses a name that isn’t the account’s, ignoring spaces around it only', async () => {
    expect(await assign('example agency')).toEqual({ ok: false, reason: 'name_mismatch' });
    expect(await assign('')).toEqual({ ok: false, reason: 'name_mismatch' });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(await assign('  Example Agency ')).toEqual({ ok: true });
  });

  it('refuses a bad id, preset or Stripe customer before reading the workspace', async () => {
    expect(await assignContractPlan('nope', 'agency_10', CUSTOMER, 'Example Agency')).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(await assignContractPlan(ORG, 'agency_99' as never, CUSTOMER, 'Example Agency')).toEqual(
      { ok: false, reason: 'invalid' },
    );
    expect(await assign('Example Agency', 'customer_1')).toEqual({
      ok: false,
      reason: 'invalid_customer',
    });
    expect(state.updates).toEqual([]);
  });

  it('refuses a workspace that isn’t there', async () => {
    state.orgs = [];
    expect(await assign()).toEqual({ ok: false, reason: 'not_found' });
  });

  it('never overwrites an Enterprise contract set up by hand', async () => {
    state.orgs = [org({ plan: 'enterprise', contract_plan: null })];
    expect(await assign()).toEqual({ ok: false, reason: 'hand_made_enterprise' });
    expect(stripeMock.customers.retrieve).not.toHaveBeenCalled();
    expect(state.updates).toEqual([]);
  });

  it('sends a workspace on a contract plan to Change instead', async () => {
    state.orgs = [org({ plan: 'enterprise', contract_plan: 'agency_10' })];
    expect(await assign()).toEqual({ ok: false, reason: 'has_contract_plan' });
  });

  it('refuses a Stripe customer another workspace has', async () => {
    state.orgs = [org({ stripe_customer_id: null }), org({ id: OTHER_ORG, name: 'Other' })];
    expect(await assign()).toEqual({ ok: false, reason: 'customer_linked' });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it('refuses a customer Stripe doesn’t have, or deleted', async () => {
    stripeMock.customers.retrieve.mockResolvedValueOnce({ id: CUSTOMER, deleted: true });
    expect(await assign()).toEqual({ ok: false, reason: 'customer_missing' });
    stripeMock.customers.retrieve.mockRejectedValueOnce(
      Object.assign(new Error('No such customer'), { code: 'resource_missing' }),
    );
    expect(await assign()).toEqual({ ok: false, reason: 'customer_missing' });
  });

  it('needs exactly one active or trialing subscription', async () => {
    stripeMock.subscriptions.list.mockResolvedValueOnce({
      data: [subscription({ status: 'canceled' })],
    });
    expect(await assign()).toEqual({ ok: false, reason: 'no_subscription' });
    stripeMock.subscriptions.list.mockResolvedValueOnce({
      data: [subscription(), subscription({ id: 'sub_two', status: 'trialing' })],
    });
    expect(await assign()).toEqual({ ok: false, reason: 'several_subscriptions' });
    stripeMock.subscriptions.list.mockResolvedValueOnce({
      data: [subscription({ status: 'trialing', metadata: { no_card_trial: 'true' } })],
    });
    expect(await assign()).toEqual({ ok: false, reason: 'no_card_trial' });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });
});

describe('changeContractPlan', () => {
  beforeEach(() => {
    state.orgs = [org({ plan: 'enterprise', contract_plan: 'agency_10' })];
  });

  it('moves to the other preset on the linked customer’s subscription, without aligning engines', async () => {
    expect(await changeContractPlan(ORG, 'agency_25', 'Example Agency')).toEqual({ ok: true });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith('sub_contract', {
      metadata: { organization_id: ORG, plan_id: 'enterprise', contract_plan: 'agency_25' },
    });
    expect(state.updates[0].payload).toMatchObject({
      plan: 'enterprise',
      plan_overrides: contractPlanOverrides('agency_25'),
      contract_plan: 'agency_25',
    });
    expect(followUps.align).not.toHaveBeenCalled();
    expect(followUps.sync).toHaveBeenCalledWith('sub_contract');
    expect(state.inserts[0].payload).toMatchObject({ action: 'contract_plan_changed' });
  });

  it('refuses the plan it is on, and a workspace without a contract plan', async () => {
    expect(await changeContractPlan(ORG, 'agency_10', 'Example Agency')).toEqual({
      ok: false,
      reason: 'same_plan',
    });
    state.orgs = [org()];
    expect(await changeContractPlan(ORG, 'agency_25', 'Example Agency')).toEqual({
      ok: false,
      reason: 'no_contract_plan',
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });
});

describe('removeContractPlan', () => {
  beforeEach(() => {
    state.orgs = [org({ plan: 'enterprise', contract_plan: 'agency_25' })];
  });

  it('puts a standard price’s plan back, as a smaller plan is taken on', async () => {
    stripeMock.subscriptions.list.mockResolvedValueOnce({
      data: [subscription({ items: { data: [{ price: { id: 'price_growth_year' } }] } })],
    });
    expect(await removeContractPlan(ORG, 'Example Agency')).toEqual({ ok: true });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith('sub_contract', {
      metadata: { organization_id: ORG, plan_id: 'growth', contract_plan: '' },
    });
    expect(state.updates[0].payload).toMatchObject({
      plan: 'growth',
      plan_overrides: null,
      contract_plan: null,
      stripe_subscription_id: 'sub_contract',
    });
    // Engines follow Growth; the add-on sync sets prompts past its limit waiting.
    expect(followUps.align).toHaveBeenCalledWith(ORG, 'growth');
    expect(followUps.sync).toHaveBeenCalledWith('sub_contract');
    expect(state.inserts[0].payload).toMatchObject({
      action: 'contract_plan_removed',
      details: { before: { contract_plan: 'agency_25' }, after: { plan: 'growth' } },
    });
  });

  it('refuses a price that isn’t Starter’s or Growth’s, changing nothing', async () => {
    expect(await removeContractPlan(ORG, 'Example Agency')).toEqual({
      ok: false,
      reason: 'non_standard_price',
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('refuses a workspace without a contract plan, or the wrong name', async () => {
    expect(await removeContractPlan(ORG, 'Other')).toEqual({
      ok: false,
      reason: 'name_mismatch',
    });
    state.orgs = [org({ plan: 'starter', contract_plan: 'agency_25' })];
    expect(await removeContractPlan(ORG, 'Example Agency')).toEqual({
      ok: false,
      reason: 'no_contract_plan',
    });
  });
});

/**
 * The agency plans toggle (agency PR 1): staff only, it shows or hides the
 * Agency 10 and Agency 25 cards in the account's Billing, logged each time it
 * changes. It touches nothing in Stripe.
 */
describe('setAgencyPlans', () => {
  it('tells anyone but staff nothing is there, and changes nothing', async () => {
    for (const user of [
      null,
      { email: 'admin@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
      { email: 'staff@ansvisor.example', email_confirmed_at: null },
    ]) {
      state.user = user;
      await expect(setAgencyPlans(ORG, true)).rejects.toThrow('Not found');
    }
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('turns them on, with one log row', async () => {
    expect(await setAgencyPlans(ORG, true)).toEqual({ ok: true });
    expect(state.updates).toEqual([
      { table: 'organizations', payload: { agency_plans: true }, filters: [['eq', 'id', ORG]] },
    ]);
    expect(state.inserts).toEqual([
      {
        table: 'staff_account_changes',
        payload: {
          organization_id: ORG,
          staff_email: 'staff@ansvisor.example',
          action: 'agency_plans_turned_on',
          details: { before: { agency_plans: false }, after: { agency_plans: true } },
        },
      },
    ]);
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it('turns them off, with one log row', async () => {
    state.orgs = [org({ agency_plans: true })];
    expect(await setAgencyPlans(ORG, false)).toEqual({ ok: true });
    expect(state.updates[0].payload).toEqual({ agency_plans: false });
    expect(state.inserts[0].payload).toMatchObject({
      action: 'agency_plans_turned_off',
      details: { before: { agency_plans: true }, after: { agency_plans: false } },
    });
  });

  it('writes and logs nothing when it is that way already', async () => {
    state.orgs = [org({ agency_plans: true })];
    expect(await setAgencyPlans(ORG, true)).toEqual({ ok: true });
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('refuses a bad id or value, and a workspace that isn’t there', async () => {
    expect(await setAgencyPlans('not-a-uuid', true)).toEqual({ ok: false, reason: 'invalid' });
    expect(await setAgencyPlans(ORG, 'yes' as unknown as boolean)).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(await setAgencyPlans(OTHER_ORG, true)).toEqual({ ok: false, reason: 'not_found' });
    expect(state.updates).toEqual([]);
  });
});

describe('stopAccount (00625)', () => {
  /** An Enterprise set up by hand: no Stripe customer, nothing Stripe bills. */
  const handMade = (overrides: Row = {}) =>
    org({
      plan: 'enterprise',
      stripe_customer_id: null,
      stripe_subscription_id: null,
      ...overrides,
    });

  it('tells anyone but staff nothing is there, and changes nothing', async () => {
    state.user = { email: 'admin@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(stopAccount(ORG, 'Example Agency')).rejects.toThrow('Not found');
    await expect(startAccount(ORG)).rejects.toThrow('Not found');
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('makes a hand-made account read-only, keeping its status, with one log row', async () => {
    state.orgs = [handMade()];
    expect(await stopAccount(ORG, ' Example Agency ')).toEqual({ ok: true });
    const [{ payload, filters }] = state.updates;
    expect(payload).toEqual({
      subscription_status: 'canceled',
      staff_stopped_at: expect.any(String),
      staff_stopped_status: 'active',
    });
    // Only from the status read.
    expect(filters).toEqual([
      ['eq', 'id', ORG],
      ['eq', 'subscription_status', 'active'],
    ]);
    expect(state.inserts).toEqual([
      {
        table: 'staff_account_changes',
        payload: {
          organization_id: ORG,
          staff_email: 'staff@ansvisor.example',
          action: 'account_stopped',
          details: {
            before: { subscription_status: 'active', staff_stopped_at: null },
            after: { subscription_status: 'canceled', staff_stopped_at: payload.staff_stopped_at },
          },
        },
      },
    ]);
    expect(stripeMock.customers.retrieve).not.toHaveBeenCalled();
  });

  it('refuses an account Stripe bills, a free trial without a card included', async () => {
    for (const subscriptions of [
      [subscription()],
      [subscription({ status: 'trialing', metadata: { no_card_trial: 'true' } })],
      [subscription(), subscription({ id: 'sub_two' })],
    ]) {
      stripeMock.subscriptions.list.mockResolvedValueOnce({ data: subscriptions });
      expect(await stopAccount(ORG, 'Example Agency')).toEqual({
        ok: false,
        reason: 'stripe_subscription',
      });
    }
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('stops a Stripe customer nothing runs for, or one Stripe deleted', async () => {
    stripeMock.subscriptions.list.mockResolvedValueOnce({
      data: [subscription({ status: 'canceled' })],
    });
    expect(await stopAccount(ORG, 'Example Agency')).toEqual({ ok: true });
    state.orgs = [org()];
    stripeMock.customers.retrieve.mockResolvedValueOnce({ id: CUSTOMER, deleted: true });
    expect(await stopAccount(ORG, 'Example Agency')).toEqual({ ok: true });
    expect(state.updates).toHaveLength(2);
  });

  it('refuses the wrong name, a bad id and a workspace that isn’t there', async () => {
    state.orgs = [handMade()];
    expect(await stopAccount(ORG, 'Example')).toEqual({ ok: false, reason: 'name_mismatch' });
    expect(await stopAccount('not-a-uuid', 'Example Agency')).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(await stopAccount(OTHER_ORG, 'Example Agency')).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(state.updates).toEqual([]);
  });

  it('has nothing to stop on a read-only account, and stops a stopped one only once', async () => {
    state.orgs = [handMade({ subscription_status: 'canceled' })];
    expect(await stopAccount(ORG, 'Example Agency')).toEqual({
      ok: false,
      reason: 'not_running',
    });
    state.orgs = [
      handMade({
        subscription_status: 'canceled',
        staff_stopped_at: '2026-12-14T10:00:00Z',
        staff_stopped_status: 'active',
      }),
    ];
    expect(await stopAccount(ORG, 'Example Agency')).toEqual({ ok: true });
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });
});

describe('startAccount (00625)', () => {
  const stopped = (overrides: Row = {}) =>
    org({
      plan: 'enterprise',
      stripe_customer_id: null,
      subscription_status: 'canceled',
      staff_stopped_at: '2026-12-14T10:00:00Z',
      staff_stopped_status: 'trialing',
      ...overrides,
    });

  it('puts back the status it had, clears the stop, with one log row', async () => {
    state.orgs = [stopped()];
    expect(await startAccount(ORG)).toEqual({ ok: true });
    expect(state.updates).toEqual([
      {
        table: 'organizations',
        payload: {
          subscription_status: 'trialing',
          staff_stopped_at: null,
          staff_stopped_status: null,
        },
        filters: [['eq', 'id', ORG]],
      },
    ]);
    expect(state.inserts[0].payload).toMatchObject({
      action: 'account_started',
      details: {
        before: { subscription_status: 'canceled', staff_stopped_at: '2026-12-14T10:00:00Z' },
        after: { subscription_status: 'trialing', staff_stopped_at: null },
      },
    });
  });

  it('only clears the stop of an account that runs again (a plan bought since)', async () => {
    state.orgs = [stopped({ subscription_status: 'active' })];
    expect(await startAccount(ORG)).toEqual({ ok: true });
    expect(state.updates[0].payload).toEqual({
      subscription_status: 'active',
      staff_stopped_at: null,
      staff_stopped_status: null,
    });
  });

  it('refuses an account that isn’t stopped, a bad id and one that isn’t there', async () => {
    expect(await startAccount(ORG)).toEqual({ ok: false, reason: 'not_stopped' });
    expect(await startAccount('not-a-uuid')).toEqual({ ok: false, reason: 'invalid' });
    expect(await startAccount(OTHER_ORG)).toEqual({ ok: false, reason: 'not_found' });
    expect(state.updates).toEqual([]);
  });
});

describe('setPlanLimit (scale PR 8)', () => {
  /** An Enterprise contract set up by hand, with overrides set by SQL before. */
  const handMade = (overrides: Row = {}) =>
    org({
      plan: 'enterprise',
      stripe_customer_id: null,
      plan_overrides: { allowedModels: ['claude-sonnet-5'], maxBrands: 3 },
      ...overrides,
    });

  beforeEach(() => {
    state.orgs = [handMade()];
  });

  it('tells anyone but staff nothing is there, and changes nothing', async () => {
    for (const user of [
      null,
      { email: 'admin@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
    ]) {
      state.user = user;
      await expect(setPlanLimit(ORG, 'maxPrompts', 10_000)).rejects.toThrow('Not found');
    }
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('sets a limit, keeps every other key, with one log row', async () => {
    expect(await setPlanLimit(ORG, 'maxPrompts', 10_000)).toEqual({ ok: true });
    expect(state.updates).toEqual([
      {
        table: 'organizations',
        payload: {
          plan_overrides: { allowedModels: ['claude-sonnet-5'], maxBrands: 3, maxPrompts: 10_000 },
        },
        filters: [
          ['eq', 'id', ORG],
          ['eq', 'plan', 'enterprise'],
        ],
      },
    ]);
    expect(state.inserts).toEqual([
      {
        table: 'staff_account_changes',
        payload: {
          organization_id: ORG,
          staff_email: 'staff@ansvisor.example',
          action: 'plan_limit_changed',
          details: { before: { maxPrompts: null }, after: { maxPrompts: 10_000 } },
        },
      },
    ]);
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it('changes one set before, and removes it to give back the plan’s', async () => {
    expect(await setPlanLimit(ORG, 'maxBrands', 5)).toEqual({ ok: true });
    expect(state.inserts[0].payload).toMatchObject({
      details: { before: { maxBrands: 3 }, after: { maxBrands: 5 } },
    });
    expect(await setPlanLimit(ORG, 'maxBrands', null)).toEqual({ ok: true });
    expect(state.orgs[0].plan_overrides).toEqual({ allowedModels: ['claude-sonnet-5'] });
    expect(state.inserts[1].payload).toMatchObject({
      details: { before: { maxBrands: 5 }, after: { maxBrands: null } },
    });
  });

  it('leaves no empty overrides behind', async () => {
    state.orgs = [handMade({ plan_overrides: { maxBrands: 3 } })];
    expect(await setPlanLimit(ORG, 'maxBrands', null)).toEqual({ ok: true });
    expect(state.updates[0].payload).toEqual({ plan_overrides: null });
  });

  it('writes and logs nothing when it is that way already', async () => {
    expect(await setPlanLimit(ORG, 'maxBrands', 3)).toEqual({ ok: true });
    expect(await setPlanLimit(ORG, 'maxPrompts', null)).toEqual({ ok: true });
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('refuses a limit it doesn’t set, and a value that isn’t a whole number in range', async () => {
    for (const [key, value] of [
      ['improveMonthlyBudgetUsd', 100],
      ['allowedModels', 1],
      ['maxPrompts', 0],
      ['maxPrompts', -1],
      ['maxPrompts', 1.5],
      ['maxPrompts', 100_001],
      ['maxPrompts', '10000'],
      ['maxPlatforms', 21],
      ['maxBrands', Number.NaN],
    ] as const) {
      expect(await setPlanLimit(ORG, key as 'maxPrompts', value as number)).toEqual({
        ok: false,
        reason: 'invalid',
      });
    }
    expect(await setPlanLimit(ORG, 'maxPrompts', 100_000)).toEqual({ ok: true });
    expect(state.updates).toHaveLength(1);
  });

  it('refuses a bad id, a workspace that isn’t there, and any but a hand-made Enterprise', async () => {
    expect(await setPlanLimit('not-a-uuid', 'maxBrands', 2)).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(await setPlanLimit(OTHER_ORG, 'maxBrands', 2)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    for (const other of [handMade({ plan: 'growth' }), handMade({ contract_plan: 'agency_10' })]) {
      state.orgs = [other];
      expect(await setPlanLimit(ORG, 'maxBrands', 2)).toEqual({
        ok: false,
        reason: 'not_hand_made_enterprise',
      });
    }
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });
});

describe('setPlanPlatforms', () => {
  const handMade = (overrides: Row = {}) =>
    org({
      plan: 'enterprise',
      stripe_customer_id: null,
      plan_overrides: { allowedModels: [], maxPrompts: 250 },
      ...overrides,
    });
  const PICKED = ['google-aimode', 'google-aio', 'gemini-web', 'chatgpt-web'];

  beforeEach(() => {
    state.orgs = [handMade()];
  });

  it('is there for staff only', async () => {
    state.user = { email: 'someone@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(setPlanPlatforms(ORG, PICKED)).rejects.toThrow('Not found');
    expect(state.updates).toEqual([]);
  });

  it('keeps the platforms picked beside the other limits, and gives them back', async () => {
    expect(await setPlanPlatforms(ORG, PICKED)).toEqual({ ok: true });
    expect(state.orgs[0].plan_overrides).toEqual({
      allowedModels: [],
      maxPrompts: 250,
      // Shopping runs beside ChatGPT.
      allowedScrapers: [
        'chatgpt-web',
        'gemini-web',
        'google-aio',
        'google-aimode',
        'chatgpt-shopping',
      ],
      maxPlatforms: 4,
    });
    expect(state.inserts[0].payload).toMatchObject({
      action: 'plan_limit_changed',
      details: {
        before: { allowedScrapers: null },
        after: { allowedScrapers: ['chatgpt-web', 'gemini-web', 'google-aio', 'google-aimode'] },
      },
    });
    // The same again changes and logs nothing.
    expect(await setPlanPlatforms(ORG, PICKED)).toEqual({ ok: true });
    expect(state.updates).toHaveLength(1);
    expect(await setPlanPlatforms(ORG, null)).toEqual({ ok: true });
    expect(state.orgs[0].plan_overrides).toEqual({ allowedModels: [], maxPrompts: 250 });
  });

  it('sets them on an agency contract plan, and gives the preset’s back', async () => {
    const preset = contractPlanOverrides('agency_10');
    state.orgs = [handMade({ contract_plan: 'agency_10', plan_overrides: preset })];
    // Nothing picked: giving the plan's back changes nothing.
    expect(await setPlanPlatforms(ORG, null)).toEqual({ ok: true });
    expect(state.updates).toEqual([]);

    expect(await setPlanPlatforms(ORG, ['chatgpt-web', 'gemini-web', 'google-aimode'])).toEqual({
      ok: true,
    });
    const picked = {
      allowedScrapers: ['chatgpt-web', 'gemini-web', 'google-aimode', 'chatgpt-shopping'],
      maxPlatforms: 3,
    };
    expect(state.orgs[0].plan_overrides).toEqual({ ...preset, ...picked });

    // Moving to the other agency plan keeps them.
    state.orgs[0].stripe_customer_id = CUSTOMER;
    expect(await changeContractPlan(ORG, 'agency_25', 'Example Agency')).toEqual({ ok: true });
    expect(state.orgs[0].plan_overrides).toEqual({
      ...contractPlanOverrides('agency_25'),
      ...picked,
    });

    expect(await setPlanPlatforms(ORG, null)).toEqual({ ok: true });
    expect(state.orgs[0].plan_overrides).toEqual(contractPlanOverrides('agency_25'));
  });

  it('refuses none, an unknown platform, and any but an Enterprise contract', async () => {
    for (const input of [[], ['chatgpt-web', 'nope'], 'chatgpt-web'] as unknown as string[][]) {
      expect(await setPlanPlatforms(ORG, input)).toEqual({ ok: false, reason: 'invalid' });
    }
    state.orgs = [handMade({ plan: 'growth' })];
    expect(await setPlanPlatforms(ORG, PICKED)).toEqual({
      ok: false,
      reason: 'not_hand_made_enterprise',
    });
    expect(state.updates).toEqual([]);
  });
});
