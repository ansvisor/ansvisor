import { ConnectorHttpError, requestJson } from '../../connectors/http.js';
import { SHOPIFY_SCOPES, SHOP_DOMAIN } from './config.js';

/**
 * A shop's grant (#1266). Public apps must use expiring offline tokens
 * (Shopify, from 1 April 2026 for new apps): the access token lasts about an
 * hour and comes with a refresh token (90 days) that gets a new pair without
 * the merchant. Each refresh retires the old refresh token, so the new pair
 * is saved before anything else uses it.
 *
 * Kept as the store's credentials (catalog/credentials.js), all strings:
 *   { accessToken, refreshToken, expiresAt, refreshExpiresAt, scope }
 * expiresAt and refreshExpiresAt are ISO times. None of it is ever logged.
 */

/** A token closer than this to its end is refreshed before a call. */
export const REFRESH_EARLY_MS = 5 * 60 * 1000;

/** Shopify refused the grant for good: the merchant reconnects the store. */
export class ShopifyGrantError extends Error {
  constructor(message = 'Shopify refused the store’s grant. Reconnect the store.') {
    super(message);
    this.name = 'ShopifyGrantError';
  }
}

function tokenUrl(shop) {
  if (!SHOP_DOMAIN.test(shop ?? '')) throw new Error('not a shop domain');
  return `https://${shop}/admin/oauth/access_token`;
}

/** The scopes a grant gives, as a sorted list. */
export function scopesOf(scope) {
  return [
    ...new Set(
      String(scope ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].sort();
}

/**
 * Whether a grant gives exactly what the app asks for. Shopify may list an
 * implied scope (`read_products` comes with `write_products`), so a grant
 * that gives write access is refused: the app never holds more than it reads.
 */
export function scopesMatch(scope) {
  const given = scopesOf(scope);
  return given.length === SHOPIFY_SCOPES.length && SHOPIFY_SCOPES.every((s) => given.includes(s));
}

/** The credentials from a token endpoint's answer, or a ShopifyGrantError. */
export function credentialsFrom(data, now = new Date()) {
  const accessToken = typeof data?.access_token === 'string' ? data.access_token : '';
  const refreshToken = typeof data?.refresh_token === 'string' ? data.refresh_token : '';
  const expiresIn = Number(data?.expires_in);
  const refreshExpiresIn = Number(data?.refresh_token_expires_in);
  if (!accessToken || !refreshToken || !(expiresIn > 0)) {
    throw new ShopifyGrantError('Shopify didn’t give an expiring grant. Try connecting again.');
  }
  const at = now.getTime();
  return {
    accessToken,
    refreshToken,
    expiresAt: new Date(at + expiresIn * 1000).toISOString(),
    refreshExpiresAt:
      refreshExpiresIn > 0 ? new Date(at + refreshExpiresIn * 1000).toISOString() : '',
    scope: scopesOf(data?.scope).join(','),
  };
}

async function callTokenEndpoint(shop, form, { request }) {
  try {
    const { data } = await request(tokenUrl(shop), { method: 'POST', form });
    return data;
  } catch (err) {
    // 400 (a used or wrong code) and 401 (invalid_grant) are final.
    if (err instanceof ConnectorHttpError && (err.code === 'auth' || err.status === 400)) {
      throw new ShopifyGrantError();
    }
    throw err;
  }
}

/**
 * The grant for the code Shopify sent back to the callback.
 *
 * @param {{ shop: string, code: string }} input
 * @param {{ apiKey: string, apiSecret: string }} config
 */
export async function exchangeCode(
  { shop, code },
  config,
  { request = requestJson, now = new Date() } = {},
) {
  if (typeof code !== 'string' || !code || code.length > 500) throw new ShopifyGrantError();
  const data = await callTokenEndpoint(
    shop,
    { client_id: config.apiKey, client_secret: config.apiSecret, code, expiring: '1' },
    { request },
  );
  return credentialsFrom(data, now);
}

/** A new pair for the grant's refresh token. */
export async function refreshGrant(
  shop,
  credentials,
  config,
  { request = requestJson, now = new Date() } = {},
) {
  if (!credentials?.refreshToken) throw new ShopifyGrantError();
  const data = await callTokenEndpoint(
    shop,
    {
      client_id: config.apiKey,
      client_secret: config.apiSecret,
      grant_type: 'refresh_token',
      refresh_token: credentials.refreshToken,
    },
    { request },
  );
  return credentialsFrom(data, now);
}

/**
 * The grant ready to call with: refreshed first when it ends within
 * REFRESH_EARLY_MS, the new pair saved (`save`) before it is used.
 *
 * @param {string} shop
 * @param {object} credentials
 * @param {{ apiKey: string, apiSecret: string }} config
 * @param {{ save: (credentials: object) => Promise<void>, request?: Function, now?: Date }} options
 */
export async function freshGrant(shop, credentials, config, { save, request, now = new Date() }) {
  const ends = Date.parse(credentials?.expiresAt ?? '');
  if (credentials?.accessToken && ends - now.getTime() > REFRESH_EARLY_MS) return credentials;
  const next = await refreshGrant(shop, credentials, config, { request, now });
  await save(next);
  return next;
}
