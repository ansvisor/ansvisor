// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

// trial-events reads Supabase and PostHog on load; only its metadata key is used here.
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/posthog-server', () => ({ capturePostHog: vi.fn() }));

const {
  AGENCY_PRICE_ENV,
  agencyCheckoutParams,
  agencyOffer,
  agencyPlanOfPrice,
  agencyPriceId,
  agencySwitchParams,
  paidAgencyPreset,
} = await import('./agency-purchase');

/**
 * Agency plans bought in Billing (agency PR 1): their Stripe prices from the
 * environment, a Checkout and a switch with no trial and no discount, and
 * the rule that opens a plan only on a paid invoice.
 */

const ALL = {
  STRIPE_AGENCY_10_MONTHLY_PRICE_ID: 'price_a10_m',
  STRIPE_AGENCY_10_ANNUAL_PRICE_ID: 'price_a10_y',
  STRIPE_AGENCY_25_MONTHLY_PRICE_ID: 'price_a25_m',
  STRIPE_AGENCY_25_ANNUAL_PRICE_ID: 'price_a25_y',
};

describe('agency prices', () => {
  it('are named like the Starter and Growth price ids', () => {
    expect(Object.values(AGENCY_PRICE_ENV).flatMap((byPeriod) => Object.values(byPeriod))).toEqual(
      Object.keys(ALL),
    );
  });

  it('read each plan and period from its own variable', () => {
    expect(agencyPriceId('agency_10', 'month', ALL)).toBe('price_a10_m');
    expect(agencyPriceId('agency_25', 'year', ALL)).toBe('price_a25_y');
    expect(agencyPriceId('agency_10', 'year', {})).toBeUndefined();
    expect(agencyPriceId('agency_10', 'month', { STRIPE_AGENCY_10_MONTHLY_PRICE_ID: ' ' })).toBe(
      undefined,
    );
  });

  it('offer only the periods that have a price', () => {
    expect(agencyOffer(ALL)).toEqual({
      agency_10: ['month', 'year'],
      agency_25: ['month', 'year'],
    });
    expect(agencyOffer({ STRIPE_AGENCY_25_MONTHLY_PRICE_ID: 'price_a25_m' })).toEqual({
      agency_10: [],
      agency_25: ['month'],
    });
    expect(agencyOffer({})).toEqual({ agency_10: [], agency_25: [] });
  });

  it('tell an agency price from any other', () => {
    expect(agencyPlanOfPrice('price_a25_y', ALL)).toEqual({
      preset: 'agency_25',
      interval: 'year',
    });
    expect(agencyPlanOfPrice('price_growth_month', ALL)).toBeNull();
    expect(agencyPlanOfPrice(undefined, ALL)).toBeNull();
    expect(agencyPlanOfPrice('price_a10_m', {})).toBeNull();
  });
});

describe('the agency Checkout', () => {
  const params = agencyCheckoutParams({
    customerId: 'cus1',
    organizationId: 'org1',
    userId: 'u1',
    preset: 'agency_25',
    priceId: 'price_a25_m',
    appUrl: 'https://app.example.com',
  });

  it('subscribes to the agency price, billed from today with a card', () => {
    expect(params.mode).toBe('subscription');
    expect(params.customer).toBe('cus1');
    expect(params.line_items).toEqual([{ price: 'price_a25_m', quantity: 1 }]);
    expect(params.payment_method_collection).toBe('always');
  });

  it('has no trial, no discount and no promotion code box', () => {
    expect(params.subscription_data).not.toHaveProperty('trial_period_days');
    expect(params.subscription_data).not.toHaveProperty('trial_end');
    expect(params).not.toHaveProperty('discounts');
    expect(params).not.toHaveProperty('allow_promotion_codes');
  });

  it('names the plan in the subscription metadata, as a staff assignment does', () => {
    expect(params.subscription_data?.metadata).toEqual({
      organization_id: 'org1',
      plan_id: 'enterprise',
      contract_plan: 'agency_25',
      checkout_user_id: 'u1',
    });
  });

  it('returns through the success page, and to Billing when left', () => {
    expect(params.success_url).toBe(
      'https://app.example.com/api/stripe/success?session_id={CHECKOUT_SESSION_ID}',
    );
    expect(params.cancel_url).toMatch(
      /^https:\/\/app\.example\.com\/dashboard\/settings\/billing\?/,
    );
  });
});

describe('the switch to an agency plan', () => {
  const base = {
    organizationId: 'org1',
    preset: 'agency_10' as const,
    priceId: 'price_a10_m',
    itemId: 'si_plan',
  };

  it('charges a paid plan the prorated difference now, and changes nothing if it fails', () => {
    const params = agencySwitchParams({ ...base, trialing: false });
    expect(params.proration_behavior).toBe('always_invoice');
    expect(params.payment_behavior).toBe('error_if_incomplete');
    expect(params).not.toHaveProperty('trial_end');
  });

  it('ends a trial today and charges its first period at once, at full price', () => {
    const params = agencySwitchParams({ ...base, trialing: true });
    expect(params.trial_end).toBe('now');
    expect(params.proration_behavior).toBe('none');
    expect(params.payment_behavior).toBe('error_if_incomplete');
  });

  it('takes every discount off, the plan item’s too, and keeps the add-on changes', () => {
    const params = agencySwitchParams({
      ...base,
      trialing: true,
      extraItems: [{ id: 'si_pack', deleted: true }],
    });
    expect(params.discounts).toBe('');
    expect(params.items).toEqual([
      { id: 'si_plan', price: 'price_a10_m', discounts: '' },
      { id: 'si_pack', deleted: true },
    ]);
  });

  it('names the plan and drops the marks of a trial without a card and of its offer', () => {
    const params = agencySwitchParams({ ...base, trialing: false });
    expect(params.metadata).toEqual({
      organization_id: 'org1',
      plan_id: 'enterprise',
      contract_plan: 'agency_10',
      no_card_trial: '',
      first_month_promotion_code: '',
    });
    expect(params.cancel_at_period_end).toBe(false);
    expect(params.expand).toEqual(['latest_invoice']);
  });

  it('makes a card added for it the subscription’s own', () => {
    expect(
      agencySwitchParams({ ...base, trialing: true, paymentMethod: 'pm_1' }).default_payment_method,
    ).toBe('pm_1');
    expect(agencySwitchParams({ ...base, trialing: true })).not.toHaveProperty(
      'default_payment_method',
    );
  });
});

describe('when an agency plan opens', () => {
  const sub = (status: string, invoice: unknown, metadata?: Record<string, string>) =>
    ({
      status,
      metadata: metadata ?? {
        organization_id: 'org1',
        plan_id: 'enterprise',
        contract_plan: 'agency_25',
      },
      latest_invoice: invoice,
    }) as never;

  it('on an active subscription whose latest invoice is paid', () => {
    expect(paidAgencyPreset(sub('active', { status: 'paid' }))).toBe('agency_25');
  });

  it('never while its latest invoice is open, processing or unread', () => {
    expect(paidAgencyPreset(sub('active', { status: 'open' }))).toBeNull();
    expect(paidAgencyPreset(sub('incomplete', { status: 'open' }))).toBeNull();
    expect(paidAgencyPreset(sub('active', 'in_1'))).toBeNull();
    expect(paidAgencyPreset(sub('active', null))).toBeNull();
  });

  it('never on a trial, a payment being retried or an ended subscription', () => {
    for (const status of ['trialing', 'past_due', 'unpaid', 'canceled', 'incomplete_expired']) {
      expect(paidAgencyPreset(sub(status, { status: 'paid' }))).toBeNull();
    }
  });

  it('never for a subscription that names no agency plan', () => {
    expect(
      paidAgencyPreset(
        sub('active', { status: 'paid' }, { plan_id: 'growth', contract_plan: 'agency_10' }),
      ),
    ).toBeNull();
    expect(
      paidAgencyPreset(sub('active', { status: 'paid' }, { plan_id: 'enterprise' })),
    ).toBeNull();
    expect(
      paidAgencyPreset(
        sub('active', { status: 'paid' }, { plan_id: 'enterprise', contract_plan: 'x' }),
      ),
    ).toBeNull();
  });
});
