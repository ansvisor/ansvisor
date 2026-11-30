/**
 * Checks the first-month offer end to end on a Stripe test clock: a 7-day
 * trial carrying the first-month coupon must bill the plan's first paid
 * month at 50% and its second at the full price, and an add-on on the same
 * subscription at its full price both times.
 *
 * Test mode only: it refuses any key that doesn't start with sk_test_ or
 * rk_test_. Self-contained, and it never touches the app's own coupon:
 *  - a temporary plan Product with a $49 monthly Price (or --price price_...
 *    from the same test account, e.g. Growth's $249);
 *  - a temporary add-on Product with a $25 monthly Price;
 *  - a temporary coupon made exactly as the app makes its own
 *    (firstMonthCouponParams: 50%, one month repeating), restricted to the
 *    plan's product only, under a unique id;
 *  - a test clock, a customer on it with the test card pm_card_visa, and a
 *    subscription with both prices, a 7-day trial and the coupon.
 * It moves the clock past the trial, prints the first paid invoice (plan at
 * 50% + add-on in full: $24.50 + $25.00 = $49.50; with Growth $124.50 +
 * $25.00 = $149.50), moves it a month on, prints the second (all in full:
 * $74.00; with Growth $274.00), and cleans up: the test clock is deleted
 * (which deletes its customer and subscription), the temporary coupon is
 * deleted, and the temporary products and prices are archived.
 *
 * Run from web/ (Node 22.18 or later runs TypeScript as is):
 *   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-first-month-test-clock.mts
 *   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-first-month-test-clock.mts --price price_123
 *
 * The key is read from STRIPE_SECRET_KEY only and never printed. Exits 1 when
 * the invoices aren't what the offer promises.
 */
import Stripe from 'stripe';

const key = process.env.STRIPE_SECRET_KEY ?? '';
if (!key.startsWith('sk_test_') && !key.startsWith('rk_test_')) {
  console.error(
    'Refusing to run: STRIPE_SECRET_KEY must be a Stripe test-mode key (sk_test_ or rk_test_).',
  );
  process.exit(1);
}

const priceArg = process.argv.indexOf('--price');
const givenPrice = priceArg > 0 ? process.argv[priceArg + 1] : undefined;
if (priceArg > 0 && !givenPrice?.startsWith('price_')) {
  console.error('--price takes a price id (price_...).');
  process.exit(1);
}

// The same helper the app uses, loaded by its file path (Node strips the types).
const helperUrl = new URL('../src/lib/billing/first-month-coupon.ts', import.meta.url).href;
const helper: typeof import('../src/lib/billing/first-month-coupon') = await import(helperUrl);

const stripe = new Stripe(key);
const DAY = 24 * 60 * 60;
const TRIAL_DAYS = 7;
const TEMP_MONTHLY_CENTS = 4900;
const ADD_ON_CENTS = 2500;

const dollars = (cents: number | null | undefined) =>
  cents == null ? '—' : `$${(cents / 100).toFixed(2)}`;

async function waitForClock(clockId: string): Promise<void> {
  const deadline = Date.now() + 180_000;
  for (;;) {
    const clock = await stripe.testHelpers.testClocks.retrieve(clockId);
    if (clock.status === 'ready') return;
    if (clock.status === 'internal_failure') throw new Error('The test clock failed to advance.');
    if (Date.now() > deadline) throw new Error('The test clock took too long to advance.');
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

async function advance(clockId: string, to: number): Promise<void> {
  await stripe.testHelpers.testClocks.advance(clockId, { frozen_time: to });
  await waitForClock(clockId);
}

/** The subscription's invoices, oldest first. */
async function invoicesOf(subscriptionId: string): Promise<Stripe.Invoice[]> {
  const { data } = await stripe.invoices.list({ subscription: subscriptionId, limit: 20 });
  return [...data].sort((a, b) => a.created - b.created);
}

function describeInvoice(label: string, invoice: Stripe.Invoice | undefined): void {
  if (!invoice) {
    console.log(`${label}: none yet`);
    return;
  }
  console.log(
    `${label}: total ${dollars(invoice.total)} (subtotal ${dollars(invoice.subtotal)}, ` +
      `status ${invoice.status}, reason ${invoice.billing_reason})`,
  );
}

let clockId: string | null = null;
const tempProducts: string[] = [];
const tempPrices: string[] = [];
let tempCoupon: string | null = null;
let ok = false;

try {
  let priceId = givenPrice;
  if (!priceId) {
    const product = await stripe.products.create({
      name: 'First-month offer check: plan (temporary)',
      metadata: { purpose: 'stripe-first-month-test-clock' },
    });
    tempProducts.push(product.id);
    const created = await stripe.prices.create({
      product: product.id,
      currency: 'usd',
      unit_amount: TEMP_MONTHLY_CENTS,
      recurring: { interval: 'month' },
    });
    tempPrices.push(created.id);
    priceId = created.id;
  }
  const price = await stripe.prices.retrieve(priceId);
  if (price.recurring?.interval !== 'month' || price.unit_amount == null) {
    throw new Error('The price must be a monthly price with a fixed amount.');
  }
  const planProduct = typeof price.product === 'string' ? price.product : price.product.id;
  console.log(`Plan price: ${price.id}, ${dollars(price.unit_amount)} a month`);

  const addOnProduct = await stripe.products.create({
    name: 'First-month offer check: add-on (temporary)',
    metadata: { purpose: 'stripe-first-month-test-clock' },
  });
  tempProducts.push(addOnProduct.id);
  const addOn = await stripe.prices.create({
    product: addOnProduct.id,
    currency: 'usd',
    unit_amount: ADD_ON_CENTS,
    recurring: { interval: 'month' },
  });
  tempPrices.push(addOn.id);
  console.log(`Add-on price: ${addOn.id}, ${dollars(ADD_ON_CENTS)} a month`);

  // The app's coupon shape, on the plan's product only, under an id of its own.
  const coupon = await stripe.coupons.create(
    helper.firstMonthCouponParams(`first_month_check_${Date.now()}`, [planProduct]),
  );
  tempCoupon = coupon.id;
  console.log(`Temporary coupon: ${coupon.id} (plan product only)`);
  const couponId = coupon.id;

  const now = Math.floor(Date.now() / 1000);
  const clock = await stripe.testHelpers.testClocks.create({
    frozen_time: now,
    name: 'First-month offer check',
  });
  clockId = clock.id;

  const customer = await stripe.customers.create({
    test_clock: clock.id,
    description: 'First-month offer check (test clock)',
  });
  const card = await stripe.paymentMethods.attach('pm_card_visa', { customer: customer.id });
  await stripe.customers.update(customer.id, {
    invoice_settings: { default_payment_method: card.id },
  });

  const subscription = await stripe.subscriptions.create({
    customer: customer.id,
    items: [{ price: price.id }, { price: addOn.id }],
    trial_period_days: TRIAL_DAYS,
    discounts: [{ coupon: couponId }],
    metadata: { [helper.FIRST_MONTH_OFFER_META]: 'yes' },
    expand: ['discounts'],
  });
  console.log(`Subscription ${subscription.id}: ${subscription.status}, with the coupon`);

  // Past the trial's end, with room for Stripe to finalize and pay the invoice.
  const trialEnd = subscription.trial_end ?? now + TRIAL_DAYS * DAY;
  await advance(clock.id, trialEnd + 2 * 60 * 60);
  const afterTrial = await invoicesOf(subscription.id);
  const firstPaid = afterTrial.find((invoice) => invoice.billing_reason === 'subscription_cycle');
  describeInvoice('Trial invoice', afterTrial[0]);
  describeInvoice('First paid invoice (expect 50%)', firstPaid);

  // A month on: the coupon has ended, the full price.
  const renewed = await stripe.subscriptions.retrieve(subscription.id);
  const periodEnd = renewed.items.data[0]?.current_period_end ?? trialEnd + 31 * DAY;
  await advance(clock.id, periodEnd + 2 * 60 * 60);
  const cycles = (await invoicesOf(subscription.id)).filter(
    (invoice) => invoice.billing_reason === 'subscription_cycle',
  );
  describeInvoice('Second paid invoice (expect full price)', cycles[1]);

  // The plan at half price the first paid month, the add-on in full both times.
  const plan = price.unit_amount;
  const first = Math.round(plan / 2) + ADD_ON_CENTS;
  const second = plan + ADD_ON_CENTS;
  ok = firstPaid?.total === first && cycles[1]?.total === second;
  console.log(
    ok
      ? `OK: first paid month ${dollars(first)} (plan ${dollars(Math.round(plan / 2))} + add-on ${dollars(ADD_ON_CENTS)}), second ${dollars(second)}.`
      : `MISMATCH: expected ${dollars(first)} then ${dollars(second)}.`,
  );
} catch (err) {
  console.error('The check failed:', err instanceof Error ? err.message : err);
} finally {
  if (clockId) {
    await stripe.testHelpers.testClocks.del(clockId).catch(() => {
      console.error(`Could not delete test clock ${clockId}; delete it in the Stripe dashboard.`);
    });
  }
  if (tempCoupon) await stripe.coupons.del(tempCoupon).catch(() => {});
  for (const id of tempPrices) await stripe.prices.update(id, { active: false }).catch(() => {});
  for (const id of tempProducts) {
    await stripe.products.update(id, { active: false }).catch(() => {});
  }
}

process.exit(ok ? 0 : 1);
