import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Stripe webhook keeps the organization's plan, status and period end in
 * step with Stripe: from the checkout on, not only from the first update.
 */

const stripeApi = vi.hoisted(() => ({ constructEvent: vi.fn(), retrieve: vi.fn() }));
// A plan staff offer a handed-over account: its own module, tested on its own.
const offerOpen = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/offer-purchase', () => ({
  boughtFromOffer: (metadata?: Record<string, string>) => Boolean(metadata?.plan_offer),
  offerIsOpen: (result: { state: string }) => ['opened', 'open'].includes(result.state),
  openPaidOffer: offerOpen,
}));

vi.mock('@/lib/stripe', () => ({
  stripe: {
    webhooks: { constructEvent: stripeApi.constructEvent },
    subscriptions: { retrieve: stripeApi.retrieve },
  },
}));

/** The demo brand's update: what it set, the filters it was made with, and its answer. */
const brands = vi.hoisted(() => ({
  update: vi.fn(),
  filters: [] as [string, string, unknown][],
  answer: { error: null } as { error: { message: string } | null },
}));
const db = vi.hoisted(() => ({ update: vi.fn(), eq: vi.fn() }));
/** The organization's row as read before an update. */
const org = vi.hoisted(() => ({ row: {} as Record<string, unknown> }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      // The plan before an update, to tell a plan change; the organization's
      // first brand, for its first run.
      const row = table === 'brands' ? { id: 'brand1' } : org.row;
      const query = {
        eq: () => query,
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: row }),
      };
      return {
        update: (values: unknown) => {
          if (table !== 'brands') {
            db.update(values);
            return { eq: db.eq };
          }
          brands.update(values);
          const chain = {
            eq: (column: string, value: unknown) => {
              brands.filters.push(['eq', column, value]);
              return chain;
            },
            is: (column: string, value: unknown) => {
              brands.filters.push(['is', column, value]);
              return chain;
            },
            then: (resolve: (value: unknown) => unknown) => resolve(brands.answer),
          };
          return chain;
        },
        select: () => query,
      };
    },
  },
}));

const align = vi.hoisted(() => vi.fn());
vi.mock('@/lib/plan-engines', () => ({ alignPromptsToPlanForOrg: align }));

// Add-on packs' events (CHAT-18): their own module, tested on its own.
const addOns = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/add-on-webhook', () => ({ handleAddOnEvent: addOns }));

// Growth's add-ons on the subscription (00546): their own module, tested on its own.
const sync = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/add-on-sync', () => ({ syncAddOns: sync }));

// The trial reminder (lib/billing/trial-ending.ts): its own module, tested on its own.
const trialEnding = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/trial-ending', () => ({ handleTrialWillEnd: trialEnding }));

// The trial's first-month offer (lib/billing/trial-offer.ts): its own module, tested on its own.
const trialOffer = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/trial-offer', () => ({ applyTrialFirstMonthOffer: trialOffer }));

// The trial's and the plan's PostHog events (lib/billing/trial-events.ts): tested on their own.
const billingEvents = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/trial-events', () => ({ sendBillingEvent: billingEvents }));

// An agency plan bought in Billing opens on a paid invoice (lib/billing/agency-open.ts): tested
// on its own. Its Checkout opens it, or links the subscription until it's paid.
const agencyOpen = vi.hoisted(() => vi.fn());
const checkoutOpen = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/agency-open', () => ({
  openPaidAgencyPlan: agencyOpen,
  openOrLinkAgencyCheckout: checkoutOpen,
}));

const { POST } = await import('./route');

const deliver = (type: string, object: unknown, previous?: Record<string, unknown>) => {
  stripeApi.constructEvent.mockReturnValue({
    type,
    data: { object, ...(previous ? { previous_attributes: previous } : {}) },
  });
  return POST(
    new Request('http://localhost/api/stripe/webhook', {
      method: 'POST',
      body: '{}',
      headers: { 'stripe-signature': 'sig' },
    }) as unknown as NextRequest,
  );
};

/** A Stripe subscription with one item, its period ending at `end` (seconds). */
const subscription = (status: string, end?: number) => ({
  id: 'sub1',
  status,
  customer: 'cus1',
  metadata: { organization_id: 'org1', plan_id: 'growth' },
  items: { data: [end == null ? {} : { current_period_end: end }] },
});

// The API the first run is asked of.
const api = vi.fn();
const apiPaths = () => api.mock.calls.map(([url]) => new URL(String(url)).pathname);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  align.mockResolvedValue({ promptCount: 0, platforms: [], models: [] });
  addOns.mockResolvedValue(false);
  sync.mockResolvedValue(undefined);
  trialEnding.mockResolvedValue('done');
  trialOffer.mockResolvedValue('none');
  billingEvents.mockResolvedValue(undefined);
  db.eq.mockResolvedValue({ error: null });
  agencyOpen.mockResolvedValue({ opened: false });
  checkoutOpen.mockResolvedValue({ opened: false });
  org.row = { id: 'org1', plan: 'starter' };
  brands.filters = [];
  brands.answer = { error: null };
  api.mockReset().mockImplementation(async () => Response.json({ jobId: 'job1', created: true }));
  vi.stubGlobal('fetch', api);
  vi.stubEnv('CRON_SECRET', 'secret');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('checkout.session.completed', () => {
  it('writes the period end with the plan, so a new trial has one', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('trialing', 1_800_000_000));
    const res = await deliver('checkout.session.completed', {
      customer: 'cus1',
      subscription: 'sub1',
    });

    expect(res.status).toBe(200);
    expect(stripeApi.retrieve).toHaveBeenCalledWith('sub1');
    expect(db.update).toHaveBeenCalledWith({
      subscription_status: 'trialing',
      plan: 'growth',
      stripe_customer_id: 'cus1',
      stripe_subscription_id: 'sub1',
      subscription_ends_at: '2027-01-15T08:00:00.000Z',
      cancel_at_period_end: false,
    });
    expect(db.eq).toHaveBeenCalledWith('id', 'org1');
    expect(align).toHaveBeenCalledWith('org1', 'growth');
  });

  it('leaves the period end alone when Stripe gives none', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('active'));
    await deliver('checkout.session.completed', { customer: 'cus1', subscription: 'sub1' });
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('subscription_ends_at');
  });
});

/**
 * The first run starts from the webhook too, as the return page may never
 * load; the API keeps it to one run per purchase.
 */
describe('checkout.session.completed, the trial’s first-month offer', () => {
  it('hands the new subscription over, so the offer goes on after the $0 invoice', async () => {
    const sub = subscription('trialing');
    stripeApi.retrieve.mockResolvedValue(sub);
    const res = await deliver('checkout.session.completed', {
      customer: 'cus1',
      subscription: 'sub1',
      created: 1,
    });
    expect(res.status).toBe(200);
    expect(trialOffer).toHaveBeenCalledWith(expect.anything(), sub);
  });

  it('is never called for other events', async () => {
    await deliver('customer.subscription.updated', subscription('trialing'));
    expect(trialOffer).not.toHaveBeenCalled();
  });
});

describe('checkout.session.completed, the first run', () => {
  const checkout = { customer: 'cus1', subscription: 'sub1', created: 1_800_000_000 };

  it('starts the first run on its own, after the alignment, with when the checkout began', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('trialing'));
    const res = await deliver('checkout.session.completed', checkout);

    expect(res.status).toBe(200);
    expect(apiPaths()).toEqual(['/api/internal/trigger-tracking']);
    expect(JSON.parse(api.mock.calls[0][1].body)).toEqual({
      brandId: 'brand1',
      since: '2027-01-15T08:00:00.000Z',
    });
    expect(align.mock.invocationCallOrder[0]).toBeLessThan(api.mock.invocationCallOrder[0]);
  });

  it('starts nothing for a subscription whose payment was not made', async () => {
    for (const status of ['incomplete', 'incomplete_expired']) {
      stripeApi.retrieve.mockResolvedValue(subscription(status));
      const res = await deliver('checkout.session.completed', checkout);
      expect(res.status).toBe(200);
    }
    expect(api).not.toHaveBeenCalled();
  });

  it('starts nothing when the organization could not be written', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('active'));
    db.eq.mockResolvedValue({ error: { message: 'timeout' } });
    await deliver('checkout.session.completed', checkout);
    expect(api).not.toHaveBeenCalled();
  });

  it('still answers Stripe 200 when the API is down', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('active'));
    api.mockRejectedValue(new Error('connect ECONNREFUSED'));
    const res = await deliver('checkout.session.completed', checkout);
    expect(res.status).toBe(200);
    expect(db.update).toHaveBeenCalledTimes(1);
  });

  it('starts nothing on a later update or a failed payment', async () => {
    await deliver('customer.subscription.updated', subscription('active'));
    await deliver('invoice.payment_failed', { customer: 'cus1' });
    expect(api).not.toHaveBeenCalled();
  });
});

/**
 * A delayed payment (SEPA) leaves the checkout's subscription incomplete; the
 * first run starts when Stripe says it went through.
 */
describe('customer.subscription.updated, the first run', () => {
  const paidLater = (status: string) => ({ ...subscription(status), created: 1_800_000_000 });

  it('starts the first run when an incomplete subscription becomes active', async () => {
    const res = await deliver('customer.subscription.updated', paidLater('active'), {
      status: 'incomplete',
    });

    expect(res.status).toBe(200);
    expect(apiPaths()).toEqual(['/api/internal/trigger-tracking']);
    // Since the subscription began: a run started since then covers it.
    expect(JSON.parse(api.mock.calls[0][1].body)).toEqual({
      brandId: 'brand1',
      since: '2027-01-15T08:00:00.000Z',
    });
    // After the organization reads active, which the run checks.
    expect(db.update.mock.invocationCallOrder[0]).toBeLessThan(api.mock.invocationCallOrder[0]);
    // The purchase started now: the demo brand steps aside.
    expect(brands.update).toHaveBeenCalledTimes(1);
    expect(brands.filters).toEqual([
      ['eq', 'organization_id', 'org1'],
      ['eq', 'is_demo', true],
      ['is', 'demo_hidden_at', null],
    ]);
  });

  it('aligns the prompts to the plan before the run, when it comes before the checkout', async () => {
    // Same plan as the organization already has, so no plan change aligns.
    const samePlan = { ...paidLater('active'), metadata: { plan_id: 'starter' } };
    await deliver('customer.subscription.updated', samePlan, { status: 'incomplete' });

    expect(align).toHaveBeenCalledTimes(1);
    expect(align).toHaveBeenCalledWith('org1', 'starter');
    expect(align.mock.invocationCallOrder[0]).toBeLessThan(api.mock.invocationCallOrder[0]);
  });

  it('aligns once when the plan changed too', async () => {
    await deliver('customer.subscription.updated', paidLater('active'), { status: 'incomplete' });
    expect(align).toHaveBeenCalledTimes(1);
    expect(align).toHaveBeenCalledWith('org1', 'growth');
  });

  it('starts nothing on a renewal, or other changes of an active subscription', async () => {
    await deliver('customer.subscription.updated', paidLater('active'), {
      current_period_end: 1_700_000_000,
    });
    await deliver('customer.subscription.updated', paidLater('active'), { status: 'trialing' });
    await deliver('customer.subscription.updated', paidLater('active'), { status: 'past_due' });
    expect(api).not.toHaveBeenCalled();
    // Nor is a demo brand an admin showed again hidden.
    expect(brands.update).not.toHaveBeenCalled();
  });

  it('starts nothing when the delayed payment fails', async () => {
    await deliver('customer.subscription.updated', paidLater('incomplete_expired'), {
      status: 'incomplete',
    });
    expect(api).not.toHaveBeenCalled();
    expect(brands.update).not.toHaveBeenCalled();
  });
});

describe('customer.subscription.updated', () => {
  it('still writes the new period end, and leaves it alone without one', async () => {
    await deliver('customer.subscription.updated', subscription('active', 1_800_000_000));
    expect(db.update).toHaveBeenCalledWith({
      subscription_status: 'active',
      cancel_at_period_end: false,
      subscription_ends_at: '2027-01-15T08:00:00.000Z',
      plan: 'growth',
      trial_without_card: false,
    });
    expect(db.eq).toHaveBeenCalledWith('stripe_customer_id', 'cus1');

    db.update.mockClear();
    await deliver('customer.subscription.updated', subscription('past_due'));
    expect(db.update).toHaveBeenCalledWith({
      subscription_status: 'past_due',
      cancel_at_period_end: false,
      plan: 'growth',
      trial_without_card: false,
    });
  });

  it('writes whether the plan ends at its period end, for the app-wide band', async () => {
    await deliver('customer.subscription.updated', {
      ...subscription('active', 1_800_000_000),
      cancel_at_period_end: true,
    });
    expect(db.update.mock.calls[0][0]).toMatchObject({
      cancel_at_period_end: true,
      subscription_ends_at: '2027-01-15T08:00:00.000Z',
    });

    // Resumed.
    db.update.mockClear();
    await deliver('customer.subscription.updated', {
      ...subscription('active', 1_800_000_000),
      cancel_at_period_end: false,
    });
    expect(db.update.mock.calls[0][0]).toMatchObject({ cancel_at_period_end: false });
  });

  it('lifts a trial without a card once the subscription is no longer trialing (00582)', async () => {
    await deliver('customer.subscription.updated', subscription('trialing', 1_800_000_000));
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('trial_without_card');
  });

  it('keeps a trial without a card on its plan while it trials, a card saved for Growth or not (00582)', async () => {
    // A card saved for Growth switches the trial's price and plan_id at once.
    const savedForGrowth = (status: string) => ({
      ...subscription(status, 1_800_000_000),
      metadata: { organization_id: 'org1', plan_id: 'growth', no_card_trial: 'true' },
    });
    await deliver('customer.subscription.updated', savedForGrowth('trialing'));
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('plan');
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('trial_without_card');
    expect(align).not.toHaveBeenCalled();

    // The trial ends and Growth is paid: its plan and limits open.
    db.update.mockClear();
    await deliver('customer.subscription.updated', savedForGrowth('active'), {
      status: 'trialing',
    });
    expect(db.update.mock.calls[0][0]).toMatchObject({
      subscription_status: 'active',
      plan: 'growth',
      trial_without_card: false,
    });
    expect(align).toHaveBeenCalledWith('org1', 'growth');
  });

  it('leaves the status to the subscription on a $0 invoice, as a trial starts with (00582)', async () => {
    await deliver('invoice.payment_succeeded', { customer: 'cus1', amount_paid: 0 });
    expect(db.update).not.toHaveBeenCalled();
    await deliver('invoice.payment_succeeded', { customer: 'cus1', amount_paid: 4900 });
    expect(db.update).toHaveBeenCalledWith({ subscription_status: 'active' });
  });

  it('clears it once the subscription has ended', async () => {
    await deliver('customer.subscription.deleted', subscription('canceled'));
    expect(db.update).toHaveBeenCalledWith({
      subscription_status: 'canceled',
      plan: 'starter',
      cancel_at_period_end: false,
    });
  });

  it('writes the first paid period’s end when a trial is bought, so the AI usage starts again', async () => {
    // Bought the day before the trial would end: Stripe ends it and starts a
    // month-long period that day. The monthly quotas count from that period's start
    // (quotaPeriodStart), so the trial's usage no longer counts.
    await deliver('customer.subscription.updated', subscription('active', 1_802_592_000), {
      status: 'trialing',
      trial_end: 1_800_000_000,
    });
    expect(db.update).toHaveBeenCalledWith({
      subscription_status: 'active',
      subscription_ends_at: '2027-02-14T08:00:00.000Z',
      cancel_at_period_end: false,
      plan: 'growth',
      trial_without_card: false,
    });
    expect(db.eq).toHaveBeenCalledWith('stripe_customer_id', 'cus1');
  });
});

/**
 * An agency contract plan (00618) is Enterprise with a preset in
 * plan_overrides: any other plan Stripe names ends it, the preset with it.
 * A hand-made Enterprise contract's overrides are never touched.
 */
describe('an agency contract plan, when another plan takes over', () => {
  const agency = { id: 'org1', plan: 'enterprise', contract_plan: 'agency_10' };
  const handMade = { id: 'org1', plan: 'enterprise', contract_plan: null };
  const enterpriseSub = (status: string) => ({
    ...subscription(status),
    metadata: { organization_id: 'org1', plan_id: 'enterprise', contract_plan: 'agency_10' },
  });

  it('ends with its subscription: Starter, no contract plan, no preset', async () => {
    org.row = agency;
    await deliver('customer.subscription.deleted', subscription('canceled'));
    expect(db.update).toHaveBeenCalledWith({
      subscription_status: 'canceled',
      plan: 'starter',
      contract_plan: null,
      plan_overrides: null,
      cancel_at_period_end: false,
    });
    expect(align).toHaveBeenCalledWith('org1', 'starter');
  });

  it('ends when Stripe names Growth on the subscription', async () => {
    org.row = agency;
    await deliver('customer.subscription.updated', subscription('active'));
    expect(db.update.mock.calls[0][0]).toMatchObject({
      plan: 'growth',
      contract_plan: null,
      plan_overrides: null,
    });
    expect(align).toHaveBeenCalledWith('org1', 'growth');
  });

  it('ends when a checkout buys another plan', async () => {
    org.row = agency;
    stripeApi.retrieve.mockResolvedValue(subscription('active'));
    await deliver('checkout.session.completed', { customer: 'cus1', subscription: 'sub1' });
    expect(db.update.mock.calls[0][0]).toMatchObject({
      plan: 'growth',
      contract_plan: null,
      plan_overrides: null,
    });
  });

  it('stays while Stripe still names it: an update leaves the plan as it is', async () => {
    org.row = agency;
    await deliver('customer.subscription.updated', enterpriseSub('active'));
    // Its status and period only: a paid invoice opens an agency plan, never an update.
    expect(db.update.mock.calls[0][0]).toMatchObject({ subscription_status: 'active' });
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('plan');
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('contract_plan');
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('plan_overrides');
    expect(align).not.toHaveBeenCalled();
  });

  it('never touches a hand-made Enterprise contract’s overrides', async () => {
    org.row = handMade;
    await deliver('customer.subscription.deleted', subscription('canceled'));
    await deliver('customer.subscription.updated', subscription('active'));
    stripeApi.retrieve.mockResolvedValue(subscription('active'));
    await deliver('checkout.session.completed', { customer: 'cus1', subscription: 'sub1' });
    expect(db.update).toHaveBeenCalledTimes(3);
    for (const [values] of db.update.mock.calls) {
      expect(values).not.toHaveProperty('plan_overrides');
      expect(values).not.toHaveProperty('contract_plan');
    }
    expect(db.update.mock.calls[0][0]).toMatchObject({ plan: 'starter' });
    expect(db.update.mock.calls[1][0]).toMatchObject({ plan: 'growth' });
  });
});

describe('the demo brand after a purchase', () => {
  const checkout = () =>
    deliver('checkout.session.completed', { customer: 'cus1', subscription: 'sub1' });

  it('hides a shown demo brand when a subscription starts, trial included', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('trialing', 1_800_000_000));
    const res = await checkout();
    expect(res.status).toBe(200);
    expect(brands.update).toHaveBeenCalledTimes(1);
    const [values] = brands.update.mock.calls[0] as [{ demo_hidden_at: string }];
    expect(Date.parse(values.demo_hidden_at)).not.toBeNaN();
    // The organization's demo brand, only while it is shown: never deleted.
    expect(brands.filters).toEqual([
      ['eq', 'organization_id', 'org1'],
      ['eq', 'is_demo', true],
      ['is', 'demo_hidden_at', null],
    ]);
  });

  it('leaves it alone on a later update, so a demo brand shown again stays shown', async () => {
    await deliver('customer.subscription.updated', subscription('active', 1_800_000_000));
    await deliver('invoice.payment_succeeded', { customer: 'cus1' });
    expect(brands.update).not.toHaveBeenCalled();
  });

  it('hides nothing for a subscription whose first payment is still open', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('incomplete'));
    await checkout();
    expect(brands.update).not.toHaveBeenCalled();
  });

  it('answers Stripe as usual when the organization has no demo brand, or the write fails', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('active'));
    // No demo brand: the update matches no row.
    expect((await checkout()).status).toBe(200);
    brands.answer = { error: { message: 'timeout' } };
    const res = await checkout();
    expect(res.status).toBe(200);
    expect(db.update).toHaveBeenCalledWith(expect.objectContaining({ plan: 'growth' }));
    expect(align).toHaveBeenCalled();
  });
});

describe('add-on packs (CHAT-18)', () => {
  it('leave a pack’s event to the packs alone: the plan is never touched', async () => {
    addOns.mockResolvedValue(true);
    const res = await deliver('checkout.session.completed', {
      customer: 'cus1',
      subscription: null,
      metadata: { add_on_purchase_id: 'a0000000-0000-4000-8000-000000000001' },
    });

    expect(res.status).toBe(200);
    expect(addOns).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'checkout.session.completed' }),
    );
    expect(stripeApi.retrieve).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('answer 500 when a grant fails, so Stripe sends the event again', async () => {
    addOns.mockRejectedValue(new Error('down'));
    const res = await deliver('invoice.paid', { id: 'in_1', customer: 'cus1' });
    expect(res.status).toBe(500);
  });

  it('pass a plan’s event on to the plan’s handlers', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('active', 1_800_000_000));
    await deliver('checkout.session.completed', { customer: 'cus1', subscription: 'sub1' });
    expect(addOns).toHaveBeenCalled();
    expect(db.update).toHaveBeenCalled();
  });
});

describe('Growth add-ons on the subscription (00546)', () => {
  it('are synced from Stripe on a checkout, an update and the end of a subscription', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('active', 1_800_000_000));
    await deliver('checkout.session.completed', { customer: 'cus1', subscription: 'sub1' });
    await deliver('customer.subscription.updated', subscription('active', 1_800_000_000));
    await deliver('customer.subscription.deleted', subscription('canceled'));
    expect(sync.mock.calls).toEqual([['sub1'], ['sub1'], ['sub1']]);
  });

  it('are not synced when the checkout’s organization could not be written', async () => {
    stripeApi.retrieve.mockResolvedValue(subscription('active'));
    db.eq.mockResolvedValue({ error: { message: 'down' } });
    await deliver('checkout.session.completed', { customer: 'cus1', subscription: 'sub1' });
    expect(sync).not.toHaveBeenCalled();
  });

  it('answer 500 when the sync fails, so Stripe sends the event again', async () => {
    sync.mockRejectedValue(new Error('down'));
    const res = await deliver('customer.subscription.updated', subscription('active'));
    expect(res.status).toBe(500);
  });

  it('are never synced on an invoice', async () => {
    await deliver('invoice.payment_failed', { id: 'in_1', customer: 'cus1' });
    expect(sync).not.toHaveBeenCalled();
  });
});

describe('customer.subscription.trial_will_end', () => {
  it('hands the subscription to the trial reminder, and touches nothing else', async () => {
    const res = await deliver('customer.subscription.trial_will_end', subscription('trialing'));
    expect(res.status).toBe(200);
    expect(trialEnding).toHaveBeenCalledTimes(1);
    expect(trialEnding.mock.calls[0][1]).toBe('sub1');
    expect(db.update).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
  });

  it('answers 500 when Resend rate limited it, so Stripe sends the event again', async () => {
    trialEnding.mockResolvedValue('retry');
    const res = await deliver('customer.subscription.trial_will_end', subscription('trialing'));
    expect(res.status).toBe(500);
  });

  it('answers 500 when it could not read what it needs, before anything was sent', async () => {
    trialEnding.mockRejectedValue(new Error('down'));
    const res = await deliver('customer.subscription.trial_will_end', subscription('trialing'));
    expect(res.status).toBe(500);
  });

  it('is never called for other events', async () => {
    await deliver('customer.subscription.updated', subscription('trialing'));
    expect(trialEnding).not.toHaveBeenCalled();
  });
});

describe('the trial’s and the plan’s PostHog events', () => {
  it('are handed the checkout’s subscription and its organization', async () => {
    const trial = subscription('trialing', 1_800_000_000);
    stripeApi.retrieve.mockResolvedValue(trial);
    const res = await deliver('checkout.session.completed', {
      customer: 'cus1',
      subscription: 'sub1',
      created: 1,
    });
    expect(res.status).toBe(200);
    expect(billingEvents).toHaveBeenCalledTimes(1);
    const [event, sub, orgId] = billingEvents.mock.calls[0];
    expect(event.type).toBe('checkout.session.completed');
    expect(sub).toBe(trial);
    expect(orgId).toBe('org1');
  });

  it('are handed an update with what changed, and an end, with the organization found', async () => {
    const active = subscription('active', 1_800_000_000);
    await deliver('customer.subscription.updated', active, { status: 'trialing' });
    const [event, sub, orgId] = billingEvents.mock.calls[0];
    expect(event.data.previous_attributes).toEqual({ status: 'trialing' });
    expect(sub).toBe(active);
    expect(orgId).toBe('org1');

    const ended = subscription('canceled');
    await deliver('customer.subscription.deleted', ended);
    expect(billingEvents.mock.calls[1][0].type).toBe('customer.subscription.deleted');
    expect(billingEvents.mock.calls[1][1]).toBe(ended);
  });

  it('are never asked for on an invoice or the trial reminder', async () => {
    await deliver('invoice.payment_succeeded', { customer: 'cus1' });
    await deliver('customer.subscription.trial_will_end', subscription('trialing'));
    expect(billingEvents).not.toHaveBeenCalled();
  });
});

/**
 * An agency plan bought in Billing (agency PR 1): it opens only once Stripe
 * says its invoice is paid (openPaidAgencyPlan), with its preset; the
 * webhook never writes it from a checkout or an update on their own.
 */
describe('an agency plan bought in Billing', () => {
  const agencySub = (status: string) => ({
    ...subscription(status),
    metadata: { organization_id: 'org1', plan_id: 'enterprise', contract_plan: 'agency_10' },
  });
  const checkout = { customer: 'cus1', subscription: 'sub1', created: 1_800_000_000 };

  it('opens on a paid checkout, then hides the demo brand and starts the first run', async () => {
    stripeApi.retrieve.mockResolvedValue(agencySub('active'));
    checkoutOpen.mockResolvedValue({
      opened: true,
      orgId: 'org1',
      preset: 'agency_10',
      changed: true,
    });
    const res = await deliver('checkout.session.completed', checkout);
    expect(res.status).toBe(200);
    expect(checkoutOpen).toHaveBeenCalledWith('sub1', 'webhook:checkout');
    // Not the plain checkout's write: no plan 'enterprise' without its preset.
    expect(db.update).not.toHaveBeenCalled();
    expect(brands.update).toHaveBeenCalledTimes(1);
    expect(apiPaths()).toEqual(['/api/internal/trigger-tracking']);
    expect(billingEvents).toHaveBeenCalledTimes(1);
  });

  it('opens nothing on a checkout whose payment is still open or processing, only links it', async () => {
    for (const status of ['incomplete', 'active']) {
      stripeApi.retrieve.mockResolvedValue(agencySub(status));
      const res = await deliver('checkout.session.completed', checkout);
      expect(res.status).toBe(200);
    }
    // The opener links the subscription, the plan left as it is
    // (linkPendingAgencySubscription, in agency-open.test.ts).
    expect(checkoutOpen).toHaveBeenCalledTimes(2);
    expect(checkoutOpen).toHaveBeenCalledWith('sub1', 'webhook:checkout');
    expect(db.update).not.toHaveBeenCalled();
    expect(align).not.toHaveBeenCalled();
    expect(brands.update).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
  });

  it('opens on a paid invoice of its subscription', async () => {
    const res = await deliver('invoice.paid', {
      id: 'in1',
      customer: 'cus1',
      status: 'paid',
      parent: { type: 'subscription_details', subscription_details: { subscription: 'sub1' } },
    });
    expect(res.status).toBe(200);
    expect(agencyOpen).toHaveBeenCalledWith('sub1', 'webhook:invoice.paid');
  });

  it('reads no subscription for an invoice that has none', async () => {
    await deliver('invoice.paid', { id: 'in1', customer: 'cus1', status: 'paid', parent: null });
    expect(agencyOpen).not.toHaveBeenCalled();
  });

  it('asks Stripe again when opening it fails, so nothing is lost', async () => {
    agencyOpen.mockRejectedValue(new Error('db down'));
    const res = await deliver('invoice.paid', {
      id: 'in1',
      parent: { type: 'subscription_details', subscription_details: { subscription: 'sub1' } },
    });
    expect(res.status).toBe(500);
  });

  it('keeps Growth while a switch to it is charged: the update never names the plan', async () => {
    org.row = { id: 'org1', plan: 'growth', contract_plan: null };
    await deliver('customer.subscription.updated', agencySub('active'));
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('plan');
    expect(db.update.mock.calls[0][0]).not.toHaveProperty('plan_overrides');
    expect(align).not.toHaveBeenCalled();
  });

  it('ends when the subscription ends: Starter, its preset cleared', async () => {
    org.row = { id: 'org1', plan: 'enterprise', contract_plan: 'agency_10' };
    await deliver('customer.subscription.deleted', agencySub('canceled'));
    expect(db.update).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'starter', contract_plan: null, plan_overrides: null }),
    );
  });
});

describe('a plan staff offered a handed-over account', () => {
  const bought = (status: string) => ({
    ...subscription(status, 1_800_000_000),
    metadata: { organization_id: 'org1', plan_id: 'enterprise', plan_offer: 'deal' },
  });

  it('opens through its own opener, never by the checkout alone', async () => {
    offerOpen.mockResolvedValue({ state: 'pending' });
    stripeApi.retrieve.mockResolvedValue(bought('active'));
    const res = await deliver('checkout.session.completed', {
      customer: 'cus1',
      subscription: 'sub1',
    });
    expect(res.status).toBe(200);
    expect(offerOpen).toHaveBeenCalledWith('sub1', 'webhook:checkout');
    expect(db.update).not.toHaveBeenCalled();
    expect(align).not.toHaveBeenCalled();
  });

  it('changes nothing on the workspace while it was never paid', async () => {
    offerOpen.mockResolvedValue({ state: 'pending' });
    for (const type of ['customer.subscription.updated', 'customer.subscription.deleted']) {
      await deliver(type, bought('incomplete_expired'));
    }
    expect(offerOpen).toHaveBeenCalledTimes(2);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('follows Stripe like any other once it is open', async () => {
    offerOpen.mockResolvedValue({ state: 'open', orgId: 'org1', trackingJobId: null });
    await deliver('customer.subscription.updated', bought('past_due'));
    expect(db.update).toHaveBeenCalledWith(
      expect.objectContaining({ subscription_status: 'past_due' }),
    );
  });

  it('fails when the opener does, so Stripe sends the event again', async () => {
    offerOpen.mockRejectedValue(new Error('down'));
    const res = await deliver('customer.subscription.updated', bought('active'));
    expect(res.status).toBe(500);
  });
});
