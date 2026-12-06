import type Stripe from 'stripe';

/**
 * The first-month offer on the free trial: a trial that turns into a plan
 * pays its first paid month with the offer (SAVE50: 50% off), then the
 * plan's price.
 *
 * Checkout can't apply it itself. A trial's subscription starts with a $0
 * invoice, and a coupon that lasts `once` is used up on the first invoice
 * there is: the free one. So Checkout only notes the checked promotion code
 * on the subscription (this metadata key), and once the subscription exists
 * (checkout.session.completed), the code goes on it. Stripe makes no invoice
 * for that; the discount waits for the next one, the first paid month.
 */
export const TRIAL_OFFER_METADATA_KEY = 'first_month_promotion_code';

export type TrialOfferResult = 'applied' | 'none' | 'failed';

/**
 * Puts the promotion code Checkout noted on a trialing subscription, once:
 * nothing for a subscription without one, past its trial, or that holds a
 * discount already (a webhook sent again). A code Stripe refuses now (used
 * up or ended since) leaves the trial at the plan's price, logged: the
 * webhook still answers, so Stripe doesn't send the event for days.
 */
export async function applyTrialFirstMonthOffer(
  client: Pick<Stripe, 'subscriptions'>,
  subscription: Pick<Stripe.Subscription, 'id' | 'status' | 'metadata' | 'discounts'>,
): Promise<TrialOfferResult> {
  const promotionCode = subscription.metadata?.[TRIAL_OFFER_METADATA_KEY];
  if (!promotionCode || subscription.status !== 'trialing') return 'none';
  if ((subscription.discounts ?? []).length > 0) return 'none';
  try {
    await client.subscriptions.update(subscription.id, {
      discounts: [{ promotion_code: promotionCode }],
    });
    return 'applied';
  } catch (err) {
    console.error(
      `[trial-offer] Could not apply the first-month offer to ${subscription.id}:`,
      err instanceof Error ? err.message : err,
    );
    return 'failed';
  }
}
