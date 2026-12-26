import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { REMOVED_WORDS } from './config.js';

/**
 * Shopify's webhooks to the app (#1266), each already checked with
 * Shopify's signature (routes/shopify.js). Each answers what to tell
 * Shopify; each is safe to receive twice, as Shopify may send one again.
 *
 *   - products/create, products/update, products/delete: the store's
 *     source is marked to be read again (catalog_sources.sync_requested_at);
 *     the sweep reads it within minutes, at most once every 5 minutes
 *     (sweepRequestedSources in lib/catalog/sources.js), not per webhook.
 *   - app/uninstalled: the grant is deleted at once and the source says
 *     "disconnected" (the app was removed), its products kept until the
 *     store asks for them to go (shop/redact) or the brand removes it.
 *   - shop/redact (48 hours after an uninstall): the store's source, its
 *     products and its install row are deleted.
 *   - customers/data_request, customers/redact: Ansvisor reads products
 *     only (read_products) and keeps no customer of the store, so there is
 *     nothing to send or delete.
 */

export const PRODUCT_TOPICS = Object.freeze([
  'products/create',
  'products/update',
  'products/delete',
]);

/** The store's install row, with its source, or null. */
async function installOf(shop, db) {
  const { data, error } = await db
    .from('shopify_installs')
    .select('id, shop, source_id')
    .eq('shop', shop)
    .maybeSingle();
  if (error) throw new Error(`shopify_installs read: ${error.code ?? 'error'}`);
  return data ?? null;
}

async function productsChanged(install, { db, now }) {
  if (!install?.source_id) return;
  // Once until it is read: a burst of webhooks keeps the first ask's time.
  const { error } = await db
    .from('catalog_sources')
    .update({ sync_requested_at: now.toISOString() })
    .eq('id', install.source_id)
    .is('sync_requested_at', null);
  if (error) throw new Error(`catalog_sources write: ${error.code ?? 'error'}`);
}

async function uninstalled(install, { db, now }) {
  if (!install) return;
  const at = now.toISOString();
  if (install.source_id) {
    const removed = await db
      .from('catalog_source_credentials')
      .delete()
      .eq('source_id', install.source_id);
    if (removed.error) {
      throw new Error(`catalog_source_credentials delete: ${removed.error.code ?? 'error'}`);
    }
    const { error } = await db
      .from('catalog_sources')
      .update({ last_status: 'disconnected', last_error: REMOVED_WORDS, sync_requested_at: null })
      .eq('id', install.source_id);
    if (error) throw new Error(`catalog_sources write: ${error.code ?? 'error'}`);
  }
  const { error } = await db
    .from('shopify_installs')
    .update({ uninstalled_at: at, updated_at: at, secret: null, claim_hash: null })
    .eq('id', install.id);
  if (error) throw new Error(`shopify_installs write: ${error.code ?? 'error'}`);
}

async function shopRedact(install, { db }) {
  if (!install) return;
  if (install.source_id) {
    // Its products, variants, images and grant go with it (on delete cascade).
    const { error } = await db.from('catalog_sources').delete().eq('id', install.source_id);
    if (error) throw new Error(`catalog_sources delete: ${error.code ?? 'error'}`);
  }
  const { error } = await db.from('shopify_installs').delete().eq('id', install.id);
  if (error) throw new Error(`shopify_installs delete: ${error.code ?? 'error'}`);
}

/**
 * Handles one webhook Shopify sent for `shop`.
 * @param {{ topic: string, shop: string }} webhook
 * @returns {Promise<{ status: number }>} what to answer Shopify
 */
export async function handleWebhook(
  { topic, shop },
  { db = supabaseAdmin, now = new Date() } = {},
) {
  const ctx = { db, now };
  if (topic === 'customers/data_request' || topic === 'customers/redact') {
    return { status: 200 };
  }
  const install = await installOf(shop, db);
  if (PRODUCT_TOPICS.includes(topic)) await productsChanged(install, ctx);
  else if (topic === 'app/uninstalled') await uninstalled(install, ctx);
  else if (topic === 'shop/redact') await shopRedact(install, ctx);
  else logger.info({ topic }, '[shopify] webhook topic not handled');
  return { status: 200 };
}
