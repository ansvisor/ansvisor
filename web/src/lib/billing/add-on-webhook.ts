import type Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  addMonthsUtc,
  isAddOnPrice,
  loadStripe,
  purchaseIdOf,
  purchaseIdsOf,
  type AddOnProductKind,
} from './add-ons';

/**
 * The Stripe webhook's part for add-on packs (CHAT-18 §E items 15–18): the
 * only place a pack is granted, and only once Stripe says it was paid (never
 * on the browser's return from Checkout).
 *
 *   - AI credits: checkout.session.completed (paid at once) or
 *     async_payment_succeeded, and the pack's own invoice.paid: an
 *     ai_credit_grants row of the pack's model-cost dollars, valid its months
 *     (12) from the payment. A Checkout that expires or whose delayed payment
 *     fails is marked failed.
 *   - Storage: invoice.paid with the pack's item on it (the prorated first
 *     invoice, then each renewal of the plan): a storage_grants row active
 *     until the end of the period paid for, moved on by each renewal.
 *   - charge.refunded, in full: the purchase is refunded and its grant taken
 *     back: the AI credits not yet used, the storage from the refund on (its
 *     item taken off the plan's subscription, so it isn't charged again). A
 *     part refund is left to staff.
 *   - Content packs (00546, 00749): the pack times the purchase's quantity,
 *     one purchase per size, all on one invoice. Simulation packs (00837) are
 *     paid the same way, in the same cart: a simulation_packs row of the
 *     pack's prompts times the quantity, valid its months from the payment. A full refund of that
 *     invoice's charge takes every one of them back.
 *
 * Each event can come twice, late, or before the purchase's start finished
 * writing: a purchase is paid once (only from pending), a grant is written
 * once (its purchase_id is unique: a second insert does nothing), and a
 * storage item not yet written down is found by its pack's price. A
 * failure throws, so the webhook answers 500 and Stripe sends it again.
 */

/** Stripe for the webhook's few lookups; its route has the key (it checked the signature with it). */
async function stripeClient() {
  const stripe = await loadStripe();
  if (!stripe) throw new Error('Stripe is not configured');
  return stripe;
}

type StripeRef = string | { id: string } | null | undefined;
const idOf = (ref: StripeRef): string | null => (typeof ref === 'string' ? ref : (ref?.id ?? null));

const PURCHASE_COLUMNS =
  'id, organization_id, product_id, quantity, status, stripe_subscription_item_id';

interface Purchase {
  id: string;
  organization_id: string;
  product_id: string;
  /** How many of the product it's for (00749); 1 but for content packs. */
  quantity: number;
  status: 'pending' | 'paid' | 'failed' | 'refunded' | 'cancelled';
  stripe_subscription_item_id: string | null;
}

interface PackGrant {
  id: string;
  kind: AddOnProductKind;
  grant_ai_usd: number | null;
  grant_bytes: number | null;
  valid_months: number | null;
  /** AI top-up (00546): what it adds to this period, and its "+Nx". */
  grant_briefs: number | null;
  grant_opportunities: number | null;
  grant_site_audits: number | null;
  multiplier: number | null;
  /** Simulation pack (00837): the prompts it lets a workspace simulate. */
  grant_simulations: number | null;
}

/** A purchase still waiting for its payment, or paid, takes its grant; a failed, refunded or cancelled one never does. */
const GRANTABLE = new Set<Purchase['status']>(['pending', 'paid']);

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

async function readPack(productId: string): Promise<PackGrant | null> {
  return unwrap(
    await supabaseAdmin
      .from('add_on_products')
      .select(
        'id, kind, grant_ai_usd, grant_bytes, valid_months, grant_briefs, grant_opportunities, grant_site_audits, multiplier, grant_simulations',
      )
      .eq('id', productId)
      .maybeSingle(),
  ) as PackGrant | null;
}

async function readPurchase(id: string): Promise<{ purchase: Purchase; pack: PackGrant } | null> {
  const purchase = unwrap(
    await supabaseAdmin
      .from('add_on_purchases')
      .select(PURCHASE_COLUMNS)
      .eq('id', id)
      .maybeSingle(),
  ) as Purchase | null;
  if (!purchase) return null;
  const pack = await readPack(purchase.product_id);
  return pack ? { purchase, pack } : null;
}

/** What a payment says about itself, for the purchase's row. */
interface Payment {
  /** When Stripe recorded it (the event's time, seconds): the grant runs from here. */
  at: number;
  sessionId?: string | null;
  invoiceId?: string | null;
  amountCents?: number | null;
  currency?: string | null;
}

/** The paid purchase's row: once, from pending. */
async function markPaid(purchaseId: string, payment: Payment, expiresAt: string | null) {
  unwrap(
    await supabaseAdmin
      .from('add_on_purchases')
      .update({
        status: 'paid',
        granted_at: iso(payment.at),
        expires_at: expiresAt,
        ...(payment.sessionId ? { stripe_checkout_session_id: payment.sessionId } : {}),
        ...(payment.invoiceId ? { stripe_invoice_id: payment.invoiceId } : {}),
        ...(payment.amountCents != null ? { amount_paid_cents: payment.amountCents } : {}),
        ...(payment.currency ? { currency: payment.currency.toLowerCase() } : {}),
      })
      .eq('id', purchaseId)
      .eq('status', 'pending'),
  );
}

/** A paid AI pack's credits: its model-cost dollars, for its months from the payment. */
async function grantAiCredits(purchaseId: string, payment: Payment) {
  const found = await readPurchase(purchaseId);
  if (!found || found.pack.kind !== 'ai' || found.pack.grant_ai_usd == null) {
    console.warn('[add-ons] No AI pack purchase to grant:', purchaseId);
    return;
  }
  const { purchase, pack } = found;
  if (!GRANTABLE.has(purchase.status)) return;
  const expiresAt = addMonthsUtc(
    new Date(payment.at * 1000),
    pack.valid_months ?? 12,
  ).toISOString();
  // Written first and once: a second delivery, or one racing it, inserts nothing.
  unwrap(
    await supabaseAdmin.from('ai_credit_grants').upsert(
      {
        organization_id: purchase.organization_id,
        purchase_id: purchase.id,
        usd_total: pack.grant_ai_usd,
        usd_used: 0,
        expires_at: expiresAt,
      },
      { onConflict: 'purchase_id', ignoreDuplicates: true },
    ),
  );
  await markPaid(purchase.id, payment, expiresAt);
  // The Checkout's event can come before its invoice was made: the invoice's own event names it.
  if (payment.invoiceId) {
    unwrap(
      await supabaseAdmin
        .from('add_on_purchases')
        .update({ stripe_invoice_id: payment.invoiceId })
        .eq('id', purchase.id)
        .is('stripe_invoice_id', null),
    );
  }
}

/** A purchase that will never be paid (a Checkout expired, a delayed payment failed). */
async function markFailed(purchaseId: string) {
  unwrap(
    await supabaseAdmin
      .from('add_on_purchases')
      .update({ status: 'failed' })
      .eq('id', purchaseId)
      .eq('status', 'pending'),
  );
}

// ─── AI top-ups (00546) ─────────────────────────────────────────────────────

/**
 * A paid AI top-up: what its packs add to the quota window it was paid in (AI
 * dollars, briefs, opportunities, Site Audits), once, times its quantity. The
 * server's plan reads it until the plan renews.
 */
async function grantTopUp(purchaseId: string, payment: Payment) {
  const found = await readPurchase(purchaseId);
  if (!found || found.pack.kind !== 'ai_topup' || found.pack.grant_ai_usd == null) {
    console.warn('[add-ons] No AI top-up purchase to grant:', purchaseId);
    return;
  }
  const { purchase, pack } = found;
  if (!GRANTABLE.has(purchase.status)) return;
  const { quantity } = purchase;
  const aiUsd = found.pack.grant_ai_usd * quantity;
  // Written first and once: a second delivery, or one racing it, inserts nothing.
  unwrap(
    await supabaseAdmin.from('usage_top_ups').upsert(
      {
        organization_id: purchase.organization_id,
        purchase_id: purchase.id,
        ai_usd: aiUsd,
        briefs: (pack.grant_briefs ?? 0) * quantity,
        opportunities: (pack.grant_opportunities ?? 0) * quantity,
        site_audits: (pack.grant_site_audits ?? 0) * quantity,
        multiplier: (pack.multiplier ?? 1) * quantity,
        paid_at: iso(payment.at),
      },
      { onConflict: 'purchase_id', ignoreDuplicates: true },
    ),
  );
  await markPaid(purchase.id, payment, null);
}

/** A paid simulation pack (00837): its prompts times the quantity, once, for its months from the payment. */
async function grantSimulations(purchaseId: string, payment: Payment) {
  const found = await readPurchase(purchaseId);
  if (found?.pack.kind !== 'simulations' || found.pack.grant_simulations == null) {
    console.warn('[add-ons] No simulation pack purchase to grant:', purchaseId);
    return;
  }
  const { purchase, pack } = found;
  if (!GRANTABLE.has(purchase.status)) return;
  const expiresAt = addMonthsUtc(
    new Date(payment.at * 1000),
    pack.valid_months ?? 12,
  ).toISOString();
  // Written first and once: a second delivery, or one racing it, inserts nothing.
  unwrap(
    await supabaseAdmin.from('simulation_packs').upsert(
      {
        organization_id: purchase.organization_id,
        purchase_id: purchase.id,
        prompts: pack.grant_simulations! * purchase.quantity,
        paid_at: iso(payment.at),
        expires_at: expiresAt,
      },
      { onConflict: 'purchase_id', ignoreDuplicates: true },
    ),
  );
  await markPaid(purchase.id, payment, expiresAt);
}

/** The kinds sold as one-time lines of the plans' cart, each with its grant. */
const CART_PACKS: Partial<
  Record<AddOnProductKind, (purchaseId: string, payment: Payment) => Promise<void>>
> = { ai_topup: grantTopUp, simulations: grantSimulations };

/** A paid purchase named on its invoice: an AI pack's credits, or a pack of the plans' cart. */
async function grantNamedPurchase(purchaseId: string, payment: Payment) {
  const found = await readPurchase(purchaseId);
  const grant = found && CART_PACKS[found.pack.kind];
  if (grant) return grant(purchaseId, payment);
  return grantAiCredits(purchaseId, payment);
}

/**
 * The purchases a paid invoice names: an AI pack's, or a content-pack cart's,
 * one per size. With several, each is paid what its own line was.
 */
async function grantNamedPurchases(ids: string[], invoice: Stripe.Invoice, paidAt: number) {
  const lines = ids.length > 1 ? await linesOf(invoice) : [];
  for (const id of ids) {
    const line = lines.find((l) => purchaseIdOf(l.metadata) === id);
    await grantNamedPurchase(id, {
      at: paidAt,
      invoiceId: invoice.id ?? null,
      amountCents: ids.length > 1 ? (line?.amount ?? null) : invoice.amount_paid,
      currency: invoice.currency,
    });
  }
}

/**
 * The cart's pack a line that names none paid for: the workspace's oldest pending
 * one of that price and quantity. An invoice that has already paid for one of
 * that product (the event sent again) stays with it, so a second pending
 * purchase of the same price is never granted by the first one's payment. The pending one
 * is read before that check: a delivery racing this one marks its purchase
 * paid and writes the invoice on it at once, so one of the two reads sees it.
 */
async function pendingPackOf(
  productId: string,
  line: Line,
  invoice: Stripe.Invoice,
): Promise<string | null> {
  const orgId = await organizationOfCustomer(idOf(invoice.customer));
  if (!orgId) return null;
  const pending = unwrap(
    await supabaseAdmin
      .from('add_on_purchases')
      .select('id')
      .eq('organization_id', orgId)
      .eq('product_id', productId)
      .eq('quantity', line.quantity ?? 1)
      .eq('status', 'pending')
      .is('stripe_invoice_id', null)
      .order('created_at', { ascending: true })
      .limit(1),
  ) as { id: string }[] | null;
  const next = pending?.[0]?.id ?? null;
  if (!invoice.id) return next;
  const settled = unwrap(
    await supabaseAdmin
      .from('add_on_purchases')
      .select('id')
      .eq('organization_id', orgId)
      .eq('product_id', productId)
      .eq('stripe_invoice_id', invoice.id)
      .limit(1),
  ) as { id: string }[] | null;
  return settled?.[0]?.id ?? next;
}

/**
 * The cart's packs an invoice paid for (AI top-ups, simulation packs): a line
 * named by its purchase (the pack rode on a plan change, add_invoice_items),
 * else the workspace's oldest pending one of that price and quantity. True when any was granted.
 */
async function grantPacksFromInvoice(invoice: Stripe.Invoice, paidAt: number): Promise<boolean> {
  const lines = (await linesOf(invoice)).filter((line) => line.amount > 0);
  if (!lines.length) return false;
  const prices = [...new Set(lines.map(priceOf).filter((p): p is string => !!p))];
  const packs = prices.length
    ? ((unwrap(
        await supabaseAdmin
          .from('add_on_products')
          .select('id, stripe_price_id')
          .in('kind', Object.keys(CART_PACKS))
          .in('stripe_price_id', prices),
      ) ?? []) as { id: string; stripe_price_id: string }[])
    : [];
  let granted = false;
  for (const line of lines) {
    const named = purchaseIdOf(line.metadata);
    const product = packs.find((t) => t.stripe_price_id === priceOf(line));
    if (!named && !product) continue;
    const purchaseId = named ?? (await pendingPackOf(product!.id, line, invoice));
    if (!purchaseId) continue;
    const found = await readPurchase(purchaseId);
    const grant = found && CART_PACKS[found.pack.kind];
    if (!grant) continue;
    await grant(purchaseId, {
      at: paidAt,
      invoiceId: invoice.id ?? null,
      amountCents: line.amount,
      currency: line.currency,
    });
    granted = true;
  }
  return granted;
}

// ─── Storage, from the invoices that pay for it ────────────────────────────

type Line = Stripe.InvoiceLineItem;

const itemOf = (line: Line) => line.parent?.subscription_item_details?.subscription_item ?? null;
const priceOf = (line: Line) => idOf(line.pricing?.price_details?.price);

async function linesOf(invoice: Stripe.Invoice): Promise<Line[]> {
  const lines = invoice.lines?.data ?? [];
  if (!invoice.lines?.has_more || !invoice.id) return lines;
  return (await stripeClient()).invoices
    .listLineItems(invoice.id, { limit: 100 })
    .autoPagingToArray({ limit: 1000 });
}

async function organizationOfCustomer(customerId: string | null): Promise<string | null> {
  if (!customerId) return null;
  const org = unwrap(
    await supabaseAdmin
      .from('organizations')
      .select('id')
      .eq('stripe_customer_id', customerId)
      .maybeSingle(),
  ) as { id: string } | null;
  return org?.id ?? null;
}

/**
 * A line of a pack whose item isn't written on its purchase yet (the
 * invoice can be paid before the purchase's start has written the item's
 * id): the workspace's oldest pending purchase of that pack takes it, and
 * the item's id with it.
 */
async function claimByPrice(
  lines: Line[],
  customerId: string | null,
): Promise<Map<Line, Purchase>> {
  const claimed = new Map<Line, Purchase>();
  const prices = [...new Set(lines.map(priceOf).filter((p): p is string => !!p))];
  if (!prices.length) return claimed;
  const packs = unwrap(
    await supabaseAdmin
      .from('add_on_products')
      .select('id, stripe_price_id')
      .eq('kind', 'storage')
      .in('stripe_price_id', prices),
  ) as { id: string; stripe_price_id: string }[] | null;
  if (!packs?.length) return claimed;
  const orgId = await organizationOfCustomer(customerId);
  if (!orgId) return claimed;
  for (const line of lines) {
    const pack = packs.find((p) => p.stripe_price_id === priceOf(line));
    if (!pack) continue;
    const pending = unwrap(
      await supabaseAdmin
        .from('add_on_purchases')
        .select(PURCHASE_COLUMNS)
        .eq('organization_id', orgId)
        .eq('product_id', pack.id)
        .eq('status', 'pending')
        .is('stripe_subscription_item_id', null)
        .order('created_at', { ascending: true })
        .limit(1),
    ) as Purchase[] | null;
    const purchase = pending?.[0];
    if (!purchase || [...claimed.values()].some((p) => p.id === purchase.id)) continue;
    const item = itemOf(line);
    if (item) {
      unwrap(
        await supabaseAdmin
          .from('add_on_purchases')
          .update({ stripe_subscription_item_id: item })
          .eq('id', purchase.id)
          .is('stripe_subscription_item_id', null),
      );
    }
    claimed.set(line, { ...purchase, stripe_subscription_item_id: item });
  }
  return claimed;
}

/** One paid line of a storage pack: its grant, until the end of the period the line paid for. */
async function grantStorage(
  purchase: Purchase,
  line: Line,
  invoice: Stripe.Invoice,
  paidAt: number,
) {
  if (!GRANTABLE.has(purchase.status)) return;
  const pack = await readPack(purchase.product_id);
  if (!pack || pack.kind !== 'storage' || pack.grant_bytes == null) return;
  const activeUntil = iso(line.period.end);
  unwrap(
    await supabaseAdmin.from('storage_grants').upsert(
      {
        organization_id: purchase.organization_id,
        purchase_id: purchase.id,
        bytes: pack.grant_bytes,
        active_until: activeUntil,
      },
      { onConflict: 'purchase_id', ignoreDuplicates: true },
    ),
  );
  // A renewal moves it on; an older invoice delivered late never moves it back.
  unwrap(
    await supabaseAdmin
      .from('storage_grants')
      .update({ active_until: activeUntil })
      .eq('purchase_id', purchase.id)
      .lt('active_until', activeUntil),
  );
  if (purchase.status === 'pending') {
    await markPaid(
      purchase.id,
      {
        at: paidAt,
        invoiceId: invoice.id ?? null,
        amountCents: line.amount,
        currency: line.currency,
      },
      null,
    );
  }
}

/** A paid invoice's storage packs: granted on the first, moved on by each renewal. */
async function grantStorageFromInvoice(invoice: Stripe.Invoice, paidAt: number): Promise<boolean> {
  // A credit for unused time (an item removed) pays for nothing.
  const lines = (await linesOf(invoice)).filter((line) => line.amount >= 0);
  const items = [...new Set(lines.map(itemOf).filter((i): i is string => !!i))];
  if (!items.length && !lines.some(priceOf)) return false;

  const known = items.length
    ? ((unwrap(
        await supabaseAdmin
          .from('add_on_purchases')
          .select(PURCHASE_COLUMNS)
          .in('stripe_subscription_item_id', items),
      ) ?? []) as Purchase[])
    : [];
  const matched = new Map<Line, Purchase>();
  const rest: Line[] = [];
  for (const line of lines) {
    const purchase = known.find((p) => p.stripe_subscription_item_id === itemOf(line));
    if (purchase) matched.set(line, purchase);
    else rest.push(line);
  }
  for (const [line, purchase] of await claimByPrice(rest, idOf(invoice.customer))) {
    matched.set(line, purchase);
  }
  for (const [line, purchase] of matched) await grantStorage(purchase, line, invoice, paidAt);
  return matched.size > 0;
}

/**
 * An invoice of add-ons only: an AI pack's own (its metadata names the
 * purchase), or one whose every line is an add-on's price: a storage pack's
 * prorated first invoice, or Growth's tracking, brands and top-ups being
 * bought or changed (00546). The plan's handlers leave those alone: an
 * add-on's payment, paid or declined, never changes the plan's status. A
 * price the catalog doesn't hold yet is read from Stripe (its lookup key or
 * `addon` metadata). A read that fails counts as a plan's invoice.
 */
async function packsOnlyInvoice(invoice: Stripe.Invoice): Promise<boolean> {
  if (purchaseIdOf(invoice.metadata)) return true;
  const lines = invoice.lines?.data ?? [];
  if (!lines.length || invoice.lines?.has_more) return false;
  const prices = lines.map(priceOf);
  if (prices.some((p) => !p)) return false;
  const { data, error } = await supabaseAdmin
    .from('add_on_products')
    .select('stripe_price_id')
    .in('stripe_price_id', [...new Set(prices)]);
  if (error) {
    console.error('[add-ons] Pack prices read failed:', error.message);
    return false;
  }
  const known = new Set((data ?? []).map((p: { stripe_price_id: string }) => p.stripe_price_id));
  const unknown = [...new Set(prices as string[])].filter((p) => !known.has(p));
  if (!unknown.length) return true;
  // A plan's invoice holds the plan's price: one read, and it's the plan's.
  try {
    const stripe = await stripeClient();
    for (const id of unknown) {
      if (!isAddOnPrice(await stripe.prices.retrieve(id))) return false;
    }
    return true;
  } catch (err) {
    console.error('[add-ons] Price read failed:', err instanceof Error ? err.message : err);
    return false;
  }
}

// ─── Refunds ────────────────────────────────────────────────────────────────

/**
 * The purchases a charge paid for: named on the charge or its payment (an AI
 * pack's Checkout), or by its invoice: a storage pack's first one, or every
 * content pack of a cart (one purchase per size).
 */
async function purchasesOfCharge(charge: Stripe.Charge): Promise<string[]> {
  const named = purchaseIdsOf(charge.metadata);
  if (named.length) return named;
  const intentId = idOf(charge.payment_intent);
  if (!intentId) return [];
  const stripe = await stripeClient();
  const intent = await stripe.paymentIntents.retrieve(intentId);
  const onIntent = purchaseIdsOf(intent.metadata);
  if (onIntent.length) return onIntent;
  const payments = await stripe.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: intentId },
    limit: 1,
  });
  const invoiceId = idOf(payments.data[0]?.invoice);
  if (!invoiceId) return [];
  const rows = unwrap(
    await supabaseAdmin.from('add_on_purchases').select('id').eq('stripe_invoice_id', invoiceId),
  ) as { id: string }[] | null;
  return (rows ?? []).map((r) => r.id);
}

/**
 * A refunded storage pack's item comes off the plan's subscription, so it
 * isn't charged again each month for storage it no longer grants. Nothing
 * prorated: the refund settled the money. Already gone: nothing to do.
 */
async function removeStorageItem(itemId: string | null) {
  if (!itemId) return;
  try {
    await (await stripeClient()).subscriptionItems.del(itemId, { proration_behavior: 'none' });
  } catch (err) {
    const e = err as { code?: string; statusCode?: number } | null;
    if (e?.code === 'resource_missing' || e?.statusCode === 404) return;
    throw err;
  }
}

/** A refunded purchase gives back what it hasn't used: once. */
async function refund(purchaseId: string, at: number) {
  const found = await readPurchase(purchaseId);
  if (!found) return;
  const { purchase, pack } = found;
  if (purchase.status === 'refunded' || purchase.status === 'failed') return;
  // Refunded before its payment's own event: nothing was granted, and nothing will be.
  if (purchase.status === 'pending') {
    await markFailed(purchase.id);
    return;
  }
  if (pack.kind === 'ai') {
    const grant = unwrap(
      await supabaseAdmin
        .from('ai_credit_grants')
        .select('id, usd_used')
        .eq('purchase_id', purchase.id)
        .maybeSingle(),
    ) as { id: string; usd_used: number } | null;
    if (grant) {
      // What's used stays used; the rest goes. A draw in between: Stripe sends it again.
      const hit = unwrap(
        await supabaseAdmin
          .from('ai_credit_grants')
          .update({ usd_total: grant.usd_used })
          .eq('id', grant.id)
          .eq('usd_used', grant.usd_used)
          .select('id'),
      ) as { id: string }[] | null;
      if (!hit?.length) throw new Error('AI credit grant changed while refunding');
    }
  } else if (pack.kind === 'ai_topup') {
    // What it added leaves this period's limits; what was used stays used.
    unwrap(
      await supabaseAdmin
        .from('usage_top_ups')
        .update({ refunded_at: iso(at) })
        .eq('purchase_id', purchase.id)
        .is('refunded_at', null),
    );
  } else if (pack.kind === 'simulations') {
    // What is left of it goes; what was simulated stays used.
    unwrap(
      await supabaseAdmin
        .from('simulation_packs')
        .update({ refunded_at: iso(at) })
        .eq('purchase_id', purchase.id)
        .is('refunded_at', null),
    );
  } else if (pack.kind === 'storage') {
    unwrap(
      await supabaseAdmin
        .from('storage_grants')
        .update({ active_until: iso(at) })
        .eq('purchase_id', purchase.id)
        .gt('active_until', iso(at)),
    );
    await removeStorageItem(purchase.stripe_subscription_item_id);
  }
  unwrap(
    await supabaseAdmin
      .from('add_on_purchases')
      .update({ status: 'refunded' })
      .eq('id', purchase.id)
      .in('status', ['paid', 'cancelled']),
  );
}

/**
 * Handles an event when it is a pack's; true when the plan's handlers must
 * leave it alone (a pack's Checkout, a packs-only invoice). Events of a
 * plan's give false and go on to them, as before. Throws on a database
 * failure, for Stripe to send the event again.
 */
export async function handleAddOnEvent(event: Stripe.Event): Promise<boolean> {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object;
      const purchaseId = purchaseIdOf(session.metadata);
      if (!purchaseId) return false;
      // A delayed payment (a bank debit) isn't paid yet: async_payment_succeeded
      // grants it. Only a paid one grants ('no_payment_required' never does).
      if (session.payment_status === 'paid') {
        await grantAiCredits(purchaseId, {
          at: event.created,
          sessionId: session.id,
          invoiceId: idOf(session.invoice),
          amountCents: session.amount_total,
          currency: session.currency,
        });
      }
      return true;
    }
    case 'checkout.session.expired':
    case 'checkout.session.async_payment_failed': {
      const purchaseId = purchaseIdOf(event.data.object.metadata);
      if (!purchaseId) return false;
      await markFailed(purchaseId);
      return true;
    }
    case 'invoice.paid': {
      const invoice = event.data.object;
      const purchaseIds = purchaseIdsOf(invoice.metadata);
      if (purchaseIds.length) {
        await grantNamedPurchases(purchaseIds, invoice, event.created);
        return true;
      }
      const storage = await grantStorageFromInvoice(invoice, event.created);
      const packs = await grantPacksFromInvoice(invoice, event.created);
      return storage || packs;
    }
    case 'invoice.payment_succeeded':
    case 'invoice.payment_failed':
      return packsOnlyInvoice(event.data.object);
    case 'charge.refunded': {
      const charge = event.data.object;
      // In part: left to staff, who know what it was for.
      if (!charge.refunded) return false;
      const purchaseIds = await purchasesOfCharge(charge);
      if (!purchaseIds.length) return false;
      // Each settles once, so a failure in between is finished when Stripe sends it again.
      for (const id of purchaseIds) await refund(id, event.created);
      return true;
    }
    default:
      return false;
  }
}
