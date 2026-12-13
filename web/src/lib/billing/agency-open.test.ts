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
      update: (values: Record<string, unknown>) => ({
        eq: async (column: string, value: unknown) => {
          state.updates.push({ values, filters: [[column, value]] });
          return { error: state.writeError };
        },
      }),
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

const { openAgencyPlan, openPaidAgencyPlan } = await import('./agency-open');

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
