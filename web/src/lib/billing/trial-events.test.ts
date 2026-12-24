import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The trial's and the plan's PostHog events from Stripe's webhook: which
 * Stripe event is which, what they carry, who they are sent as, and that a
 * webhook sent again is the same PostHog event.
 */

const admin = vi.hoisted(() => ({
  row: { id: 'admin1' } as { id: string } | null,
  error: null as { message: string } | null,
  filters: [] as [string, unknown][],
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      admin.filters.push(['from', table]);
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          admin.filters.push([column, value]);
          return query;
        },
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: admin.row, error: admin.error }),
      };
      return query;
    },
  },
}));

const capture = vi.hoisted(() => vi.fn());
vi.mock('@/lib/posthog-server', () => ({ capturePostHog: capture }));

const { billingEventOf, dedupeUuid, sendBillingEvent, BILLING_EVENTS } =
  await import('./trial-events');

const TRIAL_END = 1_800_000_000;

/** A Stripe subscription: Growth, monthly, from org1's Checkout by u1. */
const sub = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'sub1',
    status: 'trialing',
    metadata: { organization_id: 'org1', plan_id: 'growth', checkout_user_id: 'u1' },
    items: { data: [{ price: { recurring: { interval: 'month' } } }] },
    trial_end: TRIAL_END,
    discounts: [],
    cancel_at_period_end: false,
    canceled_at: null,
    ended_at: null,
    ...overrides,
  }) as never;

const stripeEvent = (type: string, previous?: Record<string, unknown>) => ({
  id: 'evt_1',
  type,
  created: 1_790_000_000,
  data: previous ? { previous_attributes: previous } : {},
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test');
  admin.row = { id: 'admin1' };
  admin.error = null;
  admin.filters = [];
  capture.mockResolvedValue({ result: 'accepted', reason: 'accepted' });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('billingEventOf: a finished Checkout', () => {
  it('is trial_started for a trialing subscription, with its end and the first-month offer', () => {
    expect(billingEventOf(stripeEvent('checkout.session.completed'), sub())).toEqual({
      name: 'trial_started',
      properties: {
        organization_id: 'org1',
        plan_id: 'growth',
        interval: 'month',
        trial_end: new Date(TRIAL_END * 1000).toISOString(),
        has_first_month_offer: false,
      },
    });
    const withOffer = sub({
      metadata: {
        organization_id: 'org1',
        plan_id: 'growth',
        first_month_promotion_code: 'promo_save50',
      },
    });
    expect(
      billingEventOf(stripeEvent('checkout.session.completed'), withOffer)?.properties,
    ).toMatchObject({ has_first_month_offer: true });
  });

  it('is plan_purchased for a plan paid at once (buy now, annual)', () => {
    const paid = sub({
      status: 'active',
      trial_end: null,
      discounts: ['di_1'],
      items: { data: [{ price: { recurring: { interval: 'year' } } }] },
    });
    expect(billingEventOf(stripeEvent('checkout.session.completed'), paid)).toEqual({
      name: 'plan_purchased',
      properties: {
        organization_id: 'org1',
        plan_id: 'growth',
        interval: 'year',
        has_discount: true,
        source: 'checkout',
      },
    });
  });

  it('is nothing while a delayed payment is still open', () => {
    expect(
      billingEventOf(stripeEvent('checkout.session.completed'), sub({ status: 'incomplete' })),
    ).toBeNull();
  });

  it('takes the organization the webhook found when the metadata names none', () => {
    const bare = sub({ metadata: {} });
    expect(
      billingEventOf(stripeEvent('checkout.session.completed'), bare, 'org2')?.properties,
    ).toMatchObject({ organization_id: 'org2', plan_id: null });
  });
});

describe('billingEventOf: an updated subscription', () => {
  const updated = (previous: Record<string, unknown>, overrides = {}) =>
    billingEventOf(stripeEvent('customer.subscription.updated', previous), sub(overrides));

  it('is trial_converted when a trial becomes active, with whether a discount applied', () => {
    expect(updated({ status: 'trialing' }, { status: 'active', discounts: ['di_1'] })).toEqual({
      name: 'trial_converted',
      properties: {
        organization_id: 'org1',
        plan_id: 'growth',
        interval: 'month',
        has_discount: true,
      },
    });
    expect(updated({ status: 'trialing' }, { status: 'active' })?.properties).toMatchObject({
      has_discount: false,
    });
  });

  it('is plan_purchased when a delayed payment goes through', () => {
    expect(updated({ status: 'incomplete' }, { status: 'active', trial_end: null })).toMatchObject({
      name: 'plan_purchased',
      properties: { source: 'delayed_payment' },
    });
  });

  it('is trial_canceled, scheduled, when a trial is set to cancel at its end', () => {
    expect(updated({ cancel_at_period_end: false }, { cancel_at_period_end: true })).toEqual({
      name: 'trial_canceled',
      properties: {
        organization_id: 'org1',
        plan_id: 'growth',
        interval: 'month',
        trial_end: new Date(TRIAL_END * 1000).toISOString(),
        when: 'scheduled',
      },
    });
  });

  it('is nothing for a paid plan set to cancel, a resumed trial, a renewal or a failed first charge', () => {
    expect(
      updated({ cancel_at_period_end: false }, { status: 'active', cancel_at_period_end: true }),
    ).toBeNull();
    expect(updated({ cancel_at_period_end: true }, { cancel_at_period_end: false })).toBeNull();
    expect(updated({ items: {} }, { status: 'active' })).toBeNull();
    expect(updated({ status: 'trialing' }, { status: 'past_due' })).toBeNull();
    expect(updated({ metadata: {} })).toBeNull();
  });
});

describe('billingEventOf: a deleted subscription', () => {
  const deleted = (overrides: Record<string, unknown>) =>
    billingEventOf(
      stripeEvent('customer.subscription.deleted'),
      sub({ status: 'canceled', ...overrides }),
    );

  it('is trial_canceled, ended, for a trial canceled at once', () => {
    expect(deleted({ ended_at: TRIAL_END - 86_400 })).toMatchObject({
      name: 'trial_canceled',
      properties: { when: 'ended' },
    });
  });

  it('is nothing for a trial set to cancel (counted when set), or a plan that ended after its trial', () => {
    expect(deleted({ ended_at: TRIAL_END, cancel_at_period_end: true })).toBeNull();
    expect(deleted({ ended_at: TRIAL_END + 86_400 * 30 })).toBeNull();
    expect(deleted({ trial_end: null, ended_at: TRIAL_END })).toBeNull();
  });
});

describe('billingEventOf: other events', () => {
  it('is nothing for invoices and the trial reminder', () => {
    for (const type of [
      'invoice.payment_succeeded',
      'invoice.payment_failed',
      'customer.subscription.trial_will_end',
    ]) {
      expect(billingEventOf(stripeEvent(type, { status: 'trialing' }), sub())).toBeNull();
    }
  });
});

describe('dedupeUuid', () => {
  it('is the same for the same Stripe event, and differs between events', () => {
    const uuid = dedupeUuid('evt_1', 'trial_started');
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(dedupeUuid('evt_1', 'trial_started')).toBe(uuid);
    expect(dedupeUuid('evt_2', 'trial_started')).not.toBe(uuid);
    expect(dedupeUuid('evt_1', 'plan_purchased')).not.toBe(uuid);
  });
});

describe('sendBillingEvent', () => {
  it('sends as the user who started the Checkout, deduped by the Stripe event', async () => {
    await sendBillingEvent(stripeEvent('checkout.session.completed'), sub());
    expect(capture).toHaveBeenCalledTimes(1);
    const [name, distinctId, properties, options] = capture.mock.calls[0];
    expect(name).toBe(BILLING_EVENTS.trialStarted);
    expect(distinctId).toBe('u1');
    expect(properties).toMatchObject({ organization_id: 'org1', plan_id: 'growth' });
    expect(options).toEqual({
      uuid: dedupeUuid('evt_1', 'trial_started'),
      timestamp: new Date(1_790_000_000 * 1000).toISOString(),
    });
    // The same delivery again: the same PostHog event.
    await sendBillingEvent(stripeEvent('checkout.session.completed'), sub());
    expect(capture.mock.calls[1][3]).toEqual(options);
    expect(admin.filters).toEqual([]);
  });

  it('sends as the organization’s first admin when the Checkout’s user is not known', async () => {
    const older = sub({ metadata: { organization_id: 'org1', plan_id: 'growth' } });
    await sendBillingEvent(stripeEvent('customer.subscription.updated', { status: 'trialing' }), {
      ...(older as object),
      status: 'active',
    } as never);
    expect(capture.mock.calls[0][0]).toBe('trial_converted');
    expect(capture.mock.calls[0][1]).toBe('admin1');
    expect(admin.filters).toEqual([
      ['from', 'profiles'],
      ['organization_id', 'org1'],
      ['role', 'admin'],
    ]);
  });

  it('sends nothing without a person, an organization, a key, or an event', async () => {
    admin.row = null;
    await sendBillingEvent(
      stripeEvent('checkout.session.completed'),
      sub({ metadata: { organization_id: 'org1' } }),
    );
    await sendBillingEvent(stripeEvent('checkout.session.completed'), sub({ metadata: {} }));
    await sendBillingEvent(stripeEvent('invoice.payment_succeeded'), sub());
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', '');
    await sendBillingEvent(stripeEvent('checkout.session.completed'), sub());
    expect(capture).not.toHaveBeenCalled();
  });

  it('never throws: a failed read or a refused capture is logged, with no e-mail or name', async () => {
    admin.error = { message: 'db down' };
    await expect(
      sendBillingEvent(
        stripeEvent('checkout.session.completed'),
        sub({ metadata: { organization_id: 'org1' } }),
      ),
    ).resolves.toBeUndefined();
    capture.mockResolvedValueOnce({ result: 'unknown', reason: 'unknown:TimeoutError' });
    await expect(
      sendBillingEvent(stripeEvent('checkout.session.completed'), sub()),
    ).resolves.toBeUndefined();
    capture.mockRejectedValueOnce(new Error('boom'));
    await expect(
      sendBillingEvent(stripeEvent('checkout.session.completed'), sub()),
    ).resolves.toBeUndefined();
    const lines = vi.mocked(console.warn).mock.calls.map(([line]) => String(line));
    expect(lines).toEqual([
      '[billing-events] failed: admin read failed: db down sub=sub1 (webhook goes on)',
      '[billing-events] posthog_unknown:TimeoutError: trial_started sub=sub1',
      '[billing-events] failed: boom sub=sub1 (webhook goes on)',
    ]);
  });
});
