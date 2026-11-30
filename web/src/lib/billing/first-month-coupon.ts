import type Stripe from 'stripe';

/**
 * The app's own coupon for the first-month offer (50% off the first paid
 * month of the plan), so the automatic offer never depends on how a
 * promotion code is set up in the Stripe dashboard.
 *
 * The plan only: the coupon is restricted (`applies_to.products`) to the
 * Stripe products of the Starter and Growth monthly prices, so add-ons on
 * the same invoice (tracking slots, extra brands, AI usage top-ups, any
 * other item) are always charged in full, whichever path put them there.
 *
 * `repeating` for one month, not `once`: it is applied when the subscription
 * starts, which for the free trial is a $0 invoice. A `once` coupon could be
 * spent on that invoice. A one-month repeating coupon applied on day 0 covers
 * the first paid invoice (day 7 when the trial ends, or today when bought
 * now) and has ended before the second one (day 37 or day 30), so only the
 * first paid month is discounted.
 *
 * Created through the API if it isn't there (retrieve, create on 404), under
 * a fixed id, and remembered for FIRST_MONTH_COUPON_TTL_MS, so a coupon
 * deleted or remade in the dashboard is noticed without a restart. A Stripe
 * call that rejects the remembered coupon forgets it at once
 * (forgetFirstMonthCoupon; lib/billing/first-month-offer.ts's
 * withFirstMonthCoupon). A coupon
 * of that id that isn't exactly this (another percentage or duration, other
 * products, or no product restriction) is never used: no offer is made, and
 * the caller logs and alerts. Nothing is remembered when Stripe can't be
 * reached or the plan products can't be read, so the next call tries again.
 *
 * No `@/` imports: scripts/stripe-first-month-test-clock.mts loads this file
 * with Node directly, to make its own temporary coupon the same way.
 */

/**
 * The coupon's id in Stripe. `_plan`: an earlier, unrestricted coupon may
 * exist under `ansvisor_first_month_50` in some accounts; it is never used.
 */
export const FIRST_MONTH_COUPON_ID = 'ansvisor_first_month_50_plan';

/** What it takes off; the same as FIRST_MONTH_OFFER.percentOff (a test keeps them equal). */
export const FIRST_MONTH_COUPON_PERCENT = 50;

/**
 * The subscription metadata key set to `yes` when a Checkout promised the
 * offer, so the webhook can check that the discount is really there.
 */
export const FIRST_MONTH_OFFER_META = 'first_month_offer';

type CouponClient = Pick<Stripe, 'coupons' | 'prices'>;

/** Why the coupon can't be used: Stripe couldn't say, or a coupon of that id isn't this one. */
export type CouponProblem = 'unavailable' | 'mismatch';

/** How long a coupon checked in Stripe is trusted before it is checked again. */
export const FIRST_MONTH_COUPON_TTL_MS = 10 * 60 * 1000;

/** The coupon checked last, and when. */
let ready: { id: string; at: number } | null = null;
const productsByPrice = new Map<string, string>();

/** Forget the remembered coupon and products (tests). */
export function resetFirstMonthCouponCache(): void {
  ready = null;
  productsByPrice.clear();
}

/** Forget the remembered coupon, so the next call checks it in Stripe again. */
export function forgetFirstMonthCoupon(): void {
  ready = null;
}

function remember(id: string): string {
  ready = { id, at: Date.now() };
  return id;
}

function codeOf(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}

/** The coupon's create parameters: 50%, one month repeating, these products only. */
export function firstMonthCouponParams(id: string, products: string[]): Stripe.CouponCreateParams {
  return {
    id,
    name: 'First month 50% off',
    percent_off: FIRST_MONTH_COUPON_PERCENT,
    duration: 'repeating',
    duration_in_months: 1,
    applies_to: { products: [...products].sort() },
    metadata: { managed_by: 'ansvisor' },
  };
}

/**
 * Whether a coupon is the one the offer needs: valid, 50%, one month
 * repeating, restricted to exactly these products. Needs `applies_to`
 * expanded.
 */
export function usableFirstMonthCoupon(
  coupon: Stripe.Coupon | null | undefined,
  products: string[],
): boolean {
  if (!coupon || !coupon.valid) return false;
  if (coupon.percent_off !== FIRST_MONTH_COUPON_PERCENT) return false;
  if (coupon.duration !== 'repeating' || coupon.duration_in_months !== 1) return false;
  const has = [...(coupon.applies_to?.products ?? [])].sort();
  const want = [...products].sort();
  return has.length > 0 && has.length === want.length && has.every((p, i) => p === want[i]);
}

/** The Stripe products of these prices, remembered; null when one can't be read. */
export async function productsOfPrices(
  client: Pick<Stripe, 'prices'>,
  priceIds: string[],
): Promise<string[] | null> {
  const ids = [...new Set(priceIds.filter(Boolean))];
  if (!ids.length) return null;
  try {
    const products = await Promise.all(
      ids.map(async (priceId) => {
        const known = productsByPrice.get(priceId);
        if (known) return known;
        const price = await client.prices.retrieve(priceId);
        const product = typeof price.product === 'string' ? price.product : price.product?.id;
        if (!product) throw new Error('price without product');
        productsByPrice.set(priceId, product);
        return product;
      }),
    );
    return [...new Set(products)];
  } catch (err) {
    console.error(`[billing] first-month plan products unreadable: ${codeOf(err) ?? 'error'}`);
    return null;
  }
}

async function retrieve(client: CouponClient, products: string[]): Promise<string | CouponProblem> {
  const coupon = await client.coupons.retrieve(FIRST_MONTH_COUPON_ID, { expand: ['applies_to'] });
  if (!usableFirstMonthCoupon(coupon, products)) {
    console.error(
      `[billing] first-month coupon ${FIRST_MONTH_COUPON_ID} does not match the offer (percent, duration or plan products); not used`,
    );
    return 'mismatch';
  }
  return remember(coupon.id);
}

/**
 * The coupon's id, once it surely exists in Stripe as the offer needs it,
 * restricted to the products of `planPriceIds` (the plans' monthly prices);
 * otherwise why not: `unavailable` (Stripe unreachable, or the plan products
 * unreadable) or `mismatch` (a coupon of that id that isn't this one). The
 * offer is then not made: no promise without the discount.
 */
export async function resolveFirstMonthCoupon(
  client: CouponClient,
  planPriceIds: string[],
): Promise<string | CouponProblem> {
  if (ready && Date.now() - ready.at < FIRST_MONTH_COUPON_TTL_MS) return ready.id;
  ready = null;
  const products = await productsOfPrices(client, planPriceIds);
  if (!products) return 'unavailable';
  try {
    return await retrieve(client, products);
  } catch (err) {
    if (codeOf(err) !== 'resource_missing') {
      console.error(`[billing] first-month coupon read failed: ${codeOf(err) ?? 'error'}`);
      return 'unavailable';
    }
  }
  try {
    const coupon = await client.coupons.create(
      firstMonthCouponParams(FIRST_MONTH_COUPON_ID, products),
    );
    return remember(coupon.id);
  } catch (err) {
    // Made by another request at the same moment.
    if (codeOf(err) === 'resource_already_exists') {
      try {
        return await retrieve(client, products);
      } catch {
        // Falls through to the log below.
      }
    }
    console.error(`[billing] first-month coupon create failed: ${codeOf(err) ?? 'error'}`);
    return 'unavailable';
  }
}

/** The coupon's id, or null when it can't be used (resolveFirstMonthCoupon says why). */
export async function ensureFirstMonthCoupon(
  client: CouponClient,
  planPriceIds: string[],
): Promise<string | null> {
  const found = await resolveFirstMonthCoupon(client, planPriceIds);
  return found === 'unavailable' || found === 'mismatch' ? null : found;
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
