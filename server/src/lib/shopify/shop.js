import { SHOP_DOMAIN } from './config.js';

/**
 * A shop's myshopify.com domain from what a person typed (#1266): the store's
 * name alone ("acme-outdoor"), its myshopify.com domain, an address on it, or
 * its Shopify admin address (admin.shopify.com/store/acme-outdoor). A custom
 * domain can't be told apart from any other site, so it isn't taken: the
 * person is asked for the myshopify.com one. Null when it isn't a shop.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function normalizeShop(value) {
  if (typeof value !== 'string') return null;
  let text = value.trim().toLowerCase();
  if (!text || text.length > 300) return null;
  text = text.replace(/^https?:\/\//, '');
  const admin = /^admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)(?:[/?#]|$)/.exec(text);
  if (admin) text = admin[1];
  else text = text.split(/[/?#]/)[0];
  if (!text.includes('.')) text = `${text}.myshopify.com`;
  return SHOP_DOMAIN.test(text) && text.length <= 255 ? text : null;
}
