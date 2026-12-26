import supabaseAdmin from '../../config/supabase.js';
import { requestJson } from '../../connectors/http.js';
import { saveCredentials } from '../catalog/credentials.js';
import { SHOPIFY_SCOPES, shopifyAllowedFor } from './config.js';
import { verifyQueryHmac } from './hmac.js';
import { consumeState, createState } from './oauth-state.js';
import { normalizeShop } from './shop.js';
import { ShopifyGrantError, exchangeCode, scopesMatch } from './tokens.js';

/**
 * Connecting a Shopify store from Ansvisor (#1266): the person types the
 * shop, is sent to Shopify to approve `read_products`, and comes back to
 * /shopify/callback, where the grant is checked and kept as the brand's
 * catalog source of kind 'shopify' (one connection row, whichever way the
 * app was installed). A shop feeds one brand only (shopify_installs.shop and
 * .source_id are unique, 00697).
 *
 * The grant never goes in a log, an error or a redirect.
 */

export class ShopifyConnectError extends Error {
  /**
   * @param {number} status
   * @param {'not_configured'|'not_allowed'|'invalid_shop'|'shop_taken'|'invalid'|'expired'|'scopes'|'refused'|'too_many'|'forbidden'} code
   * @param {string} message
   */
  constructor(status, code, message) {
    super(message);
    this.name = 'ShopifyConnectError';
    this.status = status;
    this.code = code;
  }
}

const SOURCE_COLUMNS =
  'id, brand_id, kind, format, url, account, label, last_synced_at, last_orders_synced_at';

/** Where Shopify sends the person back. */
export const callbackUrl = (config) => `${config.serverUrl}/shopify/callback`;

/** The brand a shop already feeds, or null. */
async function brandOfShop(shop, db) {
  const { data: install, error } = await db
    .from('shopify_installs')
    .select('source_id')
    .eq('shop', shop)
    .maybeSingle();
  if (error) throw new Error(`shopify_installs read: ${error.code ?? 'error'}`);
  if (!install?.source_id) return null;
  const { data: source } = await db
    .from('catalog_sources')
    .select('brand_id')
    .eq('id', install.source_id)
    .maybeSingle();
  return source?.brand_id ?? null;
}

const TAKEN = () =>
  new ShopifyConnectError(
    409,
    'shop_taken',
    'This store is connected to another brand already. Remove it there first.',
  );

/**
 * The address on Shopify where the person approves the app for a brand. The
 * caller has checked that the person may change the brand's catalog.
 *
 * @param {{ brandId: string, organizationId: string, userId: string, shop: unknown }} input
 * @returns {Promise<{ url: string, shop: string }>}
 */
export async function startConnect(
  { brandId, organizationId, userId, shop: typed },
  { config, db = supabaseAdmin, now = new Date() },
) {
  if (!config) {
    throw new ShopifyConnectError(
      503,
      'not_configured',
      'Shopify isn’t set up on this server yet.',
    );
  }
  if (!shopifyAllowedFor(config, organizationId)) {
    throw new ShopifyConnectError(403, 'not_allowed', 'Shopify isn’t open to this workspace yet.');
  }
  const shop = normalizeShop(typed);
  if (!shop) {
    throw new ShopifyConnectError(
      400,
      'invalid_shop',
      'Enter the store’s address ending in .myshopify.com.',
    );
  }
  const owner = await brandOfShop(shop, db);
  if (owner && owner !== brandId) throw TAKEN();
  const state = await createState({ userId, organizationId, brandId, shop }, { db, now });
  const url = new URL(`https://${shop}/admin/oauth/authorize`);
  url.searchParams.set('client_id', config.apiKey);
  url.searchParams.set('scope', SHOPIFY_SCOPES.join(','));
  url.searchParams.set('redirect_uri', callbackUrl(config));
  url.searchParams.set('state', state);
  return { url: url.toString(), shop };
}

/**
 * The brand's Shopify source with this grant: made, or the one it has (a
 * reconnect), its grant replaced and its last failure cleared.
 */
export async function keepShopSource(
  { brandId, shop, userId, credentials },
  { db = supabaseAdmin, now = new Date() } = {},
) {
  const owner = await brandOfShop(shop, db);
  if (owner && owner !== brandId) throw TAKEN();
  let { data: source } = await db
    .from('catalog_sources')
    .select(SOURCE_COLUMNS)
    .eq('brand_id', brandId)
    .eq('kind', 'shopify')
    .eq('account', shop)
    .maybeSingle();
  let made = false;
  if (!source) {
    const inserted = await db
      .from('catalog_sources')
      .insert({
        brand_id: brandId,
        kind: 'shopify',
        account: shop,
        url: `https://${shop}`,
        label: 'Shopify',
        created_by: userId,
      })
      .select(SOURCE_COLUMNS)
      .single();
    if (inserted.error?.code === '23514') {
      throw new ShopifyConnectError(409, 'too_many', 'A brand has 10 catalog sources at most.');
    }
    if (inserted.error || !inserted.data) {
      throw new Error(`catalog_sources write: ${inserted.error?.code ?? 'no row'}`);
    }
    source = inserted.data;
    made = true;
  }
  try {
    await saveCredentials(source.id, credentials, { setBy: userId, db });
  } catch (err) {
    // A store source never stays without its grant.
    if (made) await db.from('catalog_sources').delete().eq('id', source.id);
    throw err;
  }
  await db
    .from('catalog_sources')
    .update({ last_status: null, last_error: null })
    .eq('id', source.id);
  const at = now.toISOString();
  const { error } = await db.from('shopify_installs').upsert(
    {
      shop,
      source_id: source.id,
      scopes: credentials.scope ?? '',
      secret: null,
      claim_hash: null,
      claim_expires_at: null,
      installed_at: at,
      uninstalled_at: null,
      updated_at: at,
    },
    { onConflict: 'shop' },
  );
  if (error?.code === '23505') throw TAKEN();
  if (error) throw new Error(`shopify_installs write: ${error.code ?? 'error'}`);
  return source;
}

/**
 * The callback, checked and kept: Shopify's signature, the state started
 * here for this shop, the person still allowed (`checkWriter`), the grant
 * exchanged and exactly `read_products`.
 *
 * @param {Record<string, unknown>} query the callback's query
 * @param {{ config: object, checkWriter: (brandId: string, userId: string) => Promise<void>, db?: object, request?: Function, now?: Date }} options
 * @returns {Promise<{ brandId: string, source: object, organizationId: string, userId: string }>}
 */
export async function completeConnect(
  query,
  { config, checkWriter, db = supabaseAdmin, request = requestJson, now = new Date() },
) {
  if (!config) {
    throw new ShopifyConnectError(
      503,
      'not_configured',
      'Shopify isn’t set up on this server yet.',
    );
  }
  if (!verifyQueryHmac(query, config.apiSecret, { now: now.getTime() })) {
    throw new ShopifyConnectError(400, 'invalid', 'This link from Shopify isn’t valid.');
  }
  const { shop } = query;
  const started = await consumeState(query.state, shop, { db, now });
  if (!started) {
    throw new ShopifyConnectError(
      400,
      'expired',
      'This connection was started too long ago, or elsewhere. Start it again.',
    );
  }
  try {
    await checkWriter(started.brand_id, started.user_id);
  } catch {
    throw new ShopifyConnectError(
      403,
      'forbidden',
      'Only admins and managers can connect a store.',
    );
  }
  let credentials;
  try {
    credentials = await exchangeCode({ shop, code: query.code }, config, { request, now });
  } catch (err) {
    if (err instanceof ShopifyGrantError) {
      throw new ShopifyConnectError(400, 'refused', 'Shopify didn’t give access. Start again.');
    }
    throw err;
  }
  if (!scopesMatch(credentials.scope)) {
    throw new ShopifyConnectError(
      400,
      'scopes',
      'Shopify gave other access than Ansvisor asks for. Start again.',
    );
  }
  const source = await keepShopSource(
    { brandId: started.brand_id, shop, userId: started.user_id, credentials },
    { db, now },
  );
  return {
    brandId: started.brand_id,
    source,
    organizationId: started.organization_id,
    userId: started.user_id,
  };
}

/** Where the person lands in the web app after the callback: the Shopify panel, with how it went. */
export function landingUrl(config, { result, brandId } = {}) {
  const url = new URL('/dashboard/settings/integrations', config.appUrl);
  url.searchParams.set('integration', 'shopify');
  url.searchParams.set('shopify', result);
  if (brandId) url.searchParams.set('brand', brandId);
  return url.toString();
}
