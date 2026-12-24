import { createHmac, timingSafeEqual } from 'node:crypto';
import { SHOP_DOMAIN } from './config.js';

/**
 * Shopify's signatures (#1266), checked with the app's client secret:
 *   - a request Shopify sends the person's browser to (the install link from
 *     the App Store, the OAuth callback) carries `hmac`: hex HMAC-SHA256 of
 *     its other query parameters, sorted by name, as `name=value` joined
 *     with `&`. Its `timestamp` (seconds) is checked too, so an old link
 *     can't be replayed;
 *   - a webhook carries X-Shopify-Hmac-Sha256: base64 HMAC-SHA256 of its raw
 *     body, before any parsing.
 * Every comparison takes the same time whatever matches.
 */

/** How old a signed link may be. */
export const QUERY_MAX_AGE_S = 5 * 60;

function sameBytes(a, b) {
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The query's message as Shopify signs it: every parameter but `hmac` and
 * `signature`, sorted by name. A repeated parameter (`ids[]`) joins its
 * values the way Shopify writes them: `["1", "2"]`.
 */
export function signedMessage(query) {
  return Object.keys(query)
    .filter((name) => name !== 'hmac' && name !== 'signature')
    .sort()
    .map((name) => {
      const value = query[name];
      const text = Array.isArray(value)
        ? `[${value.map((v) => JSON.stringify(String(v))).join(', ')}]`
        : String(value ?? '');
      return `${name}=${text}`;
    })
    .join('&');
}

/**
 * Whether a query Shopify signed is genuine and recent, for this shop.
 *
 * @param {Record<string, string|string[]|undefined>} query the request's parsed query
 * @param {string} secret the app's client secret
 * @param {{ now?: number }} [options] now in ms, for tests
 */
export function verifyQueryHmac(query, secret, { now = Date.now() } = {}) {
  if (!query || typeof query.hmac !== 'string' || !/^[0-9a-f]{64}$/i.test(query.hmac)) {
    return false;
  }
  if (typeof query.shop !== 'string' || !SHOP_DOMAIN.test(query.shop)) return false;
  const timestamp = Number(query.timestamp);
  if (!Number.isInteger(timestamp)) return false;
  const age = now / 1000 - timestamp;
  // A minute of clock difference either way is allowed.
  if (age > QUERY_MAX_AGE_S || age < -60) return false;
  const expected = createHmac('sha256', secret).update(signedMessage(query)).digest();
  return sameBytes(Buffer.from(query.hmac.toLowerCase(), 'hex'), expected);
}

/**
 * Whether a webhook's body is the one Shopify signed.
 *
 * @param {Buffer} rawBody the body's bytes as received
 * @param {string|string[]|undefined} header X-Shopify-Hmac-Sha256
 * @param {string} secret the app's client secret
 */
export function verifyWebhookHmac(rawBody, header, secret) {
  if (!Buffer.isBuffer(rawBody) || typeof header !== 'string' || !header) return false;
  let given;
  try {
    given = Buffer.from(header, 'base64');
  } catch {
    return false;
  }
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return sameBytes(given, expected);
}
