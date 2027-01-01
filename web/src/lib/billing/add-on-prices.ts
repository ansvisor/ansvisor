import type Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { addOnInterval, type AddOnProductRow } from './add-ons';

/**
 * Growth's add-on rows name their Stripe price by lookup key (00546), the
 * same in live and in a sandbox, so no price id is in the repository. The
 * first purchase resolves the key, checks the price against the row, and
 * keeps its id on the row; the webhook's price matching reads it from there.
 */

export type ResolvableRow = Pick<
  AddOnProductRow,
  'id' | 'kind' | 'price_cents' | 'currency' | 'billing' | 'stripe_lookup_key' | 'stripe_price_id'
>;

/** Why a Stripe price doesn't fit its row, or null when it does. */
export function priceMismatch(row: ResolvableRow, price: Stripe.Price): string | null {
  if (!price.active) return 'inactive';
  if (price.unit_amount !== row.price_cents)
    return `amount ${price.unit_amount} ≠ ${row.price_cents}`;
  if (price.currency !== row.currency) return `currency ${price.currency} ≠ ${row.currency}`;
  const interval = addOnInterval(row);
  if ((price.recurring?.interval ?? null) !== interval) {
    return `interval ${price.recurring?.interval ?? 'one-time'} ≠ ${interval ?? 'one-time'}`;
  }
  if (price.metadata?.addon && price.metadata.addon !== row.kind) {
    return `addon ${price.metadata.addon} ≠ ${row.kind}`;
  }
  return null;
}

/** A lookup key of a price raised in 00771 (slots) or 00773 (content packs), and the key before it. */
const NEW_KEY = /^(addon_(?:slots_.+_(?:month|year)|ai_topup_\d+x))_v2$/;

const activePrice = async (
  stripe: Stripe,
  key: string,
  ...options: [Stripe.RequestOptions?]
): Promise<Stripe.Price | null> =>
  (await stripe.prices.list({ lookup_keys: [key], active: true, limit: 1 }, ...options)).data[0] ??
  null;

/**
 * Opens a row's new price in Stripe (00771, 00773) beside the one it follows:
 * the same product, currency, tax setting and metadata at the row's amount,
 * as ensureSlotCoupon makes a rate's coupon. An amount can't change on a
 * price, and subscriptions keep the old one. Null when the row has no older
 * price to follow. Two carts at once get the one price, by its lookup key.
 */
async function openNewPrice(stripe: Stripe, row: ResolvableRow): Promise<Stripe.Price | null> {
  const key = row.stripe_lookup_key ?? '';
  const before = NEW_KEY.exec(key)?.[1];
  const interval = addOnInterval(row);
  const old = before ? await activePrice(stripe, before) : null;
  if (!old) return null;
  try {
    return await stripe.prices.create({
      product: typeof old.product === 'string' ? old.product : old.product.id,
      currency: row.currency,
      unit_amount: row.price_cents,
      ...(interval ? { recurring: { interval } } : {}),
      lookup_key: key,
      ...(old.tax_behavior ? { tax_behavior: old.tax_behavior } : {}),
      ...(old.nickname ? { nickname: old.nickname } : {}),
      metadata: old.metadata,
    });
  } catch (err) {
    // Another cart opened it first: its key is taken.
    const raced = await activePrice(stripe, key);
    if (raced) return raced;
    throw err;
  }
}

/**
 * The row's Stripe price id: kept on the row, or found by its lookup key,
 * checked and kept. A new price that isn't open yet is opened first. Null
 * when the key finds no price or one that doesn't
 * fit the row (logged for staff): the add-on is then not sold.
 */
export async function resolveAddOnPrice(
  stripe: Stripe,
  row: ResolvableRow,
  /** How long to wait for Stripe, where a page waits with it. */
  options?: Stripe.RequestOptions,
): Promise<string | null> {
  if (row.stripe_price_id) return row.stripe_price_id;
  if (!row.stripe_lookup_key) return null;
  const price =
    (await activePrice(stripe, row.stripe_lookup_key, ...(options ? [options] : []))) ??
    (await openNewPrice(stripe, row));
  if (!price) {
    console.error(`[add-ons] No active Stripe price for ${row.stripe_lookup_key}`);
    return null;
  }
  const mismatch = priceMismatch(row, price);
  if (mismatch) {
    console.error(`[add-ons] Stripe price ${price.id} doesn't fit ${row.id}: ${mismatch}`);
    return null;
  }
  // Kept once: a row staff already set keeps theirs.
  const { error } = await supabaseAdmin
    .from('add_on_products')
    .update({ stripe_price_id: price.id })
    .eq('id', row.id)
    .is('stripe_price_id', null);
  if (error) console.error(`[add-ons] Couldn't keep ${row.id}'s price:`, error.message);
  return price.id;
}
