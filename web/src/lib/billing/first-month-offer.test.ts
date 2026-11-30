import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';
import { FIRST_MONTH_OFFER } from '@/config/plans';

/**
 * The first-month offer: who gets it (a new workspace's trial, a used trial
 * never paid for, never a customer who paid before, nothing while it's off),
 * the app's own coupon behind it, and the webhook's check that a
 * subscription promised it really carries it.
 */

const alert = vi.hoisted(() => vi.fn());
vi.mock('./billing-alert', () => ({ sendBillingAlert: alert }));

const {
  FIRST_MONTH_COUPON_ID,
  FIRST_MONTH_COUPON_PERCENT,
  FIRST_MONTH_COUPON_TTL_MS,
  carriesFirstMonthCoupon,
  resetFirstMonthCouponCache,
} = await import('./first-month-coupon');
const {
  checkFirstMonthDiscount,
  firstMonthCoupon,
  hasPaidBefore,
  isFirstMonthCouponError,
  resetFirstMonthAlerts,
  startOfferFor,
  withFirstMonthCoupon,
} = await import('./first-month-offer');

/** The plans' products, from their monthly prices. */
const PLAN_PRODUCTS = ['prod_growth', 'prod_starter'];
const coupon = {
  id: FIRST_MONTH_COUPON_ID,
  valid: true,
  percent_off: 50,
  duration: 'repeating',
  duration_in_months: 1,
  applies_to: { products: PLAN_PRODUCTS },
};
const missing = () => Object.assign(new Error('No such coupon'), { code: 'resource_missing' });
const carrying = { discounts: [{ id: 'di_1', source: { type: 'coupon', coupon } }] };

const stripe = {
  subscriptions: { list: vi.fn(), retrieve: vi.fn(), update: vi.fn() },
  invoices: { list: vi.fn() },
  coupons: { retrieve: vi.fn(), create: vi.fn() },
  prices: { retrieve: vi.fn() },
};
const client = stripe as unknown as Stripe;

beforeEach(() => {
  vi.clearAllMocks();
  resetFirstMonthCouponCache();
  resetFirstMonthAlerts();
  vi.stubEnv('STRIPE_STARTER_MONTHLY_PRICE_ID', 'price_starter_month');
  vi.stubEnv('STRIPE_GROWTH_MONTHLY_PRICE_ID', 'price_growth_month');
  stripe.prices.retrieve.mockImplementation(async (id: string) => ({
    id,
    product: id === 'price_starter_month' ? 'prod_starter' : 'prod_growth',
  }));
  stripe.coupons.retrieve.mockResolvedValue(coupon);
  stripe.subscriptions.list.mockResolvedValue({ data: [] });
  stripe.invoices.list.mockResolvedValue({ data: [] });
  alert.mockResolvedValue({ result: 'accepted', reason: 'accepted' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the app coupon', () => {
  it('takes what the configured offer says: 50%, one month, repeating', () => {
    expect(FIRST_MONTH_COUPON_PERCENT).toBe(FIRST_MONTH_OFFER.percentOff);
    expect(FIRST_MONTH_COUPON_ID).toBe('ansvisor_first_month_50_plan');
  });

  it('is read once, with its products, and remembered', async () => {
    expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
    expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
    expect(stripe.coupons.retrieve).toHaveBeenCalledTimes(1);
    expect(stripe.coupons.retrieve).toHaveBeenCalledWith(FIRST_MONTH_COUPON_ID, {
      expand: ['applies_to'],
    });
    expect(stripe.coupons.create).not.toHaveBeenCalled();
  });

  it('is created when Stripe has none, for the plans’ monthly products only', async () => {
    stripe.coupons.retrieve.mockRejectedValue(missing());
    stripe.coupons.create.mockResolvedValue(coupon);
    expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
    expect(stripe.prices.retrieve).toHaveBeenCalledWith('price_starter_month');
    expect(stripe.prices.retrieve).toHaveBeenCalledWith('price_growth_month');
    expect(stripe.coupons.create).toHaveBeenCalledWith(
      expect.objectContaining({
        id: FIRST_MONTH_COUPON_ID,
        percent_off: 50,
        duration: 'repeating',
        duration_in_months: 1,
        applies_to: { products: PLAN_PRODUCTS },
      }),
    );
  });

  it('is read again when another request made it first', async () => {
    stripe.coupons.retrieve.mockRejectedValueOnce(missing()).mockResolvedValueOnce(coupon);
    stripe.coupons.create.mockRejectedValue(
      Object.assign(new Error('exists'), { code: 'resource_already_exists' }),
    );
    expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
  });

  it.each([
    ['without a product restriction', { applies_to: undefined }],
    [
      'on other products (add-ons too)',
      { applies_to: { products: [...PLAN_PRODUCTS, 'prod_addon'] } },
    ],
    ['once, not repeating', { duration: 'once' }],
    ['at another percentage', { percent_off: 40 }],
  ])(
    'is never used when the coupon of that id is %s: no offer, one alert',
    async (_what, change) => {
      stripe.coupons.retrieve.mockResolvedValue({ ...coupon, ...change });
      expect(await firstMonthCoupon(client)).toBeNull();
      expect(await firstMonthCoupon(client)).toBeNull();
      expect(alert).toHaveBeenCalledTimes(1);
      expect(alert.mock.calls[0][0]).toBe('[billing] first-month coupon does not match');
      expect(stripe.coupons.create).not.toHaveBeenCalled();
      expect((await startOfferFor(client, null)).firstMonthOffer).toBe(false);
    },
  );

  it('makes no offer when the plans’ products cannot be read, nor without their prices', async () => {
    stripe.prices.retrieve.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'api' }));
    expect(await firstMonthCoupon(client)).toBeNull();
    vi.stubEnv('STRIPE_STARTER_MONTHLY_PRICE_ID', '');
    vi.stubEnv('STRIPE_GROWTH_MONTHLY_PRICE_ID', '');
    expect(await firstMonthCoupon(client)).toBeNull();
    expect(stripe.coupons.retrieve).not.toHaveBeenCalled();
  });

  it('is not trusted when Stripe is down, and not remembered', async () => {
    stripe.coupons.retrieve.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'api' }));
    expect(await firstMonthCoupon(client)).toBeNull();
    expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
    expect(alert).not.toHaveBeenCalled();
  });

  it('is checked in Stripe again after its time, so a dashboard change is noticed without a restart', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-30T10:00:00Z') });
    try {
      expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
      vi.advanceTimersByTime(FIRST_MONTH_COUPON_TTL_MS - 1000);
      expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
      expect(stripe.coupons.retrieve).toHaveBeenCalledTimes(1);
      // Remade in the dashboard at another percentage meanwhile: no longer used.
      stripe.coupons.retrieve.mockResolvedValue({ ...coupon, percent_off: 40 });
      vi.advanceTimersByTime(2000);
      expect(await firstMonthCoupon(client)).toBeNull();
      expect(stripe.coupons.retrieve).toHaveBeenCalledTimes(2);
      expect(FIRST_MONTH_COUPON_TTL_MS).toBe(10 * 60 * 1000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is seen on a subscription only through its expanded discounts', () => {
    expect(carriesFirstMonthCoupon(carrying as never)).toBe(true);
    expect(carriesFirstMonthCoupon({ discounts: ['di_1'] })).toBe(false);
    expect(carriesFirstMonthCoupon({ discounts: [] })).toBe(false);
    expect(
      carriesFirstMonthCoupon({
        discounts: [{ source: { coupon: 'ansvisor_first_month_50' } }],
      } as never),
    ).toBe(false);
  });
});

describe('a Stripe call with the coupon', () => {
  const noSuchCoupon = () =>
    Object.assign(new Error(`No such coupon: '${FIRST_MONTH_COUPON_ID}'`), {
      code: 'resource_missing',
      param: 'discounts[0][coupon]',
    });

  it('tells the coupon’s own refusals from any other error', () => {
    expect(isFirstMonthCouponError(noSuchCoupon(), FIRST_MONTH_COUPON_ID)).toBe(true);
    expect(
      isFirstMonthCouponError(
        Object.assign(new Error(`Coupon ${FIRST_MONTH_COUPON_ID} is no longer valid.`), {
          code: 'coupon_expired',
        }),
        FIRST_MONTH_COUPON_ID,
      ),
    ).toBe(true);
    // Another missing thing (the customer), a declined card, Stripe down: not the coupon.
    expect(
      isFirstMonthCouponError(
        Object.assign(new Error("No such customer: 'cus_1'"), {
          code: 'resource_missing',
          param: 'customer',
        }),
        FIRST_MONTH_COUPON_ID,
      ),
    ).toBe(false);
    expect(
      isFirstMonthCouponError(
        Object.assign(new Error('Your card was declined.'), { code: 'card_declined' }),
        FIRST_MONTH_COUPON_ID,
      ),
    ).toBe(false);
    expect(isFirstMonthCouponError(new Error('down'), FIRST_MONTH_COUPON_ID)).toBe(false);
  });

  it('runs with the coupon, and without one when there is none', async () => {
    const run = vi.fn(async (c: string | null) => c);
    expect(await withFirstMonthCoupon(client, FIRST_MONTH_COUPON_ID, run)).toBe(
      FIRST_MONTH_COUPON_ID,
    );
    expect(await withFirstMonthCoupon(client, null, run)).toBeNull();
    expect(run).toHaveBeenCalledTimes(2);
    expect(stripe.coupons.retrieve).not.toHaveBeenCalled();
  });

  it('forgets a refused coupon, makes it again once, and retries with it', async () => {
    expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
    // Deleted in the dashboard.
    stripe.coupons.retrieve.mockRejectedValue(missing());
    stripe.coupons.create.mockResolvedValue(coupon);
    const run = vi
      .fn<(c: string | null) => Promise<string>>()
      .mockRejectedValueOnce(noSuchCoupon())
      .mockResolvedValue('ok');
    expect(await withFirstMonthCoupon(client, FIRST_MONTH_COUPON_ID, run)).toBe('ok');
    expect(run.mock.calls).toEqual([[FIRST_MONTH_COUPON_ID], [FIRST_MONTH_COUPON_ID]]);
    expect(stripe.coupons.create).toHaveBeenCalledTimes(1);
    expect(alert).not.toHaveBeenCalled();
  });

  it('goes on without the offer when it is refused again, alerted once', async () => {
    const run = vi
      .fn<(c: string | null) => Promise<string>>()
      .mockRejectedValueOnce(noSuchCoupon())
      .mockRejectedValueOnce(noSuchCoupon())
      .mockResolvedValue('full price');
    expect(await withFirstMonthCoupon(client, FIRST_MONTH_COUPON_ID, run)).toBe('full price');
    expect(run.mock.calls).toEqual([[FIRST_MONTH_COUPON_ID], [FIRST_MONTH_COUPON_ID], [null]]);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][0]).toBe('[billing] first-month coupon refused');
  });

  it('goes on without the offer when a mismatched coupon now holds the id', async () => {
    stripe.coupons.retrieve.mockResolvedValue({ ...coupon, percent_off: 40 });
    const run = vi
      .fn<(c: string | null) => Promise<string>>()
      .mockRejectedValueOnce(noSuchCoupon())
      .mockResolvedValue('full price');
    expect(await withFirstMonthCoupon(client, FIRST_MONTH_COUPON_ID, run)).toBe('full price');
    expect(run.mock.calls).toEqual([[FIRST_MONTH_COUPON_ID], [null]]);
    expect(stripe.coupons.create).not.toHaveBeenCalled();
  });

  it('throws any other error as it came, without a retry', async () => {
    const declined = Object.assign(new Error('Your card was declined.'), { code: 'card_declined' });
    const run = vi.fn<(c: string | null) => Promise<string>>().mockRejectedValue(declined);
    await expect(withFirstMonthCoupon(client, FIRST_MONTH_COUPON_ID, run)).rejects.toBe(declined);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('who gets the offer', () => {
  it('a new workspace: the trial, with the offer', async () => {
    expect(await startOfferFor(client, null)).toEqual({
      trialAvailable: true,
      firstMonthOffer: true,
    });
    // Nothing paid without a subscription: the invoices aren't read.
    expect(stripe.invoices.list).not.toHaveBeenCalled();
  });

  it('the trial used, never paid: no trial, the offer on Monthly', async () => {
    stripe.invoices.list.mockResolvedValue({ data: [{ amount_paid: 0 }] });
    expect(await startOfferFor(client, 'cus_1', true)).toEqual({
      trialAvailable: false,
      firstMonthOffer: true,
    });
    expect(stripe.invoices.list).toHaveBeenCalledWith({
      customer: 'cus_1',
      status: 'paid',
      limit: 100,
    });
  });

  it('paid before: no trial and no offer', async () => {
    stripe.subscriptions.list.mockResolvedValue({ data: [{ id: 'sub_old' }] });
    stripe.invoices.list.mockResolvedValue({ data: [{ amount_paid: 0 }, { amount_paid: 4900 }] });
    expect(await startOfferFor(client, 'cus_1')).toEqual({
      trialAvailable: false,
      firstMonthOffer: false,
    });
    expect(stripe.coupons.retrieve).not.toHaveBeenCalled();
  });

  it('nobody while the offer is off', async () => {
    vi.stubEnv('NEXT_PUBLIC_FIRST_MONTH_OFFER', 'off');
    expect(await startOfferFor(client, null)).toEqual({
      trialAvailable: true,
      firstMonthOffer: false,
    });
    expect(stripe.coupons.retrieve).not.toHaveBeenCalled();
  });

  it('nobody when the coupon cannot be made sure of: no promise without the discount', async () => {
    stripe.coupons.retrieve.mockRejectedValue(Object.assign(new Error('x'), { code: 'api' }));
    expect((await startOfferFor(client, null)).firstMonthOffer).toBe(false);
  });

  it('nobody, and never an error, when Stripe cannot list the invoices', async () => {
    stripe.invoices.list.mockRejectedValue(Object.assign(new Error('x'), { code: 'api_error' }));
    expect(await startOfferFor(client, 'cus_1', true)).toEqual({
      trialAvailable: false,
      firstMonthOffer: false,
    });
    expect(stripe.coupons.retrieve).not.toHaveBeenCalled();
    expect(vi.mocked(console.error).mock.calls.map((c) => String(c[0]))).toContain(
      '[billing] first-month offer skipped: Stripe unreadable (api_error)',
    );
  });

  it('counts only money taken as paid', async () => {
    expect(await hasPaidBefore(client, null)).toBe(false);
    stripe.invoices.list.mockResolvedValue({ data: [{ amount_paid: 0 }] });
    expect(await hasPaidBefore(client, 'cus_1')).toBe(false);
    stripe.invoices.list.mockResolvedValue({ data: [{ amount_paid: 2450 }] });
    expect(await hasPaidBefore(client, 'cus_1')).toBe(true);
  });
});

describe('the self-check after Checkout', () => {
  const promised = (extra: object = {}) => ({
    id: 'sub_1',
    status: 'trialing',
    metadata: { first_month_offer: 'yes' },
    items: { data: [{ price: { recurring: { interval: 'month' } } }] },
    discounts: [],
    ...extra,
  });

  it('leaves a subscription that was not promised the offer alone', async () => {
    stripe.subscriptions.retrieve.mockResolvedValue({ ...promised(), metadata: {} });
    expect(await checkFirstMonthDiscount(client, 'sub_1')).toBe('not_promised');
    expect(stripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_1', {
      expand: ['discounts'],
    });
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('is content when the discount is there', async () => {
    stripe.subscriptions.retrieve.mockResolvedValue(promised(carrying));
    expect(await checkFirstMonthDiscount(client, 'sub_1')).toBe('present');
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('attaches a missing discount', async () => {
    stripe.subscriptions.retrieve.mockResolvedValue(promised());
    expect(await checkFirstMonthDiscount(client, 'sub_1')).toBe('attached');
    expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', {
      discounts: [{ coupon: FIRST_MONTH_COUPON_ID }],
    });
    expect(alert).not.toHaveBeenCalled();
  });

  it('logs and alerts when it cannot be attached, and never throws', async () => {
    stripe.subscriptions.retrieve.mockResolvedValue(promised());
    stripe.subscriptions.update.mockRejectedValue(new Error('Stripe down'));
    expect(await checkFirstMonthDiscount(client, 'sub_1')).toBe('missing');
    expect(vi.mocked(console.error).mock.calls.map((c) => String(c[0]))).toContain(
      '[billing] first-month discount missing sub=sub_1',
    );
    expect(alert).toHaveBeenCalledWith(
      '[billing] first-month discount missing',
      expect.stringContaining('sub_1'),
    );
  });

  it('attaches a coupon made again when the remembered one was deleted', async () => {
    expect(await firstMonthCoupon(client)).toBe(FIRST_MONTH_COUPON_ID);
    stripe.subscriptions.retrieve.mockResolvedValue(promised());
    stripe.subscriptions.update
      .mockRejectedValueOnce(
        Object.assign(new Error(`No such coupon: '${FIRST_MONTH_COUPON_ID}'`), {
          code: 'resource_missing',
        }),
      )
      .mockResolvedValue({});
    stripe.coupons.retrieve.mockRejectedValue(missing());
    stripe.coupons.create.mockResolvedValue(coupon);
    expect(await checkFirstMonthDiscount(client, 'sub_1')).toBe('attached');
    expect(stripe.subscriptions.update).toHaveBeenCalledTimes(2);
    expect(stripe.coupons.create).toHaveBeenCalledTimes(1);
  });

  it('never puts it on a year', async () => {
    stripe.subscriptions.retrieve.mockResolvedValue(
      promised({ items: { data: [{ price: { recurring: { interval: 'year' } } }] } }),
    );
    expect(await checkFirstMonthDiscount(client, 'sub_1')).toBe('skipped');
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('gives up quietly when the subscription cannot be read', async () => {
    stripe.subscriptions.retrieve.mockRejectedValue(new Error('down'));
    expect(await checkFirstMonthDiscount(client, 'sub_1')).toBe('skipped');
  });
});
