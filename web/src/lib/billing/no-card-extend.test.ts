import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The hybrid trial's one-time extension (00655): the trial's end moves to
 * 14 days from its start, once, whoever finishes it, and its event and
 * e-mail follow.
 */

const stripe = vi.hoisted(() => ({
  subscriptions: { retrieve: vi.fn(), update: vi.fn() },
  invoices: { createPreview: vi.fn() },
  customers: { retrieve: vi.fn() },
}));
/** One organization row; a write applies only where its filters hold, as Postgres would. */
const db = vi.hoisted(() => ({ row: {} as Record<string, unknown> }));

vi.mock('@/lib/stripe', () => ({
  stripe,
  priceIdFor: (planId: string, interval: string) => `price_${planId}_${interval}`,
}));
vi.mock('@/lib/supabase/admin', () => {
  const from = () => {
    let patch: Record<string, unknown> | null = null;
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    const run = () => {
      const hit = filters.every((f) => f(db.row));
      if (patch && hit) Object.assign(db.row, patch);
      return hit ? [{ ...db.row }] : [];
    };
    const chain = {
      select: () => chain,
      update: (values: Record<string, unknown>) => {
        patch = values;
        return chain;
      },
      eq: (key: string, value: unknown) => {
        filters.push((row) => row[key] === value);
        return chain;
      },
      is: (key: string, value: unknown) => {
        filters.push((row) => (row[key] ?? null) === value);
        return chain;
      },
      maybeSingle: async () => ({ data: run()[0] ?? null }),
      then: (resolve: (value: unknown) => unknown) => resolve({ data: run() }),
    };
    return chain;
  };
  return { supabaseAdmin: { from } };
});
const align = vi.hoisted(() => vi.fn());
vi.mock('@/lib/plan-engines', () => ({ alignPromptsToPlanForOrg: align }));
const capturePostHog = vi.hoisted(() => vi.fn(async () => ({ result: 'accepted' })));
vi.mock('@/lib/posthog-server', () => ({ capturePostHog }));
const askTrialBillingEmail = vi.hoisted(() =>
  vi.fn(async () => ({ result: 'accepted', reason: 'accepted' })),
);
vi.mock('./trial-billing-email', () => ({ askTrialBillingEmail }));

const { afterExtension, extendNoCardTrial, extendedTrialEnd } = await import('./no-card-extend');

const DAY = 24 * 60 * 60;
const TRIAL_START = 1_766_400_000;

const subscription = (overrides: Record<string, unknown> = {}) => ({
  id: 'sub1',
  status: 'trialing',
  trial_start: TRIAL_START,
  trial_end: TRIAL_START + 7 * DAY,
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
  ...overrides,
});

const trial = {
  id: 'org1',
  stripe_customer_id: 'cus1',
  stripe_subscription_id: 'sub1',
  no_card_trial_plan: 'starter',
};

beforeEach(() => {
  vi.clearAllMocks();
  db.row = {
    id: 'org1',
    trial_without_card: true,
    subscription_status: 'trialing',
    no_card_trial_plan: 'starter',
    no_card_trial_extended_at: null,
    subscription_ends_at: new Date((TRIAL_START + 7 * DAY) * 1000).toISOString(),
  };
  stripe.subscriptions.retrieve.mockResolvedValue(subscription());
  stripe.subscriptions.update.mockImplementation(
    async (_id: string, params: { trial_end: number }) =>
      subscription({ trial_end: params.trial_end }),
  );
});

describe('extendedTrialEnd', () => {
  it('is 14 days from the trial’s start, never from its current end', () => {
    expect(extendedTrialEnd(TRIAL_START)).toBe(TRIAL_START + 14 * DAY);
  });
});

describe('extendNoCardTrial', () => {
  it('moves the trial’s end 7 days, $0 today, on the card, for the plan chosen', async () => {
    const result = await extendNoCardTrial(trial, { planId: 'growth', interval: 'month' }, 'pm1');
    expect(result).toEqual({
      kind: 'extended',
      endsAt: new Date((TRIAL_START + 14 * DAY) * 1000).toISOString(),
    });
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub1',
      {
        default_payment_method: 'pm1',
        trial_end: TRIAL_START + 14 * DAY,
        proration_behavior: 'none',
        items: [{ id: 'si1', price: 'price_growth_month' }],
        metadata: { plan_id: 'growth', trial_extended: 'true' },
      },
      expect.objectContaining({ idempotencyKey: expect.stringContaining('no-card-extend-org1-') }),
    );
    // Recorded, the plan chosen kept for its limits, the new end for the band.
    expect(db.row.no_card_trial_extended_at).toEqual(expect.any(String));
    expect(db.row.no_card_trial_plan).toBe('growth');
    expect(db.row.subscription_ends_at).toBe(result.kind === 'extended' ? result.endsAt : null);
    expect(align).toHaveBeenCalledWith('org1', 'starter');
  });

  it('applies once: a second finisher (a webhook retry) changes nothing', async () => {
    await extendNoCardTrial(trial, { planId: 'starter', interval: 'month' }, 'pm1');
    const again = await extendNoCardTrial(trial, { planId: 'starter', interval: 'month' }, 'pm1');
    expect(again.kind).toBe('extended');
    expect(stripe.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it('is never used twice in a workspace', async () => {
    db.row.no_card_trial_extended_at = '2026-12-10T10:00:00Z';
    db.row.subscription_ends_at = null;
    await extendNoCardTrial(trial, { planId: 'growth', interval: 'month' }, 'pm2');
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(db.row.no_card_trial_plan).toBe('starter');
  });

  it('is not offered once the trial ended or with no card at all', async () => {
    db.row.subscription_status = 'canceled';
    expect(await extendNoCardTrial(trial, { planId: 'growth', interval: 'month' }, 'pm1')).toEqual({
      kind: 'unavailable',
    });
    db.row.subscription_status = 'trialing';
    expect(await extendNoCardTrial(trial, { planId: 'growth', interval: 'month' }, null)).toEqual({
      kind: 'unavailable',
    });
    // The claim was released: it can still be used.
    expect(db.row.no_card_trial_extended_at).toBeNull();
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('releases the claim when Stripe refuses, so it can be tried again', async () => {
    stripe.subscriptions.update.mockRejectedValueOnce(new Error('stripe down'));
    expect(await extendNoCardTrial(trial, { planId: 'growth', interval: 'month' }, 'pm1')).toEqual({
      kind: 'failed',
    });
    expect(db.row.no_card_trial_extended_at).toBeNull();
    expect(db.row.no_card_trial_plan).toBe('starter');
    expect(
      (await extendNoCardTrial(trial, { planId: 'growth', interval: 'month' }, 'pm1')).kind,
    ).toBe('extended');
  });

  it('extends on the card saved to the trial when none is given', async () => {
    stripe.subscriptions.retrieve.mockResolvedValue(
      subscription({ default_payment_method: 'pm_saved' }),
    );
    await extendNoCardTrial(trial, { planId: 'starter', interval: 'month' }, null);
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub1',
      expect.objectContaining({ default_payment_method: 'pm_saved' }),
      expect.anything(),
    );
  });
});

describe('afterExtension', () => {
  it('sends trial_extended to PostHog and asks for the e-mail with Stripe’s charge', async () => {
    stripe.invoices.createPreview.mockResolvedValue({ amount_due: 24900, currency: 'usd' });
    await afterExtension(trial, {
      userId: 'u1',
      planId: 'growth',
      interval: 'month',
      endsAt: '2027-01-05T10:00:00.000Z',
    });
    expect(capturePostHog).toHaveBeenCalledWith(
      'trial_extended',
      'u1',
      expect.objectContaining({ organization_id: 'org1', plan_id: 'growth' }),
    );
    expect(askTrialBillingEmail).toHaveBeenCalledWith({
      organizationId: 'org1',
      kind: 'extended',
      endsAt: '2027-01-05T10:00:00.000Z',
      amount: '$249.00',
    });
  });
});
