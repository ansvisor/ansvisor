/**
 * The Shopify app's setup on this server (#1266). The app is a public app in
 * the company's Shopify Partner account; its client id and secret come from
 * there:
 *   - SHOPIFY_API_KEY, SHOPIFY_API_SECRET: the app's client credentials;
 *   - PUBLIC_SERVER_URL: this API's public https address, where Shopify sends
 *     the person back (/shopify/callback) and posts webhooks (/shopify/webhooks);
 *   - PUBLIC_APP_URL: the web app, where the person lands afterwards;
 *   - SHOPIFY_ALLOWED_ORGS (optional): workspace ids, comma separated, that
 *     may connect a store. Until the App Store listing is approved (#1269),
 *     only development stores can install the app, so the cloud keeps it to
 *     its own workspace. Empty: every workspace.
 * Store connections also need CONNECTOR_CREDENTIALS_KEY (catalog/credentials.js).
 */

/** The Admin API version every call names. Raised once a quarter (supported 12 months). */
export const SHOPIFY_API_VERSION = '2026-10';

/** What the app asks for: products only. Orders (#1267) and writes come later. */
export const SHOPIFY_SCOPES = ['read_products'];

/** A shop's domain: its myshopify.com name, never a custom domain. */
export const SHOP_DOMAIN = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/**
 * The app's setup, or null when this server has none (or no key to keep a
 * grant): Shopify is then off, and its card says so.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ apiKey: string, apiSecret: string, serverUrl: string, appUrl: string, allowedOrgs: string[] } | null}
 */
export function shopifyConfig(env = process.env) {
  const apiKey = env.SHOPIFY_API_KEY?.trim();
  const apiSecret = env.SHOPIFY_API_SECRET?.trim();
  const serverUrl = httpsOrigin(env.PUBLIC_SERVER_URL);
  const appUrl = httpsOrigin(env.PUBLIC_APP_URL, { allowLocal: true });
  if (!apiKey || !apiSecret || !serverUrl || !appUrl) return null;
  if (!keyReady(env.CONNECTOR_CREDENTIALS_KEY)) return null;
  const allowedOrgs = (env.SHOPIFY_ALLOWED_ORGS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return { apiKey, apiSecret, serverUrl, appUrl, allowedOrgs };
}

/** Whether a workspace may connect a store with this setup. */
export function shopifyAllowedFor(config, organizationId) {
  if (!config) return false;
  return config.allowedOrgs.length === 0 || config.allowedOrgs.includes(organizationId);
}

/** Whether the key that seals store grants is there (catalog/credentials.js: 32 bytes, base64). */
function keyReady(raw) {
  return !!raw && Buffer.from(raw, 'base64').length === 32;
}

/** An address's origin when it is https (or a local http one, for the web in development). */
function httpsOrigin(value, { allowLocal = false } = {}) {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol === 'https:' || (allowLocal && local && url.protocol === 'http:')) {
      return url.origin;
    }
  } catch {
    // Not an address.
  }
  return null;
}

/** What a store's source says once the app is removed from it (app/uninstalled). */
export const REMOVED_WORDS =
  'The Ansvisor app was removed from this Shopify store. Connect it again to read its products.';
