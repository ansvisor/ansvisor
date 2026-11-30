import type Stripe from 'stripe';
import { firstMonthOfferOn } from '@/config/plans';
import { planItemOf } from './add-ons';
import { hasUsedTrial } from './trial';
import { sendBillingAlert } from './billing-alert';
import {
  FIRST_MONTH_COUPON_ID,
  FIRST_MONTH_OFFER_META,
  carriesFirstMonthCoupon,
  forgetFirstMonthCoupon,
  resolveFirstMonthCoupon,
} from './first-month-coupon';

/**
 * The plans' monthly prices the first-month coupon is restricted to (their
 * products), as the app configures them (lib/stripe.ts reads the same
 * variables). Read here, so this module needs no Stripe client of its own.
 */
export function planMonthlyPriceIds(): string[] {
  return [
    process.env.STRIPE_STARTER_MONTHLY_PRICE_ID,
    process.env.STRIPE_GROWTH_MONTHLY_PRICE_ID,
  ].filter((id): id is string => !!id);
}

let mismatchAlerted = false;
let rejectedAlerted = false;

/** Forget that a mismatched or rejected coupon was alerted (tests). */
export function resetFirstMonthAlerts(): void {
  mismatchAlerted = false;
  rejectedAlerted = false;
}

function codeOf(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}

/**
 * The app's first-month coupon, restricted to the plans' products, or null
 * when the offer can't be made: Stripe or the plan products unreadable, or a
 * coupon of that id that isn't exactly the offer's (alerted once per server
 * process; never used). Fails closed: no coupon, no offer.
 */
export async function firstMonthCoupon(
  client: Pick<Stripe, 'coupons' | 'prices'>,
): Promise<string | null> {
  const found = await resolveFirstMonthCoupon(client, planMonthlyPriceIds());
  if (found === 'mismatch') {
    if (!mismatchAlerted) {
      mismatchAlerted = true;
      await sendBillingAlert(
        '[billing] first-month coupon does not match',
        `The Stripe coupon ${FIRST_MONTH_COUPON_ID} is not 50% off for one month on the Starter and Growth monthly products only, so the first-month offer is off. Delete it in Stripe and the app makes it again.`,
      );
    }
    return null;
  }
  return found === 'unavailable' ? null : found;
}

/**
 * Whether Stripe refused a call because of this coupon itself: no such
 * coupon (deleted in the dashboard since it was checked), or no longer
 * valid. Any other failure (the card, the customer, Stripe down) is not.
 */
export function isFirstMonthCouponError(err: unknown, coupon: string): boolean {
  const { param, message } = (err ?? {}) as { param?: unknown; message?: unknown };
  const text = typeof message === 'string' ? message : '';
  const aboutCoupon =
    (typeof param === 'string' && /coupon|discounts/.test(param)) || text.includes(coupon);
  if (!aboutCoupon) return false;
  const code = codeOf(err);
  return (
    code === 'resource_missing' ||
    code === 'coupon_expired' ||
    /no such coupon|no longer valid|invalid/i.test(text)
  );
}

/**
 * A Stripe call made with the first-month coupon (`coupon`, from
 * firstMonthCoupon; null runs it without the offer). When Stripe refuses the
 * coupon itself (isFirstMonthCouponError: deleted or no longer valid since
 * it was remembered), the remembered coupon is forgotten and checked again
 * once, which makes a deleted one again (a mismatched one is never used),
 * and the call is tried with that. Still refused, or no coupon on the second
 * look: the call goes on without the offer (`run(null)`: full price, no
 * promise), logged and alerted once per server process, never an error for
 * the customer. Any other error is thrown as it came.
 */
export async function withFirstMonthCoupon<T>(
  client: Pick<Stripe, 'coupons' | 'prices'>,
  coupon: string | null,
  run: (coupon: string | null) => Promise<T>,
): Promise<T> {
  if (!coupon) return run(null);
  try {
    return await run(coupon);
  } catch (err) {
    if (!isFirstMonthCouponError(err, coupon)) throw err;
    console.warn(
      `[billing] first-month coupon ${coupon} refused by Stripe (${codeOf(err) ?? 'error'}); checking it again`,
    );
  }
  forgetFirstMonthCoupon();
  const again = await firstMonthCoupon(client);
  if (again) {
    try {
      return await run(again);
    } catch (err) {
      if (!isFirstMonthCouponError(err, again)) throw err;
      forgetFirstMonthCoupon();
    }
  }
  console.error(
    `[billing] first-month coupon ${FIRST_MONTH_COUPON_ID} unusable; going on without the offer`,
  );
  if (!rejectedAlerted) {
    rejectedAlerted = true;
    const sent = await sendBillingAlert(
      '[billing] first-month coupon refused',
      `Stripe refused the coupon ${FIRST_MONTH_COUPON_ID} (deleted or no longer valid) and it could not be made again, so the first-month offer was left out and the plan charged in full. Check the coupon in Stripe; deleting it lets the app make it again.`,
    );
    if (sent.result !== 'accepted' && !['no_email', 'no_key'].includes(sent.reason)) {
      console.error(`[billing] first-month alert not sent: ${sent.reason}`);
    }
  }
  return run(null);
}

/**
 * Who gets the first-month offer (50% off the plan's first paid month, on a
 * monthly plan only; add-ons are always full price), and the check that a subscription promised it really has it.
 *
 *  - a new workspace: the free trial, its first paid month 50% off;
 *  - the trial used, never paid: monthly with the offer, applied for them;
 *  - paid before: no offer (a year up front keeps its own saving).
 *
 * The offer is made only while it is on (NEXT_PUBLIC_FIRST_MONTH_OFFER isn't
 * `off`) and the app's coupon is there in Stripe (firstMonthCoupon):
 * no promise without the discount.
 *
 * Plain module, server only.
 */

/**
 * Whether this Stripe customer ever paid for something: a paid invoice with
 * money taken (`amount_paid` above 0). The free trial's $0 invoice doesn't
 * count, so a trial that ended unpaid still gets the offer. The organization
 * row has no such field (`stripe_subscription_id` only says a subscription
 * existed, which a trial alone makes), and Stripe's invoices are the record
 * of a payment, so this is the cheapest reliable signal: one list call, made
 * only for a customer who had a subscription.
 */
export async function hasPaidBefore(
  client: Pick<Stripe, 'invoices'>,
  customerId: string | null | undefined,
): Promise<boolean> {
  if (!customerId) return false;
  const { data } = await client.invoices.list({ customer: customerId, status: 'paid', limit: 100 });
  return data.some((invoice) => (invoice.amount_paid ?? 0) > 0);
}

export interface StartOffer {
  /** The free trial (a first subscription only). */
  trialAvailable: boolean;
  /** 50% off the first paid month, applied automatically (monthly only). */
  firstMonthOffer: boolean;
}

/**
 * How this organization can start a plan: the trial (a first subscription),
 * and whether the first-month offer goes with it (or with buying monthly).
 * `hadSubscription`: the organization row names a subscription already.
 */
export async function startOfferFor(
  client: Pick<Stripe, 'subscriptions' | 'invoices' | 'coupons' | 'prices'>,
  customerId: string | null | undefined,
  hadSubscription = false,
): Promise<StartOffer> {
  const used = hadSubscription || (await hasUsedTrial(client, customerId));
  if (!firstMonthOfferOn()) return { trialAvailable: !used, firstMonthOffer: false };
  return {
    trialAvailable: !used,
    firstMonthOffer: (await offerCoupon(client, customerId, !used)) != null,
  };
}

/**
 * The first-month coupon for this customer, or null: paid before, the
 * coupon unusable, or Stripe unreadable (logged; the offer is left out,
 * never an error). `firstSubscription`: nothing can have been paid yet, so
 * the invoices aren't read.
 */
export async function offerCoupon(
  client: Pick<Stripe, 'invoices' | 'coupons' | 'prices'>,
  customerId: string | null | undefined,
  firstSubscription: boolean,
): Promise<string | null> {
  try {
    if (!firstSubscription && (await hasPaidBefore(client, customerId))) return null;
    return await firstMonthCoupon(client);
  } catch (err) {
    console.error(
      `[billing] first-month offer skipped: Stripe unreadable (${codeOf(err) ?? 'error'})`,
    );
    return null;
  }
}

export type DiscountCheck = 'not_promised' | 'present' | 'attached' | 'missing' | 'skipped';

/**
 * The self-check after a Checkout that promised the first-month offer (the
 * subscription's `first_month_offer` metadata is `yes`): the subscription
 * must carry the app's coupon. Missing, it is attached; if that fails, it is
 * logged as `[billing] first-month discount missing` and an alert goes to
 * BILLING_ALERT_EMAIL. Never throws: the customer is never held up by it.
 */
export async function checkFirstMonthDiscount(
  client: Pick<Stripe, 'subscriptions' | 'coupons' | 'prices'>,
  subscriptionId: string,
): Promise<DiscountCheck> {
  let sub: Stripe.Subscription;
  try {
    sub = await client.subscriptions.retrieve(subscriptionId, { expand: ['discounts'] });
  } catch (err) {
    console.error(`[billing] first-month discount check failed to read sub=${subscriptionId}`, err);
    return 'skipped';
  }
  if (sub.metadata?.[FIRST_MONTH_OFFER_META] !== 'yes') return 'not_promised';
  // Yearly never carries it (the metadata is only set on monthly), and an ended one needs nothing.
  const interval = planItemOf(sub.items?.data ?? [])?.price?.recurring?.interval;
  if (interval === 'year' || ['canceled', 'incomplete_expired'].includes(sub.status)) {
    return 'skipped';
  }
  if (carriesFirstMonthCoupon(sub)) return 'present';

  try {
    await withFirstMonthCoupon(client, await firstMonthCoupon(client), async (coupon) => {
      if (!coupon) throw new Error('coupon unavailable');
      await client.subscriptions.update(subscriptionId, { discounts: [{ coupon }] });
    });
    console.warn(`[billing] first-month discount attached late sub=${subscriptionId}`);
    return 'attached';
  } catch (err) {
    console.error(`[billing] first-month discount missing sub=${subscriptionId}`, err);
    const alert = await sendBillingAlert(
      '[billing] first-month discount missing',
      [
        `Subscription ${subscriptionId} was promised 50% off its first paid month,`,
        'but the discount is not on it and could not be attached.',
        'Add the coupon in Stripe before its first paid invoice.',
      ].join(' '),
    );
    if (alert.result !== 'accepted' && alert.reason !== 'no_email') {
      console.error(`[billing] first-month alert not sent: ${alert.reason}`);
    }
    return 'missing';
  }
}
