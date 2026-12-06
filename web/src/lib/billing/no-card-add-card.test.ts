import { beforeEach, describe, expect, it, vi } from 'vitest';

const stripe = vi.hoisted(() => ({
  subscriptions: { retrieve: vi.fn(), update: vi.fn() },
  customers: { retrieve: vi.fn() },
}));
const org = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
}));

vi.mock('@/lib/stripe', () => ({ stripe, priceIdFor: () => 'price_growth_month' }));
vi.mock('@/lib/supabase/admin', () => {
  const chain = {
    select: () => chain,
    update: () => chain,
    eq: () => chain,
    single: async () => ({ data: org.row }),
  };
  return { supabaseAdmin: { from: () => chain } };
});
vi.mock('@/lib/plan-engines', () => ({ alignPromptsToPlanForOrg: vi.fn() }));
vi.mock('@/lib/posthog-server', () => ({ capturePostHog: vi.fn() }));

const { addCardSessionParams, normalizeChoice, startNoCardPlanNow } =
  await import('./no-card-add-card');

beforeEach(() => {
  vi.clearAllMocks();
  org.row = {
    id: 'org1',
    stripe_customer_id: 'cus1',
    stripe_subscription_id: 'sub1',
    subscription_status: 'trialing',
    trial_without_card: true,
    no_card_trial_card_at: '2026-12-04T10:00:00Z',
  };
  stripe.subscriptions.retrieve.mockResolvedValue({
    id: 'sub1',
    default_payment_method: null,
    items: { data: [{ id: 'si1', metadata: {}, price: { id: 'price_starter', metadata: {} } }] },
  });
});

describe('choices', () => {
  it('starts a saved card as Starter monthly at the end, whatever was asked', () => {
    expect(normalizeChoice({ planId: 'growth', interval: 'year', start: 'later' })).toEqual({
      planId: 'starter',
      interval: 'month',
      start: 'later',
    });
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
        items: [{ id: 'si1', price: 'price_growth_month' }],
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
