import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TRIAL_OFFER_METADATA_KEY, applyTrialFirstMonthOffer } from './trial-offer';

/**
 * The free trial's first-month offer goes on the subscription once it
 * exists, after its $0 invoice, so it discounts the first paid month.
 */

const update = vi.fn();
const client = { subscriptions: { update } } as unknown as Pick<Stripe, 'subscriptions'>;

const subscription = (
  over: Partial<Pick<Stripe.Subscription, 'status' | 'metadata' | 'discounts'>> = {},
) =>
  ({
    id: 'sub1',
    status: 'trialing',
    metadata: {
      organization_id: 'org1',
      plan_id: 'starter',
      [TRIAL_OFFER_METADATA_KEY]: 'promo_save50',
    },
    discounts: [],
    ...over,
  }) as Pick<Stripe.Subscription, 'id' | 'status' | 'metadata' | 'discounts'>;

beforeEach(() => {
  vi.clearAllMocks();
  update.mockResolvedValue({});
});

describe('applyTrialFirstMonthOffer', () => {
  it('puts the noted code on a trialing subscription, for its next invoice', async () => {
    expect(await applyTrialFirstMonthOffer(client, subscription())).toBe('applied');
    expect(update).toHaveBeenCalledWith('sub1', {
      discounts: [{ promotion_code: 'promo_save50' }],
    });
  });

  it('does nothing without a noted code, past the trial, or once a discount is on', async () => {
    const plain = subscription({ metadata: { organization_id: 'org1', plan_id: 'starter' } });
    expect(await applyTrialFirstMonthOffer(client, plain)).toBe('none');
    expect(await applyTrialFirstMonthOffer(client, subscription({ status: 'active' }))).toBe(
      'none',
    );
    // The webhook sent again: the code is on already.
    expect(await applyTrialFirstMonthOffer(client, subscription({ discounts: ['di_1'] }))).toBe(
      'none',
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('leaves the trial at the plan price when Stripe refuses the code now, and says so', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    update.mockRejectedValue(new Error('This promotion code has expired'));
    expect(await applyTrialFirstMonthOffer(client, subscription())).toBe('failed');
    expect(error).toHaveBeenCalled();
  });
});
