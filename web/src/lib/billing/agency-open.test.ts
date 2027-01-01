// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { contractPlanOverrides } from '@/lib/agency-plans';

/**
 * Opening an agency plan bought in Billing (agency PR 1): only on a paid
 * latest invoice, only on the workspace whose Stripe customer the
 * subscription is, with the same columns a staff assignment writes.
 */

const state = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  reads: [] as [string, unknown][][],
  updates: [] as { values: Record<string, unknown>; filters: [string, unknown][] }[],
  writeError: null as { message: string } | null,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => {
        const filters: [string, unknown][] = [];
        const query = {
          eq: (column: string, value: unknown) => (filters.push([column, value]), query),
          maybeSingle: async () => {
            state.reads.push(filters);
            return { data: state.row, error: null };
          },
        };
        return query;
      },
      // A write, recorded with its filters when it runs: `.is` ones as `<column> is`.
      update: (values: Record<string, unknown>) => {
        const filters: [string, unknown][] = [];
        const write = {
          eq: (column: string, value: unknown) => (filters.push([column, value]), write),
          is: (column: string, value: unknown) => (filters.push([`${column} is`, value]), write),
          then: (resolve: (value: unknown) => unknown) => {
            state.updates.push({ values, filters });
            return resolve({ error: state.writeError });
          },
        };
        return write;
      },
    }),
  },
}));

const retrieve = vi.hoisted(() => vi.fn());
vi.mock('@/lib/stripe', () => ({ stripe: { subscriptions: { retrieve } } }));
const align = vi.hoisted(() => vi.fn());
vi.mock('@/lib/plan-engines', () => ({ alignPromptsToPlanForOrg: align }));
const sync = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/add-on-sync', () => ({ syncAddOns: sync }));
vi.mock('@/lib/posthog-server', () => ({ capturePostHog: vi.fn() }));

const {
  linkPendingAgencySubscription,
  openAgencyPlan,
  openOrLinkAgencyCheckout,
  openPaidAgencyPlan,
} = await import('./agency-open');

const subscription = (
  status: string,
  invoiceStatus: string | null,
  metadata: Record<string, string> = {
    organization_id: 'org1',
    plan_id: 'enterprise',
    contract_plan: 'agency_10',
  },
) =>
  ({
    id: 'sub1',
    status,
    customer: 'cus1',
    cancel_at_period_end: false,
    metadata,
    latest_invoice: invoiceStatus == null ? null : { id: 'in1', status: invoiceStatus },
    items: { data: [{ current_period_end: 1_800_000_000 }] },
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state.row = { id: 'org1', plan: 'growth', contract_plan: null };
  state.reads = [];
  state.updates = [];
  state.writeError = null;
  align.mockResolvedValue({ promptCount: 0, platforms: [], models: [] });
  sync.mockResolvedValue(undefined);
});

describe('openAgencyPlan', () => {
  it('keeps the platforms staff picked when a later invoice is paid', async () => {
    const picked = { allowedScrapers: ['chatgpt-web', 'chatgpt-shopping'], maxPlatforms: 1 };
    state.row = {
      id: 'org1',
      plan: 'enterprise',
      contract_plan: 'agency_10',
      plan_overrides: { ...contractPlanOverrides('agency_10'), ...picked },
    };
    await openAgencyPlan(subscription('active', 'paid'), 'test');
    expect(state.updates[0].values.plan_overrides).toEqual({
      ...contractPlanOverrides('agency_10'),
      ...picked,
    });
  });

  it('opens the preset a paid invoice paid for, as a staff assignment writes it', async () => {
    const result = await openAgencyPlan(subscription('active', 'paid'), 'test');
    expect(result).toEqual({ opened: true, orgId: 'org1', preset: 'agency_10', changed: true });
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].values).toEqual({
      plan: 'enterprise',
      plan_overrides: contractPlanOverrides('agency_10'),
      contract_plan: 'agency_10',
      trial_without_card: false,
      stripe_subscription_id: 'sub1',
      subscription_status: 'active',
      subscription_ends_at: '2027-01-15T08:00:00.000Z',
      cancel_at_period_end: false,
    });
    expect(state.updates[0].filters).toEqual([['id', 'org1']]);
    expect(align).toHaveBeenCalledWith('org1', 'enterprise');
    expect(sync).toHaveBeenCalledWith('sub1');
  });

  it('reads the workspace its metadata names only with the subscription’s own customer', async () => {
    await openAgencyPlan(subscription('active', 'paid'), 'test');
    expect(state.reads[0]).toEqual([
      ['id', 'org1'],
      ['stripe_customer_id', 'cus1'],
    ]);
  });

  it('opens nothing on a workspace whose customer is another', async () => {
    state.row = null;
    expect(await openAgencyPlan(subscription('active', 'paid'), 'test')).toEqual({ opened: false });
    expect(state.updates).toEqual([]);
  });

  it('opens nothing while the payment is open, processing or failed', async () => {
    for (const [status, invoice] of [
      ['incomplete', 'open'],
      ['active', 'open'],
      ['past_due', 'open'],
      ['active', null],
    ] as const) {
      expect(await openAgencyPlan(subscription(status, invoice), 'test')).toEqual({
        opened: false,
      });
    }
    expect(state.reads).toEqual([]);
    expect(state.updates).toEqual([]);
    expect(align).not.toHaveBeenCalled();
  });

  it('opens nothing on a trial, even with its $0 invoice paid', async () => {
    expect(await openAgencyPlan(subscription('trialing', 'paid'), 'test')).toEqual({
      opened: false,
    });
    expect(state.updates).toEqual([]);
  });

  it('opens nothing for a subscription that names no agency plan', async () => {
    const growth = subscription('active', 'paid', { organization_id: 'org1', plan_id: 'growth' });
    expect(await openAgencyPlan(growth, 'test')).toEqual({ opened: false });
    expect(state.updates).toEqual([]);
  });

  it('writes the same again on a renewal, without aligning the prompts again', async () => {
    state.row = { id: 'org1', plan: 'enterprise', contract_plan: 'agency_10' };
    const result = await openAgencyPlan(subscription('active', 'paid'), 'test');
    expect(result).toMatchObject({ opened: true, changed: false });
    expect(align).not.toHaveBeenCalled();
  });

  it('throws when the workspace can’t be written, so Stripe sends the event again', async () => {
    state.writeError = { message: 'db down' };
    await expect(openAgencyPlan(subscription('active', 'paid'), 'test')).rejects.toThrow('db down');
  });
});

describe('openPaidAgencyPlan', () => {
  it('reads the subscription with its latest invoice first', async () => {
    retrieve.mockResolvedValue(subscription('active', 'paid'));
    const result = await openPaidAgencyPlan('sub1', 'test');
    expect(retrieve).toHaveBeenCalledWith('sub1', { expand: ['latest_invoice'] });
    expect(result.opened).toBe(true);
  });
});

/**
 * A Checkout whose first payment isn't confirmed yet (a bank debit): the
 * subscription is linked so a second Buy can't start a second one, and the
 * plan stays as it is until invoice.paid.
 */
describe('linkPendingAgencySubscription', () => {
  beforeEach(() => {
    // A workspace whose plan ended: Billing's Checkout started a new one.
    state.row = { id: 'org1', stripe_subscription_id: 'sub_old', subscription_status: 'canceled' };
  });

  it('links the subscription as incomplete, and touches nothing of the plan', async () => {
    expect(await linkPendingAgencySubscription(subscription('incomplete', 'open'), 'test')).toBe(
      true,
    );
    expect(state.reads[0]).toEqual([
      ['id', 'org1'],
      ['stripe_customer_id', 'cus1'],
    ]);
    expect(state.updates).toEqual([
      {
        values: { stripe_subscription_id: 'sub1', subscription_status: 'incomplete' },
        // Only while the status is still the one read: invoice.paid may open it meanwhile.
        filters: [
          ['id', 'org1'],
          ['stripe_customer_id', 'cus1'],
          ['subscription_status', 'canceled'],
        ],
      },
    ]);
    expect(align).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it('never writes a status that opens the old plan, even when Stripe says active', async () => {
    await linkPendingAgencySubscription(subscription('active', 'open'), 'test');
    expect(state.updates[0].values).toEqual({
      stripe_subscription_id: 'sub1',
      subscription_status: 'incomplete',
    });
  });

  it('links a workspace that never had a status, only while it still has none', async () => {
    state.row = { id: 'org1', stripe_subscription_id: null, subscription_status: null };
    await linkPendingAgencySubscription(subscription('incomplete', 'open'), 'test');
    expect(state.updates[0].filters).toContainEqual(['subscription_status is', null]);
  });

  it('leaves alone a subscription linked already, or a live one of the workspace’s own', async () => {
    state.row = { id: 'org1', stripe_subscription_id: 'sub1', subscription_status: 'active' };
    expect(await linkPendingAgencySubscription(subscription('incomplete', 'open'), 'test')).toBe(
      false,
    );
    state.row = { id: 'org1', stripe_subscription_id: 'sub_growth', subscription_status: 'active' };
    expect(await linkPendingAgencySubscription(subscription('incomplete', 'open'), 'test')).toBe(
      false,
    );
    expect(state.updates).toEqual([]);
  });

  it('links nothing paid, expired, unnamed or on another customer’s workspace', async () => {
    expect(await linkPendingAgencySubscription(subscription('active', 'paid'), 'test')).toBe(false);
    expect(
      await linkPendingAgencySubscription(subscription('incomplete_expired', 'void'), 'test'),
    ).toBe(false);
    const growth = subscription('incomplete', 'open', {
      organization_id: 'org1',
      plan_id: 'growth',
    });
    expect(await linkPendingAgencySubscription(growth, 'test')).toBe(false);
    state.row = null;
    expect(await linkPendingAgencySubscription(subscription('incomplete', 'open'), 'test')).toBe(
      false,
    );
    expect(state.updates).toEqual([]);
  });

  it('throws when the workspace can’t be written, so Stripe sends the event again', async () => {
    state.writeError = { message: 'db down' };
    await expect(
      linkPendingAgencySubscription(subscription('incomplete', 'open'), 'test'),
    ).rejects.toThrow('db down');
  });
});

describe('openOrLinkAgencyCheckout', () => {
  it('opens a paid Checkout’s plan, and links nothing beside it', async () => {
    retrieve.mockResolvedValue(subscription('active', 'paid'));
    const result = await openOrLinkAgencyCheckout('sub1', 'test');
    expect(retrieve).toHaveBeenCalledWith('sub1', { expand: ['latest_invoice'] });
    expect(result.opened).toBe(true);
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].values).toMatchObject({
      plan: 'enterprise',
      contract_plan: 'agency_10',
    });
  });

  it('links an unpaid one without opening it', async () => {
    state.row = { id: 'org1', stripe_subscription_id: 'sub_old', subscription_status: 'canceled' };
    retrieve.mockResolvedValue(subscription('incomplete', 'open'));
    expect(await openOrLinkAgencyCheckout('sub1', 'test')).toEqual({ opened: false });
    expect(state.updates.map((u) => u.values)).toEqual([
      { stripe_subscription_id: 'sub1', subscription_status: 'incomplete' },
    ]);
  });
});
