import { timingSafeEqual } from 'node:crypto';
import supabaseAdmin from '../../config/supabase.js';
import { requestJson } from '../../connectors/http.js';
import { graphql } from '../../connectors/shopify/index.js';
import { logger } from '../logger.js';
import { openCredentials, readCredentials, sealCredentials } from '../catalog/credentials.js';
import { SHOPIFY_SCOPES } from './config.js';
import { ShopifyConnectError, callbackUrl, keepShopSource } from './connect.js';
import { verifyQueryHmac } from './hmac.js';
import { hashToken, newToken } from './oauth-state.js';
import { ShopifyGrantError, exchangeCode, scopesMatch } from './tokens.js';

/**
 * The app installed from Shopify (#1266): the App Store, or the app opened
 * in the store's admin, sends the merchant to /shopify/install, signed by
 * Shopify. No Ansvisor person is known yet, so:
 *
 *   1. /shopify/install checks Shopify's signature. A store already
 *      connected opens Ansvisor; otherwise the browser gets a one-time
 *      nonce in a cookie (INSTALL_COOKIE) and goes to Shopify's approve page
 *      with it as the state.
 *   2. /shopify/callback with that state and cookie (completeInstall):
 *      Shopify's signature, the nonce, exactly read_products. A store whose
 *      source a brand has gets its grant back (a reinstall). Any other is
 *      kept as a pending install: its grant sealed in shopify_installs, and
 *      a one-time claim link (CLAIM_TTL_MS, only its sha-256 kept).
 *   3. The person signs in or up in Ansvisor with the link, picks one of the
 *      brands they manage or makes one from the store, and the claim
 *      (claimInstall) moves the grant to that brand's Shopify source.
 */

export const INSTALL_COOKIE = 'shopify_install';
export const INSTALL_COOKIE_MAX_AGE_S = 10 * 60;
export const CLAIM_TTL_MS = 30 * 60 * 1000;

/** What a pending install's grant is sealed with: its shop, as a source's is with its id. */
const sealedFor = (shop) => `shopify-install:${shop}`;

/** The store's install row, or null. */
async function installOf(shop, db) {
  const { data, error } = await db
    .from('shopify_installs')
    .select('id, shop, source_id, uninstalled_at')
    .eq('shop', shop)
    .maybeSingle();
  if (error) throw new Error(`shopify_installs read: ${error.code ?? 'error'}`);
  return data ?? null;
}

/** A store connected to a brand, with a grant: its source's brand, or null. */
export async function connectedBrand(shop, { db = supabaseAdmin } = {}) {
  const install = await installOf(shop, db);
  if (!install?.source_id || install.uninstalled_at) return null;
  const { data: source } = await db
    .from('catalog_sources')
    .select('id, brand_id')
    .eq('id', install.source_id)
    .maybeSingle();
  if (!source) return null;
  const credentials = await readCredentials(source.id, { db });
  return credentials ? source.brand_id : null;
}

/**
 * /shopify/install: Shopify's signed request checked.
 * @returns {Promise<{ connectedTo: string } | { url: string, nonce: string }>}
 */
export async function startInstall(query, { config, db = supabaseAdmin, now = new Date() }) {
  if (!verifyQueryHmac(query, config.apiSecret, { now: now.getTime() })) {
    throw new ShopifyConnectError(400, 'invalid', 'This link from Shopify isn’t valid.');
  }
  const { shop } = query;
  const brandId = await connectedBrand(shop, { db });
  if (brandId) return { connectedTo: brandId };
  const nonce = newToken();
  const url = new URL(`https://${shop}/admin/oauth/authorize`);
  url.searchParams.set('client_id', config.apiKey);
  url.searchParams.set('scope', SHOPIFY_SCOPES.join(','));
  url.searchParams.set('redirect_uri', callbackUrl(config));
  url.searchParams.set('state', nonce);
  return { url: url.toString(), nonce };
}

/** The install cookie's value: the nonce and the shop it was made for. */
export const installCookie = (nonce, shop) => `${nonce}.${shop}`;

/** Whether the callback's state is the one this browser's install cookie holds, for this shop. */
export function matchesInstallCookie(cookie, state, shop) {
  if (typeof cookie !== 'string' || typeof state !== 'string' || !state) return false;
  const expected = Buffer.from(installCookie(state, shop));
  const got = Buffer.from(cookie);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/**
 * The callback of an install Shopify started, its cookie already matched.
 * @returns {Promise<{ brandId: string, source: object } | { claim: string }>}
 */
export async function completeInstall(
  query,
  { config, db = supabaseAdmin, request = requestJson, now = new Date() },
) {
  if (!verifyQueryHmac(query, config.apiSecret, { now: now.getTime() })) {
    throw new ShopifyConnectError(400, 'invalid', 'This link from Shopify isn’t valid.');
  }
  const { shop } = query;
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
  // A reinstall of a store a brand has: its source gets the grant back.
  const install = await installOf(shop, db);
  if (install?.source_id) {
    const { data: source } = await db
      .from('catalog_sources')
      .select('brand_id')
      .eq('id', install.source_id)
      .maybeSingle();
    if (source) {
      const kept = await keepShopSource(
        { brandId: source.brand_id, shop, userId: null, credentials },
        { db, now },
      );
      return { brandId: source.brand_id, source: kept };
    }
  }
  const claim = newToken();
  const at = now.toISOString();
  const { error } = await db.from('shopify_installs').upsert(
    {
      shop,
      source_id: null,
      secret: sealCredentials(sealedFor(shop), credentials),
      scopes: credentials.scope ?? '',
      claim_hash: hashToken(claim),
      claim_expires_at: new Date(now.getTime() + CLAIM_TTL_MS).toISOString(),
      installed_at: at,
      uninstalled_at: null,
      updated_at: at,
    },
    { onConflict: 'shop' },
  );
  if (error) throw new Error(`shopify_installs write: ${error.code ?? 'error'}`);
  return { claim };
}

const EXPIRED = () =>
  new ShopifyConnectError(
    410,
    'expired',
    'This link has expired or was used. Open the Ansvisor app in your Shopify admin again.',
  );

/** A pending install a claim link names, unexpired, or null. */
async function pendingOf(claim, { db, now }) {
  if (typeof claim !== 'string' || !claim) return null;
  const { data, error } = await db
    .from('shopify_installs')
    .select('id, shop, secret, claim_expires_at')
    .eq('claim_hash', hashToken(claim))
    .maybeSingle();
  if (error) throw new Error(`shopify_installs read: ${error.code ?? 'error'}`);
  if (!data?.secret || !data.claim_expires_at) return null;
  if (new Date(data.claim_expires_at).getTime() <= now.getTime()) return null;
  return data;
}

const STORE_QUERY = `query { shop { name primaryDomain { url } } }`;

/**
 * The store a claim link is for, for the page that connects it: its
 * address, and its name and storefront as Shopify gives them, for a brand
 * made from the store. Those two are null when Shopify can't be asked.
 */
export async function readClaim(
  claim,
  { db = supabaseAdmin, now = new Date(), request = requestJson } = {},
) {
  const pending = await pendingOf(claim, { db, now });
  if (!pending) throw EXPIRED();
  const credentials = openCredentials(sealedFor(pending.shop), pending.secret);
  let name = null;
  let domain = null;
  if (credentials?.accessToken) {
    try {
      const data = await graphql(
        { request, token: credentials.accessToken },
        pending.shop,
        STORE_QUERY,
      );
      name = String(data?.shop?.name ?? '').trim() || null;
      domain = new URL(data?.shop?.primaryDomain?.url).hostname || null;
    } catch (err) {
      logger.warn({ err: { name: err?.name } }, '[shopify] store details not read');
    }
  }
  return { shop: pending.shop, name, domain };
}

/**
 * Connects a pending install to a brand the caller may change (checked by
 * the route). The link works once: it is cleared before the grant moves.
 */
export async function claimInstall(
  { claim, brandId, userId },
  { db = supabaseAdmin, now = new Date() } = {},
) {
  const pending = await pendingOf(claim, { db, now });
  if (!pending) throw EXPIRED();
  const credentials = openCredentials(sealedFor(pending.shop), pending.secret);
  if (!credentials) throw EXPIRED();
  const { data: taken, error } = await db
    .from('shopify_installs')
    .update({ claim_hash: null, claim_expires_at: null })
    .eq('id', pending.id)
    .eq('claim_hash', hashToken(claim))
    .select('id');
  if (error) throw new Error(`shopify_installs write: ${error.code ?? 'error'}`);
  if (!taken?.length) throw EXPIRED();
  // keepShopSource writes the install row with its source and no sealed grant.
  return keepShopSource({ brandId, shop: pending.shop, userId, credentials }, { db, now });
}
