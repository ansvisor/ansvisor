/**
 * Checks the first-month offer end to end on a Stripe test clock: a 7-day
 * trial carrying the app's coupon (lib/billing/first-month-coupon.ts) must
 * bill its first paid month at 50% and its second at the full price.
 *
 * Test mode only: it refuses any key that doesn't start with sk_test_ or
 * rk_test_. Self-contained: it makes a temporary test Product with a $49
 * monthly Price (or uses --price price_... from the same test account),
 * makes sure the app's coupon exists through the same helper the app uses,
 * then a test clock, a customer on it with the test card pm_card_visa, and a
 * subscription with a 7-day trial and the coupon. It moves the clock past
 * the trial, prints the first paid invoice, moves it a month on, prints the
 * second, and cleans up: the test clock is deleted (which deletes its
 * customer and subscription) and the temporary product and price are
 * archived. The coupon stays: it is the app's own, and the app would create
 * it the same way.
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
let tempProduct: string | null = null;
let tempPrice: string | null = null;
let ok = false;

try {
  const couponId = await helper.ensureFirstMonthCoupon(stripe);
  if (!couponId) throw new Error('The first-month coupon could not be made sure of.');
  console.log(`Coupon: ${couponId}`);

  let priceId = givenPrice;
  if (!priceId) {
    const product = await stripe.products.create({
      name: 'First-month offer check (temporary)',
      metadata: { purpose: 'stripe-first-month-test-clock' },
    });
    tempProduct = product.id;
    const price = await stripe.prices.create({
      product: product.id,
      currency: 'usd',
      unit_amount: TEMP_MONTHLY_CENTS,
      recurring: { interval: 'month' },
    });
    tempPrice = price.id;
    priceId = price.id;
  }
  const price = await stripe.prices.retrieve(priceId);
  if (price.recurring?.interval !== 'month' || price.unit_amount == null) {
    throw new Error('The price must be a monthly price with a fixed amount.');
  }
  console.log(`Price: ${price.id}, ${dollars(price.unit_amount)} a month`);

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
    items: [{ price: price.id }],
    trial_period_days: TRIAL_DAYS,
    discounts: [{ coupon: couponId }],
    metadata: { [helper.FIRST_MONTH_OFFER_META]: 'yes' },
    expand: ['discounts'],
  });
  console.log(
    `Subscription ${subscription.id}: ${subscription.status}, carries the coupon: ` +
      `${helper.carriesFirstMonthCoupon(subscription)}`,
  );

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

  const full = price.unit_amount;
  const half = Math.round(full / 2);
  ok = firstPaid?.total === half && cycles[1]?.total === full;
  console.log(
    ok
      ? `OK: first paid month ${dollars(half)}, second ${dollars(full)}.`
      : `MISMATCH: expected ${dollars(half)} then ${dollars(full)}.`,
  );
} catch (err) {
  console.error('The check failed:', err instanceof Error ? err.message : err);
} finally {
  if (clockId) {
    await stripe.testHelpers.testClocks.del(clockId).catch(() => {
      console.error(`Could not delete test clock ${clockId}; delete it in the Stripe dashboard.`);
    });
  }
  if (tempPrice) await stripe.prices.update(tempPrice, { active: false }).catch(() => {});
  if (tempProduct) await stripe.products.update(tempProduct, { active: false }).catch(() => {});
}

process.exit(ok ? 0 : 1);
