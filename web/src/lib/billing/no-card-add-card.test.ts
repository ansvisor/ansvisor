import { beforeEach, describe, expect, it, vi } from 'vitest';

const stripe = vi.hoisted(() => ({
  subscriptions: { retrieve: vi.fn(), update: vi.fn() },
  customers: { retrieve: vi.fn(), update: vi.fn() },
  checkout: { sessions: { retrieve: vi.fn() } },
}));
const org = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
}));

vi.mock('@/lib/stripe', () => ({
  stripe,
  priceIdFor: (planId: string, interval: string) => `price_${planId}_${interval}`,
}));
vi.mock('@/lib/supabase/admin', () => {
  // A read ends in single(); a write, the card's claim among them, answers
  // the organization's row, so the claim holds.
  const chain = {
    select: () => chain,
    update: () => chain,
    eq: () => chain,
    is: () => chain,
    single: async () => ({ data: org.row }),
    then: (resolve: (value: unknown) => unknown) => resolve({ data: [{ id: 'org1' }] }),
  };
  return { supabaseAdmin: { from: () => chain } };
});
vi.mock('@/lib/plan-engines', () => ({ alignPromptsToPlanForOrg: vi.fn() }));
vi.mock('@/lib/posthog-server', () => ({ capturePostHog: vi.fn(async () => undefined) }));
vi.mock('./promo-code', () => ({ findPromotionCode: vi.fn(async () => ({ id: 'promo_first' })) }));
// The extension (00655) has its own tests (no-card-extend.test.ts).
const extend = vi.hoisted(() => ({
  extendNoCardTrial: vi.fn(),
  afterExtension: vi.fn(async () => undefined),
}));
vi.mock('./no-card-extend', () => extend);
// An agency plan opens through its own opener, only once paid (agency PR 1).
const openAgencyPlan = vi.hoisted(() => vi.fn());
vi.mock('./agency-open', () => ({ openAgencyPlan }));

const { addCardSessionParams, extendNoCardTrialOnSavedCard, finishAddCard, startNoCardPlanNow } =
  await import('./no-card-add-card');

/** The trial's subscription: Starter monthly, trialing until its end. */
const trialSubscription = (status = 'trialing') => ({
  id: 'sub1',
  status,
  trial_end: 1_800_000_000,
  default_payment_method: null,
  items: {
    data: [
      {
        id: 'si1',
        metadata: {},
        price: { id: 'price_starter_month', metadata: {}, recurring: { interval: 'month' } },
      },
    ],
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  org.row = {
    id: 'org1',
    stripe_customer_id: 'cus1',
    stripe_subscription_id: 'sub1',
    subscription_status: 'trialing',
    trial_without_card: true,
    no_card_trial_card_at: '2026-12-04T10:00:00Z',
  };
  stripe.subscriptions.retrieve.mockResolvedValue(trialSubscription());
});

describe('choices', () => {
  it('keeps the plan and period chosen for a card saved for the trial’s end', () => {
    const params = addCardSessionParams({
      customerId: 'cus1',
      organizationId: 'org1',
      choice: { planId: 'growth', interval: 'year', start: 'later' },
      userId: 'u1',
      appUrl: 'https://app.test',
    });
    expect(params.metadata).toMatchObject({ plan_id: 'growth', interval: 'year', start: 'later' });
    expect(params.setup_intent_data?.metadata).toMatchObject({ plan_id: 'growth' });
  });

  it('takes the card in a setup-mode Checkout, the choice in its metadata', () => {
    const params = addCardSessionParams({
      customerId: 'cus1',
      organizationId: 'org1',
      choice: { planId: 'growth', interval: 'month', start: 'now' },
      userId: 'u1',
      appUrl: 'https://app.test',
    });
    expect(params).toMatchObject({
      mode: 'setup',
      customer: 'cus1',
      metadata: { no_card_add_card: 'true', plan_id: 'growth', start: 'now' },
      success_url: 'https://app.test/api/stripe/add-card?session_id={CHECKOUT_SESSION_ID}',
    });
  });
});

describe('startNoCardPlanNow', () => {
  it('never ends the trial with no card on file (Stripe would cancel it)', async () => {
    stripe.customers.retrieve.mockResolvedValue({
      invoice_settings: { default_payment_method: null },
    });
    expect(await startNoCardPlanNow('org1', { planId: 'growth', interval: 'month' })).toEqual({
      kind: 'payment_failed',
    });
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('charges the saved card today and ends the trial', async () => {
    stripe.customers.retrieve.mockResolvedValue({
      invoice_settings: { default_payment_method: 'pm1' },
    });
    stripe.subscriptions.update.mockResolvedValue({ status: 'active' });
    expect(await startNoCardPlanNow('org1', { planId: 'growth', interval: 'year' })).toEqual({
      kind: 'started',
      planId: 'growth',
    });
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub1',
      expect.objectContaining({
        trial_end: 'now',
        payment_behavior: 'error_if_incomplete',
        items: [{ id: 'si1', price: 'price_growth_year' }],
      }),
    );
  });

  it('keeps the trial when the card is declined', async () => {
    stripe.customers.retrieve.mockResolvedValue({
      invoice_settings: { default_payment_method: 'pm1' },
    });
    stripe.subscriptions.update.mockRejectedValue(new Error('card_declined'));
    expect(await startNoCardPlanNow('org1', { planId: 'starter', interval: 'month' })).toEqual({
      kind: 'payment_failed',
    });
  });

  it('does nothing for a trial with no saved card', async () => {
    org.row.no_card_trial_card_at = null;
    expect(await startNoCardPlanNow('org1', { planId: 'growth', interval: 'month' })).toBeNull();
  });
});

describe('startNoCardPlanNow, an agency plan (agency PR 1)', () => {
  beforeEach(() => {
    vi.stubEnv('STRIPE_AGENCY_25_ANNUAL_PRICE_ID', 'price_a25_y');
    stripe.customers.retrieve.mockResolvedValue({
      invoice_settings: { default_payment_method: 'pm1' },
    });
    stripe.subscriptions.update.mockResolvedValue({ id: 'sub1', status: 'active' });
    openAgencyPlan.mockResolvedValue({ opened: true, orgId: 'org1', preset: 'agency_25' });
  });

  it('ends the trial on the agency price, paid now at full price, and opens it once paid', async () => {
    expect(await startNoCardPlanNow('org1', { planId: 'agency_25', interval: 'year' })).toEqual({
      kind: 'started',
      planId: 'agency_25',
    });
    const params = stripe.subscriptions.update.mock.calls[0][1];
    expect(params).toMatchObject({
      items: [{ id: 'si1', price: 'price_a25_y', discounts: '' }],
      trial_end: 'now',
      proration_behavior: 'none',
      payment_behavior: 'error_if_incomplete',
      discounts: '',
      metadata: { plan_id: 'enterprise', contract_plan: 'agency_25', no_card_trial: '' },
    });
    expect(openAgencyPlan).toHaveBeenCalledWith({ id: 'sub1', status: 'active' }, 'add-card');
  });

  it('says pending while Stripe hasn’t confirmed the payment', async () => {
    openAgencyPlan.mockResolvedValue({ opened: false });
    expect(await startNoCardPlanNow('org1', { planId: 'agency_25', interval: 'year' })).toEqual({
      kind: 'pending',
    });
  });

  it('keeps the trial when the card is declined, opening nothing', async () => {
    stripe.subscriptions.update.mockRejectedValue(new Error('card_declined'));
    expect(await startNoCardPlanNow('org1', { planId: 'agency_25', interval: 'year' })).toEqual({
      kind: 'payment_failed',
    });
    expect(openAgencyPlan).not.toHaveBeenCalled();
  });

  it('changes nothing for a period with no agency price set', async () => {
    expect(await startNoCardPlanNow('org1', { planId: 'agency_10', interval: 'month' })).toEqual({
      kind: 'none',
    });
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });
});

describe('finishAddCard, a card saved for the trial’s end', () => {
  /** Checkout's finished setup session for `later`, the plan and period in its metadata. */
  const savedFor = (planId: string, interval: string) =>
    stripe.checkout.sessions.retrieve.mockResolvedValue({
      id: 'cs1',
      mode: 'setup',
      status: 'complete',
      customer: 'cus1',
      setup_intent: { payment_method: 'pm1' },
      metadata: {
        no_card_add_card: 'true',
        organization_id: 'org1',
        plan_id: planId,
        interval,
        start: 'later',
        user_id: 'u1',
      },
    });

  beforeEach(() => {
    org.row.no_card_trial_card_at = null;
    stripe.subscriptions.update.mockResolvedValue({ status: 'trialing' });
  });

  it('switches the trial to Growth monthly, with no proration, the trial left as it is', async () => {
    savedFor('growth', 'month');
    expect(await finishAddCard('cs1')).toEqual({ kind: 'saved' });
    expect(stripe.customers.update).toHaveBeenCalledWith('cus1', {
      invoice_settings: { default_payment_method: 'pm1' },
    });
    expect(stripe.subscriptions.update).toHaveBeenCalledTimes(1);
    const [id, params] = stripe.subscriptions.update.mock.calls[0];
    expect(id).toBe('sub1');
    expect(params).toEqual({
      default_payment_method: 'pm1',
      items: [{ id: 'si1', price: 'price_growth_month' }],
      proration_behavior: 'none',
      metadata: { plan_id: 'growth' },
      discounts: [{ promotion_code: 'promo_first' }],
    });
    // Never charged now: the trial isn't ended, nor its end moved.
    expect(params).not.toHaveProperty('trial_end');
    expect(params).not.toHaveProperty('payment_behavior');
  });

  it('switches it to Growth yearly with the same trial end, and no first-month offer', async () => {
    savedFor('growth', 'year');
    expect(await finishAddCard('cs1')).toEqual({ kind: 'saved' });
    expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub1', {
      default_payment_method: 'pm1',
      items: [{ id: 'si1', price: 'price_growth_year' }],
      proration_behavior: 'none',
      trial_end: 1_800_000_000,
      metadata: { plan_id: 'growth' },
    });
  });

  it('leaves the price alone for Starter monthly, the trial’s own', async () => {
    savedFor('starter', 'month');
    expect(await finishAddCard('cs1')).toEqual({ kind: 'saved' });
    expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub1', {
      default_payment_method: 'pm1',
      discounts: [{ promotion_code: 'promo_first' }],
    });
  });

  it('gives no first-month offer while it is off', async () => {
    vi.stubEnv('NEXT_PUBLIC_FIRST_MONTH_OFFER', 'off');
    savedFor('growth', 'month');
    await finishAddCard('cs1');
    expect(stripe.subscriptions.update.mock.calls[0][1]).not.toHaveProperty('discounts');
  });

  it('switches nothing on a subscription no longer trialing: only the card is saved', async () => {
    stripe.subscriptions.retrieve.mockResolvedValue(trialSubscription('active'));
    savedFor('growth', 'year');
    expect(await finishAddCard('cs1')).toEqual({ kind: 'saved' });
    const params = stripe.subscriptions.update.mock.calls[0][1];
    expect(params).toMatchObject({ default_payment_method: 'pm1' });
    expect(params).not.toHaveProperty('items');
    expect(params).not.toHaveProperty('metadata');
  });

  it('touches nothing for a session whose customer is not the organization’s', async () => {
    savedFor('growth', 'month');
    org.row.stripe_customer_id = 'cus_other';
    expect(await finishAddCard('cs1')).toEqual({ kind: 'none' });
    expect(stripe.customers.update).not.toHaveBeenCalled();
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });
});

describe('finishAddCard, a card that extends the trial (00655)', () => {
  const extendWith = () =>
    stripe.checkout.sessions.retrieve.mockResolvedValue({
      id: 'cs2',
      mode: 'setup',
      status: 'complete',
      customer: 'cus1',
      setup_intent: { payment_method: 'pm1' },
      metadata: {
        no_card_add_card: 'true',
        organization_id: 'org1',
        plan_id: 'growth',
        interval: 'month',
        start: 'extend',
        user_id: 'u1',
      },
    });

  beforeEach(() => {
    org.row.no_card_trial_card_at = null;
    org.row.no_card_trial_extended_at = null;
    extend.extendNoCardTrial.mockResolvedValue({
      kind: 'extended',
      endsAt: '2027-01-05T10:00:00Z',
    });
  });

  it('saves the card and extends the trial once, with its event and e-mail', async () => {
    extendWith();
    expect(await finishAddCard('cs2')).toEqual({ kind: 'extended' });
    expect(stripe.customers.update).toHaveBeenCalledWith('cus1', {
      invoice_settings: { default_payment_method: 'pm1' },
    });
    expect(extend.extendNoCardTrial).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'org1' }),
      { planId: 'growth', interval: 'month' },
      'pm1',
    );
    expect(extend.afterExtension).toHaveBeenCalledWith(expect.objectContaining({ id: 'org1' }), {
      userId: 'u1',
      planId: 'growth',
      interval: 'month',
      endsAt: '2027-01-05T10:00:00Z',
    });
  });

  it('extends nothing again for a trial extended already (the webhook after the return page)', async () => {
    extendWith();
    org.row.no_card_trial_extended_at = '2026-12-22T10:00:00Z';
    expect(await finishAddCard('cs2')).toEqual({ kind: 'extended' });
    expect(extend.extendNoCardTrial).not.toHaveBeenCalled();
    expect(extend.afterExtension).not.toHaveBeenCalled();
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('saves the card for the trial’s end when the extension can’t be had', async () => {
    extendWith();
    extend.extendNoCardTrial.mockResolvedValue({ kind: 'unavailable' });
    stripe.subscriptions.update.mockResolvedValue({ status: 'trialing' });
    expect(await finishAddCard('cs2')).toEqual({ kind: 'saved' });
    expect(extend.afterExtension).not.toHaveBeenCalled();
  });

  it('extends on a saved card with no Checkout, once', async () => {
    org.row.no_card_trial_card_at = '2026-12-04T10:00:00Z';
    expect(
      await extendNoCardTrialOnSavedCard('org1', { planId: 'starter', interval: 'month' }, 'u1'),
    ).toEqual({ kind: 'extended' });
    expect(extend.extendNoCardTrial).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'org1' }),
      { planId: 'starter', interval: 'month' },
      null,
    );
    org.row.no_card_trial_extended_at = '2026-12-22T10:00:00Z';
    expect(
      await extendNoCardTrialOnSavedCard('org1', { planId: 'starter', interval: 'month' }, 'u1'),
    ).toBeNull();
    expect(extend.extendNoCardTrial).toHaveBeenCalledTimes(1);
  });
});
