// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanDeal } from '@/lib/plan-offer';
import { PICKABLE_PLATFORMS } from '@/lib/staff-plan-overrides';

/**
 * Buying a plan staff offered a handed-over account: Checkout at the saved
 * price, and the plan opened once, on a paid first invoice only, for the
 * workspace whose Stripe customer the subscription is.
 */

const state = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  filters: [] as [string, unknown][],
  updates: [] as Record<string, unknown>[],
  writeError: null as { message: string } | null,
  /** When staff last set a number of simulated prompts; null for none. */
  staffSet: null as string | null,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      delete: () => ({
        eq: () => ({
          lt: async (_: string, before: string) => {
            expect(table).toBe('simulation_allowances');
            if (state.staffSet && state.staffSet < before) state.staffSet = null;
            return { error: null };
          },
        }),
      }),
      select: () => {
        const query = {
          eq: (column: string, value: unknown) => (state.filters.push([column, value]), query),
          maybeSingle: async () => ({ data: state.row, error: null }),
        };
        return query;
      },
      update: (values: Record<string, unknown>) => ({
        eq: async () => {
          state.updates.push(values);
          return { error: state.writeError };
        },
      }),
    }),
  },
}));
const stripeApi = vi.hoisted(() => ({ retrieve: vi.fn(), list: vi.fn() }));
vi.mock('@/lib/stripe', () => ({ stripe: { subscriptions: stripeApi } }));
const align = vi.hoisted(() => vi.fn());
vi.mock('@/lib/plan-engines', () => ({ alignPromptsToPlanForOrg: align }));
const resume = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prompt-capacity', () => ({ resumeTracking: resume }));
const firstRun = vi.hoisted(() => vi.fn());
vi.mock('./first-run', () => ({ startFirstTrackingRun: firstRun }));
vi.mock('./add-on-sync', () => ({ syncAddOns: vi.fn() }));

const {
  buysFromOffer,
  dealMetadata,
  dealOfMetadata,
  hasLiveSubscription,
  offerCheckoutParams,
  openPaidOffer,
} = await import('./offer-purchase');

const deal: PlanDeal = {
  name: 'Example 2,500',
  monthlyUsd: 1992.5,
  yearlyUsd: 19920,
  prompts: 2500,
  brands: 2,
  platforms: ['chatgpt-web', 'gemini-web'],
};
const offer = { plans: ['growth'], deal, startTracking: true };
const subscription = (over: Record<string, unknown> = {}, choice = 'deal') => ({
  id: 'sub1',
  status: 'active',
  customer: 'cus1',
  created: 1_800_000_000,
  cancel_at_period_end: false,
  latest_invoice: { id: 'in1', status: 'paid' },
  metadata: {
    organization_id: 'org1',
    plan_offer: choice,
    ...(choice === 'deal' ? { plan_deal: dealMetadata(deal) } : {}),
  },
  items: { data: [{ current_period_end: 1_802_592_000 }] },
  ...over,
});

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.clearAllMocks();
  state.staffSet = null;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state.filters = [];
  state.updates = [];
  state.writeError = null;
  state.row = {
    id: 'org1',
    plan_overrides: {
      offer,
      trial: {
        since: '2026-12-01T00:00:00.000Z',
        addedPrompts: 50,
        contents: 3,
        chatQuestions: 50,
      },
      handOver: { access: 'trial', days: 14 },
      maxPrompts: 50,
      maxSiteAudits: 5,
    },
    automation_settings: null,
    prompt_writing: null,
  };
  firstRun.mockResolvedValue('job1');
});

describe('Checkout', () => {
  const base = { customerId: 'cus1', organizationId: 'org1', userId: 'u1', appUrl: 'https://app' };

  it('charges the deal’s own price, with no trial and no code', () => {
    const params = offerCheckoutParams({ ...base, interval: 'month', choice: 'deal', deal });
    expect(params.line_items).toEqual([
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: 199250,
          recurring: { interval: 'month' },
          product_data: { name: 'Example 2,500' },
        },
      },
    ]);
    expect(params).not.toHaveProperty('allow_promotion_codes');
    expect(params.subscription_data).not.toHaveProperty('trial_period_days');
    expect(params.subscription_data?.metadata).toMatchObject({
      organization_id: 'org1',
      plan_id: 'enterprise',
      plan_offer: 'deal',
    });
  });

  it('never charges for a period the deal has no price for', () => {
    const monthly = { ...deal, yearlyUsd: null };
    expect(() =>
      offerCheckoutParams({ ...base, interval: 'year', choice: 'deal', deal: monthly }),
    ).toThrow();
  });

  it('keeps the deal in one metadata value Stripe takes', () => {
    const longest = {
      ...deal,
      name: 'x'.repeat(60),
      platforms: [...PICKABLE_PLATFORMS],
      simulatedPrompts: 100_000,
    };
    expect(dealMetadata(longest).length).toBeLessThanOrEqual(500);
    expect(dealOfMetadata({ plan_deal: dealMetadata(deal) })).toEqual(deal);
    for (const simulatedPrompts of [0, 40]) {
      const own = { ...deal, simulatedPrompts };
      expect(dealOfMetadata({ plan_deal: dealMetadata(own) })).toEqual(own);
    }
    expect(dealOfMetadata({ plan_deal: 'nonsense' })).toBeNull();
    expect(dealOfMetadata(null)).toBeNull();
  });
});

describe('opening', () => {
  it('opens a paid deal: its limits in, the trial out, tracking on', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription());
    await expect(openPaidOffer('sub1', 'test')).resolves.toEqual({
      state: 'opened',
      orgId: 'org1',
      trackingJobId: 'job1',
    });
    expect(state.filters).toEqual([
      ['id', 'org1'],
      ['stripe_customer_id', 'cus1'],
    ]);
    const [written] = state.updates;
    expect(written).toMatchObject({
      plan: 'enterprise',
      stripe_subscription_id: 'sub1',
      subscription_status: 'active',
      staff_stopped_at: null,
      cancel_at_period_end: false,
    });
    const overrides = written.plan_overrides as Record<string, unknown>;
    expect(overrides).toMatchObject({
      offer,
      bought: { subscription: 'sub1', name: 'Example 2,500' },
      maxPrompts: 2500,
      maxBrands: 2,
    });
    for (const key of ['trial', 'handOver', 'maxSiteAudits'])
      expect(overrides).not.toHaveProperty(key);
    expect(align).toHaveBeenCalledWith('org1', 'enterprise');
    expect(resume).toHaveBeenCalledWith('org1');
  });

  it('opens Growth with its public limits only', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription({}, 'growth'));
    await openPaidOffer('sub1', 'test');
    expect(state.updates[0].plan).toBe('growth');
    expect(Object.keys(state.updates[0].plan_overrides as object).sort()).toEqual([
      'bought',
      'offer',
    ]);
  });

  it('opens nothing before the first invoice is paid', async () => {
    for (const over of [
      { latest_invoice: { id: 'in1', status: 'open' } },
      { latest_invoice: null },
      { status: 'incomplete' },
      { status: 'past_due' },
    ]) {
      stripeApi.retrieve.mockResolvedValue(subscription(over));
      await expect(openPaidOffer('sub1', 'test')).resolves.toEqual({ state: 'pending' });
    }
    expect(state.updates).toEqual([]);
  });

  it('opens once: a renewal leaves what staff changed since', async () => {
    state.row = { id: 'org1', plan_overrides: { offer, bought: { subscription: 'sub1' } } };
    stripeApi.retrieve.mockResolvedValue(subscription());
    await expect(openPaidOffer('sub1', 'test')).resolves.toMatchObject({ state: 'open' });
    expect(state.updates).toEqual([]);
  });

  it('opens nothing for another customer’s workspace, or a plan not bought from an offer', async () => {
    state.row = null;
    stripeApi.retrieve.mockResolvedValue(subscription());
    await expect(openPaidOffer('sub1', 'test')).resolves.toEqual({ state: 'none' });
    stripeApi.retrieve.mockResolvedValue(subscription({ metadata: { organization_id: 'org1' } }));
    await expect(openPaidOffer('sub1', 'test')).resolves.toEqual({ state: 'none' });
    expect(state.updates).toEqual([]);
  });

  it('leaves tracking alone when the offer says so', async () => {
    (state.row!.plan_overrides as Record<string, unknown>).offer = {
      ...offer,
      startTracking: false,
    };
    stripeApi.retrieve.mockResolvedValue(subscription());
    await openPaidOffer('sub1', 'test');
    expect(resume).not.toHaveBeenCalled();
    expect(firstRun).not.toHaveBeenCalled();
  });

  it('throws when the plan can’t be written, so Stripe tries again', async () => {
    state.writeError = { message: 'down' };
    stripeApi.retrieve.mockResolvedValue(subscription());
    await expect(openPaidOffer('sub1', 'test')).rejects.toThrow('down');
  });
});

describe('a deal’s simulated prompts', () => {
  const CREATED = 1_800_000_000;
  const at = (seconds: number) => new Date((CREATED + seconds) * 1000).toISOString();
  const pay = (id: string, simulatedPrompts?: number) => {
    const metadata = {
      organization_id: 'org1',
      plan_offer: 'deal',
      plan_deal: dealMetadata({ ...deal, simulatedPrompts }),
    };
    stripeApi.retrieve.mockResolvedValue(subscription({ id, metadata }));
    return openPaidOffer(id, 'test');
  };
  /** The workspace as the last write left it, as the database keeps it. */
  const settle = () => {
    const written = JSON.parse(JSON.stringify(state.updates.at(-1)));
    state.row = { ...state.row, ...written };
    return written.plan_overrides as Record<string, unknown>;
  };
  beforeEach(() => vi.stubEnv('SIMULATION_ENABLED', 'true'));

  it('open with the payment, once, however often Stripe says so', async () => {
    await pay('sub1', 40);
    expect(settle()).toMatchObject({ simulatedPrompts: 40, maxPrompts: 2500 });
    await expect(pay('sub1', 40)).resolves.toMatchObject({ state: 'open' });
    expect(state.updates).toHaveLength(1);
  });

  it('keep 0, and nothing for a deal saved before they were asked', async () => {
    await pay('sub1', 0);
    expect(settle()).toMatchObject({ simulatedPrompts: 0 });
    // The next deal bought says nothing: the earlier one's goes.
    await pay('sub2');
    expect(settle()).not.toHaveProperty('simulatedPrompts');
  });

  it('take the place of staff’s number from before, never of one set since', async () => {
    state.staffSet = at(-60);
    await pay('sub1', 40);
    expect(state.staffSet).toBeNull();
    settle();
    state.staffSet = at(60);
    await pay('sub1', 40);
    expect(state.staffSet).toBe(at(60));
    // Even when the event that opens it comes after staff did.
    (state.row!.plan_overrides as Record<string, unknown>).bought = null;
    await pay('sub1', 40);
    expect(state.staffSet).toBe(at(60));
  });

  it('leave staff’s number alone when the deal has none, or simulation is off', async () => {
    state.staffSet = at(-60);
    await pay('sub1');
    vi.stubEnv('SIMULATION_ENABLED', 'false');
    await pay('sub2', 40);
    expect(state.staffSet).toBe(at(-60));
  });
});

it('sees a subscription whose payment is still being confirmed', async () => {
  stripeApi.list.mockResolvedValue({ data: [{ status: 'canceled' }] });
  await expect(hasLiveSubscription('cus1')).resolves.toBe(false);
  stripeApi.list.mockResolvedValue({ data: [{ status: 'canceled' }, { status: 'incomplete' }] });
  await expect(hasLiveSubscription('cus1')).resolves.toBe(true);
});

it('knows an account that buys only from its offer', async () => {
  await expect(buysFromOffer('org1')).resolves.toBe(true);
  state.row = { plan_overrides: null };
  await expect(buysFromOffer('org1')).resolves.toBe(false);
});
