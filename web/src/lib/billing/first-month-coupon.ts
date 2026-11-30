import type Stripe from 'stripe';

/**
 * The app's own coupon for the first-month offer (50% off the first paid
 * month), so the automatic offer never depends on how a promotion code is set
 * up in the Stripe dashboard.
 *
 * `repeating` for one month, not `once`: it is applied when the subscription
 * starts, which for the free trial is a $0 invoice. A `once` coupon could be
 * spent on that invoice. A one-month repeating coupon applied on day 0 covers
 * the first paid invoice (day 7 when the trial ends, or today when bought
 * now) and has ended before the second one (day 37 or day 30), so only the
 * first paid month is discounted.
 *
 * Created through the API if it isn't there (retrieve, create on 404), under
 * a fixed id, and remembered for the life of the server process. Nothing is
 * remembered when Stripe can't be reached, so the next call tries again.
 *
 * No `@/` imports: scripts/stripe-first-month-test-clock.ts loads this file
 * with Node directly, to test the same coupon on a Stripe test clock.
 */

/** The coupon's id in Stripe. */
export const FIRST_MONTH_COUPON_ID = 'ansvisor_first_month_50';

/** What it takes off; the same as FIRST_MONTH_OFFER.percentOff (a test keeps them equal). */
export const FIRST_MONTH_COUPON_PERCENT = 50;

/**
 * The subscription metadata key set to `yes` when a Checkout promised the
 * offer, so the webhook can check that the discount is really there.
 */
export const FIRST_MONTH_OFFER_META = 'first_month_offer';

type CouponClient = Pick<Stripe, 'coupons'>;

let ready: string | null = null;

/** Forget the remembered coupon (tests). */
export function resetFirstMonthCouponCache(): void {
  ready = null;
}

function codeOf(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}

/** Whether a coupon is the one the offer needs: valid, 50%, one month repeating. */
export function usableFirstMonthCoupon(coupon: Stripe.Coupon | null | undefined): boolean {
  return Boolean(
    coupon &&
    coupon.valid &&
    coupon.percent_off === FIRST_MONTH_COUPON_PERCENT &&
    coupon.duration === 'repeating' &&
    coupon.duration_in_months === 1,
  );
}

async function retrieve(client: CouponClient): Promise<string | null> {
  const coupon = await client.coupons.retrieve(FIRST_MONTH_COUPON_ID);
  if (!usableFirstMonthCoupon(coupon)) {
    console.error(`[billing] first-month coupon ${FIRST_MONTH_COUPON_ID} is not usable`);
    return null;
  }
  ready = coupon.id;
  return ready;
}

/**
 * The coupon's id, once it surely exists in Stripe as the offer needs it;
 * null when it couldn't be made sure of (Stripe unreachable, or a coupon of
 * that id changed by hand). The offer is then not made: no promise without
 * the discount.
 */
export async function ensureFirstMonthCoupon(client: CouponClient): Promise<string | null> {
  if (ready) return ready;
  try {
    return await retrieve(client);
  } catch (err) {
    if (codeOf(err) !== 'resource_missing') {
      console.error(`[billing] first-month coupon read failed: ${codeOf(err) ?? 'error'}`);
      return null;
    }
  }
  try {
    const coupon = await client.coupons.create({
      id: FIRST_MONTH_COUPON_ID,
      name: 'First month 50% off',
      percent_off: FIRST_MONTH_COUPON_PERCENT,
      duration: 'repeating',
      duration_in_months: 1,
      metadata: { managed_by: 'ansvisor' },
    });
    ready = coupon.id;
    return ready;
  } catch (err) {
    // Made by another request at the same moment.
    if (codeOf(err) === 'resource_already_exists') {
      try {
        return await retrieve(client);
      } catch {
        // Falls through to the log below.
      }
    }
    console.error(`[billing] first-month coupon create failed: ${codeOf(err) ?? 'error'}`);
    return null;
  }
}

/**
 * Whether a subscription carries the app's first-month coupon. Its discounts
 * must have been expanded (`expand: ['discounts']`); an id alone says nothing.
 */
export function carriesFirstMonthCoupon(sub: {
  discounts?: Array<string | Stripe.Discount> | null;
}): boolean {
  return (sub.discounts ?? []).some((discount) => {
    if (typeof discount === 'string') return false;
    // `source.coupon` on current API versions, `coupon` on older ones.
    const coupon =
      discount.source?.coupon ?? (discount as { coupon?: string | Stripe.Coupon }).coupon;
    const id = typeof coupon === 'string' ? coupon : coupon?.id;
    return id === FIRST_MONTH_COUPON_ID;
  });
}
