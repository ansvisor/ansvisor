import { createHmac, timingSafeEqual } from 'node:crypto';
import { SHOP_DOMAIN } from './config.js';

/**
 * Shopify's session token (#3812): the JWT an admin extension sends with
 * every fetch to the app's backend (Authorization: Bearer …). Shopify signs
 * it with the app's client secret (HS256). It names the shop the merchant is
 * in (`dest`, https://{shop}), is meant for this app (`aud`, the client id)
 * and lasts a minute. Nothing else in the request says which shop it is.
 */

/** Seconds of clock difference forgiven on exp and nbf. */
export const CLOCK_SKEW_S = 10;

function b64urlJson(part) {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * The shop of a valid session token, or null: a wrong signature, another
 * app's token, an expired one, or a `dest` that isn't a myshopify.com shop.
 *
 * @param {string|null|undefined} token
 * @param {{ apiKey: string, apiSecret: string }} config
 * @returns {string|null}
 */
export function shopFromSessionToken(token, config, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [head, body, signature] = parts;
  const header = b64urlJson(head);
  if (header?.alg !== 'HS256') return null;
  const expected = createHmac('sha256', config.apiSecret).update(`${head}.${body}`).digest();
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const claims = b64urlJson(body);
  if (!claims || typeof claims !== 'object') return null;
  const at = now / 1000;
  if (!(Number(claims.exp) + CLOCK_SKEW_S > at)) return null;
  if (claims.nbf !== undefined && !(Number(claims.nbf) - CLOCK_SKEW_S <= at)) return null;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(config.apiKey)) return null;
  let shop;
  try {
    const dest = new URL(String(claims.dest ?? ''));
    if (dest.protocol !== 'https:') return null;
    shop = dest.hostname.toLowerCase();
  } catch {
    return null;
  }
  return SHOP_DOMAIN.test(shop) ? shop : null;
}

/** The token of an `Authorization: Bearer …` header, or null. */
export function bearerToken(header) {
  const match = /^Bearer\s+(\S+)$/i.exec(String(header ?? '').trim());
  return match ? match[1] : null;
}
