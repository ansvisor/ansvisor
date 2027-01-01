// @vitest-environment node
import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/stripe/agency (agency PR 1): buying Agency 10 or Agency 25 from
 * Billing. Admins only, offered once staff turn agency plans on. A new
 * subscription goes through Checkout at the agency price with no trial and no
 * code; a running one switches with the payment taken at once, and the plan
 * opens only once Stripe says the payment went through.
 */

let role: string;
let org: Record<string, unknown>;

const row = (data: unknown) => {
  const query = { select: () => query, eq: () => query, single: async () => ({ data }) };
  return query;
};

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'a@example.com' } } }) },
    from: () => row({ organization_id: 'org1', role }),
  }),
}));

const adminWrites = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => {
        const query = {
          eq: () => query,
          single: async () => ({ data: org, error: null }),
        };
        return query;
      },
      update: (values: Record<string, unknown>) => ({
        eq: async () => (adminWrites.push(values), { error: null }),
      }),
    }),
  },
}));

const stripeApi = vi.hoisted(() => ({
  createSession: vi.fn(),
  retrieve: vi.fn(),
  update: vi.fn(),
  createCustomer: vi.fn(),
}));
// The plans staff offer a handed-over account: their own module, tested on its own.
const fromOffer = vi.hoisted(() => vi.fn(async () => false));
vi.mock('@/lib/billing/offer-purchase', () => ({
  buysFromOffer: fromOffer,
  offerOnly: () => Response.json({ code: 'offer_only' }, { status: 403 }),
}));

vi.mock('@/lib/stripe', () => ({
  stripe: {
    checkout: { sessions: { create: stripeApi.createSession } },
    subscriptions: { retrieve: stripeApi.retrieve, update: stripeApi.update },
    customers: { create: stripeApi.createCustomer },
  },
}));

const openAgencyPlan = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/agency-open', () => ({ openAgencyPlan }));

const noCard = vi.hoisted(() => ({ start: vi.fn(), sessionParams: vi.fn() }));
vi.mock('@/lib/billing/no-card-add-card', () => ({
  startNoCardPlanNow: noCard.start,
  addCardSessionParams: noCard.sessionParams,
}));

const addOnItemChanges = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/add-on-plan-change', () => ({ addOnItemChanges }));
vi.mock('@/lib/posthog-server', () => ({ capturePostHog: vi.fn() }));

const PRICES = {
  STRIPE_AGENCY_10_MONTHLY_PRICE_ID: 'price_a10_m',
  STRIPE_AGENCY_10_ANNUAL_PRICE_ID: 'price_a10_y',
  STRIPE_AGENCY_25_MONTHLY_PRICE_ID: 'price_a25_m',
  STRIPE_AGENCY_25_ANNUAL_PRICE_ID: 'price_a25_y',
};

const { POST } = await import('./route');

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/stripe/agency', {
      method: 'POST',
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
  );

/** A running subscription whose plan item is at the price given. */
const running = (status: string, priceId: string) => ({
  id: 'sub1',
  status,
  items: {
    data: [{ id: 'si_plan', price: { id: priceId, metadata: {} }, metadata: {} }],
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.assign(process.env, PRICES);
  adminWrites.length = 0;
  role = 'admin';
  org = {
    id: 'org1',
    plan: 'growth',
    agency_plans: true,
    stripe_customer_id: 'cus1',
    stripe_subscription_id: 'sub1',
    subscription_status: 'active',
    trial_without_card: false,
    no_card_trial_card_at: null,
  };
  stripeApi.createSession.mockResolvedValue({ url: 'https://checkout.stripe.com/c/1' });
  stripeApi.retrieve.mockResolvedValue(running('active', 'price_growth_month'));
  stripeApi.update.mockResolvedValue({ id: 'sub1', status: 'active' });
  addOnItemChanges.mockResolvedValue([]);
  openAgencyPlan.mockResolvedValue({ opened: true, orgId: 'org1', preset: 'agency_10' });
  noCard.sessionParams.mockReturnValue({ mode: 'setup' });
});

describe('who can buy', () => {
  it('admins only', async () => {
    role = 'member';
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('admin_only');
    expect(stripeApi.update).not.toHaveBeenCalled();
  });

  it('only a workspace staff turned agency plans on for', async () => {
    org.agency_plans = false;
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('agency_plans_off');
    expect(stripeApi.update).not.toHaveBeenCalled();
    expect(stripeApi.createSession).not.toHaveBeenCalled();
  });

  it('only a plan and period with a price set', async () => {
    delete process.env.STRIPE_AGENCY_25_ANNUAL_PRICE_ID;
    const res = await post({ preset: 'agency_25', interval: 'year' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('price_not_configured');
  });

  it('only the two agency plans', async () => {
    expect((await post({ preset: 'enterprise', interval: 'month' })).status).toBe(400);
    expect((await post({ preset: 'agency_10', interval: 'week' })).status).toBe(400);
  });
});

describe('with no subscription running', () => {
  beforeEach(() => {
    org.subscription_status = 'canceled';
  });

  it('opens Checkout at the agency price, with no trial and no code', async () => {
    const res = await post({ preset: 'agency_25', interval: 'month' });
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/1' });
    const params = stripeApi.createSession.mock.calls[0][0];
    expect(params.line_items).toEqual([{ price: 'price_a25_m', quantity: 1 }]);
    expect(params.subscription_data.metadata).toMatchObject({
      plan_id: 'enterprise',
      contract_plan: 'agency_25',
    });
    expect(params.subscription_data).not.toHaveProperty('trial_period_days');
    expect(params).not.toHaveProperty('discounts');
    expect(params).not.toHaveProperty('allow_promotion_codes');
    // Nothing opens before the payment: Checkout's webhook does that.
    expect(openAgencyPlan).not.toHaveBeenCalled();
  });
});

describe('with a first payment still being confirmed', () => {
  beforeEach(() => {
    // Checkout's return linked its subscription as incomplete (a bank debit).
    org.plan = 'starter';
    org.stripe_subscription_id = 'sub_new';
    org.subscription_status = 'incomplete';
  });

  it('starts no second subscription while Stripe still confirms it', async () => {
    stripeApi.retrieve.mockResolvedValue({
      ...running('incomplete', 'price_a10_m'),
      id: 'sub_new',
    });
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('payment_pending');
    expect(stripeApi.retrieve).toHaveBeenCalledWith('sub_new');
    expect(stripeApi.createSession).not.toHaveBeenCalled();
    expect(stripeApi.update).not.toHaveBeenCalled();
  });

  it('opens a new Checkout once Stripe let that payment expire', async () => {
    stripeApi.retrieve.mockResolvedValue({
      ...running('incomplete_expired', 'price_a10_m'),
      id: 'sub_new',
    });
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/1' });
  });

  it('never opens a Checkout beside it once Stripe has it running, ahead of the webhook', async () => {
    stripeApi.retrieve.mockResolvedValue({ ...running('active', 'price_a10_m'), id: 'sub_new' });
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(stripeApi.createSession).not.toHaveBeenCalled();
    expect((await res.json()).code).toBe('same_plan');
  });
});

describe('from a free trial without a card', () => {
  beforeEach(() => {
    org.trial_without_card = true;
    org.subscription_status = 'trialing';
  });

  it('adds the card in Checkout, and buys the plan at once', async () => {
    const res = await post({ preset: 'agency_10', interval: 'year' });
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/1' });
    expect(noCard.sessionParams).toHaveBeenCalledWith(
      expect.objectContaining({ choice: { planId: 'agency_10', interval: 'year', start: 'now' } }),
    );
  });

  it('charges a card saved already, and says when the payment is still being confirmed', async () => {
    org.no_card_trial_card_at = '2026-12-01T00:00:00Z';
    noCard.start.mockResolvedValueOnce({ kind: 'started' });
    expect(await (await post({ preset: 'agency_10', interval: 'month' })).json()).toEqual({
      status: 'opened',
    });
    noCard.start.mockResolvedValueOnce({ kind: 'pending' });
    expect(await (await post({ preset: 'agency_10', interval: 'month' })).json()).toEqual({
      status: 'pending',
    });
    noCard.start.mockResolvedValueOnce({ kind: 'payment_failed' });
    expect((await post({ preset: 'agency_10', interval: 'month' })).status).toBe(402);
  });
});

describe('from a paid plan', () => {
  it('charges the prorated difference now, and changes nothing if it fails', async () => {
    await post({ preset: 'agency_10', interval: 'month' });
    const [id, params] = stripeApi.update.mock.calls[0];
    expect(id).toBe('sub1');
    expect(params.items[0]).toEqual({ id: 'si_plan', price: 'price_a10_m', discounts: '' });
    expect(params.proration_behavior).toBe('always_invoice');
    expect(params.payment_behavior).toBe('error_if_incomplete');
    expect(params.discounts).toBe('');
  });

  it('opens the plan once the payment went through', async () => {
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(await res.json()).toEqual({ status: 'opened' });
    expect(openAgencyPlan).toHaveBeenCalledWith({ id: 'sub1', status: 'active' }, 'stripe/agency');
  });

  it('says pending while Stripe hasn’t confirmed the payment yet', async () => {
    openAgencyPlan.mockResolvedValue({ opened: false });
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(await res.json()).toEqual({ status: 'pending' });
  });

  it('opens nothing when the card is declined', async () => {
    stripeApi.update.mockRejectedValue(new Error('Your card was declined.'));
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(res.status).toBe(402);
    expect((await res.json()).code).toBe('payment_failed');
    expect(openAgencyPlan).not.toHaveBeenCalled();
    expect(adminWrites).toEqual([]);
  });

  it('ends a trial with a card today, its first period paid at full price', async () => {
    stripeApi.retrieve.mockResolvedValue(running('trialing', 'price_growth_month'));
    org.subscription_status = 'trialing';
    await post({ preset: 'agency_25', interval: 'year' });
    const params = stripeApi.update.mock.calls[0][1];
    expect(params.trial_end).toBe('now');
    expect(params.proration_behavior).toBe('none');
    expect(params.payment_behavior).toBe('error_if_incomplete');
  });

  it('carries the add-on changes Growth’s end needs', async () => {
    addOnItemChanges.mockResolvedValue([{ id: 'si_pack', deleted: true }]);
    await post({ preset: 'agency_10', interval: 'month' });
    expect(addOnItemChanges).toHaveBeenCalledWith(expect.any(Array), {
      planId: 'enterprise',
      interval: 'month',
    });
    expect(stripeApi.update.mock.calls[0][1].items).toContainEqual({
      id: 'si_pack',
      deleted: true,
    });
  });

  it('asks for the card to be fixed first while a payment is being retried', async () => {
    stripeApi.retrieve.mockResolvedValue(running('past_due', 'price_growth_month'));
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('payment_due');
    expect(stripeApi.update).not.toHaveBeenCalled();
  });
});

describe('between agency plans', () => {
  beforeEach(() => {
    org.plan = 'enterprise';
    stripeApi.retrieve.mockResolvedValue(running('active', 'price_a10_m'));
  });

  it('moves one bought here to the other, even with the offer turned off since', async () => {
    org.agency_plans = false;
    const res = await post({ preset: 'agency_25', interval: 'month' });
    expect(await res.json()).toEqual({ status: 'opened' });
    expect(stripeApi.update.mock.calls[0][1].items[0].price).toBe('price_a25_m');
  });

  it('refuses the plan it is on already', async () => {
    const res = await post({ preset: 'agency_10', interval: 'month' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('same_plan');
  });

  it('leaves an Enterprise contract on its own price to us', async () => {
    stripeApi.retrieve.mockResolvedValue(running('active', 'price_enterprise_custom'));
    const res = await post({ preset: 'agency_25', interval: 'month' });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('plan_managed');
    expect(stripeApi.update).not.toHaveBeenCalled();
  });
});

it('sells no agency plan to an account staff offer its own plans', async () => {
  fromOffer.mockResolvedValueOnce(true);
  const res = await post({ preset: 'agency_10', interval: 'month' });
  expect(res.status).toBe(403);
  expect(stripeApi.createSession).not.toHaveBeenCalled();
  expect(stripeApi.update).not.toHaveBeenCalled();
});
