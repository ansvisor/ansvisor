/**
 * What the agent readiness level (agent-readiness.js) reads a store by:
 * whether the site sells products, whether the audited page is a product's,
 * and, when it isn't, one product page it links to, read once.
 *
 * - The site sells when the page has a cart or an "Add to cart", or is
 *   itself a product with an offer. A review or an article that marks up
 *   someone else's product isn't a store.
 * - One product page at most is read, with the free reader (safe-fetch:
 *   public addresses, on the page's own site only), and only when robots.txt
 *   lets Ansvisor's reader in. Nothing is put in a cart, no checkout opened.
 */

import { auditContextOf } from './html-context.js';
import { robotsAllows } from './google-eligibility.js';
import { allNodes, classifyLinks, jsonLd, metaContent, typesOf } from './signals/helpers.js';
import { hasWords } from './agent-readiness-words.js';
import { normHost } from './host.js';
import { fetchPage } from '../safe-fetch.js';

export const PRODUCT_READ = Object.freeze({ timeoutMs: 8_000, maxBytes: 2 * 1024 * 1024 });

const CART_PATH =
  /\/(?:cart|basket|sepet|sepetim|warenkorb|panier|carrito|cesta|carrello|carrinho|winkelwagen|winkelmand|koszyk)(?:[/.]|$)/i;
const PRODUCT_PATH =
  /\/(?:products?|p|dp|items?|urun|urunler|produkte?|produits?|productos?|prodott[io]|produtos?|producten?|produkty?)\/[^/]+|-p-\d+(?:$|[/.])/i;

const PRODUCT_TYPES = ['product', 'productgroup'];
const ARTICLE_TYPES = ['article', 'blogposting', 'newsarticle', 'techarticle', 'review'];
const isOf = (node, types) => typesOf(node).some((t) => types.includes(t));
const offersOf = (node) => [node.offers, ...[node.hasVariant].flat().map((v) => v?.offers)].flat();

/** The page's products with an offer, from its JSON-LD: a group's variants are one with it. */
function productsWithOffer(ctx) {
  const { nodes } = jsonLd(ctx);
  const all = allNodes(nodes);
  const variants = new Set(all.flatMap((n) => [n.hasVariant].flat()).filter(Boolean));
  return all.filter((n) => isOf(n, PRODUCT_TYPES) && !variants.has(n) && offersOf(n).some(Boolean));
}

/** Whether the page links to a cart, or has a control that adds to one. */
function hasCart(ctx) {
  if (classifyLinks(ctx).internal.some((u) => CART_PATH.test(u.pathname))) return true;
  return ctx
    .$('button, a, input[type="submit" i], input[type="button" i], [role="button"]')
    .toArray()
    .some((el) => {
      const $el = ctx.$(el);
      const label = $el.text().trim() || $el.attr('aria-label') || $el.attr('value') || '';
      return label.length <= 60 && hasWords('cart', label);
    });
}

const isArticle = (ctx) =>
  metaContent(ctx, 'og:type') === 'article' ||
  jsonLd(ctx).nodes.some((n) => isOf(n, ARTICLE_TYPES));

/** Whether the page is one product's own. */
export function isProductPage(ctx) {
  if (isArticle(ctx)) return false;
  if (metaContent(ctx, 'og:type') === 'product') return true;
  if (productsWithOffer(ctx).length === 1) return true;
  return PRODUCT_PATH.test(new URL(ctx.url).pathname) && hasCart(ctx);
}

/** Whether the site sells products, as far as the page shows. */
export function sellsProducts(ctx) {
  return hasCart(ctx) || isProductPage(ctx);
}

/** The first product page the page links to that robots.txt lets Ansvisor read, or null. */
export function productLink(ctx) {
  const own = new URL(ctx.url).pathname;
  const link = classifyLinks(ctx).internal.find(
    (u) =>
      u.pathname !== own &&
      PRODUCT_PATH.test(u.pathname) &&
      robotsAllows(ctx.robotsTxt, 'ansvisorbot', `${u.pathname}${u.search}`).allowed,
  );
  if (!link) return null;
  link.hash = '';
  return link.href;
}

/**
 * The product page the store's level is read from: null when the page is
 * itself one, the site sells nothing, or none could be read. Never throws.
 * @returns {Promise<import('./context.js').AuditContext|null>}
 */
export async function readProductPage(ctx, { fetchImpl = fetchPage } = {}) {
  try {
    if (isProductPage(ctx) || !sellsProducts(ctx)) return null;
    const link = productLink(ctx);
    if (!link) return null;
    const host = normHost(link);
    const page = await fetchImpl(link, {
      ...PRODUCT_READ,
      truncate: true,
      allowUrl: (url) => normHost(url.href) === host,
    });
    const product = auditContextOf({
      url: page.url ?? link,
      statusCode: page.status,
      html: page.html ?? '',
      robotsTxt: ctx.robotsTxt,
      llmsTxt: null,
    });
    // A link that only looked like a product's, or one filled in by JavaScript, says nothing.
    return isProductPage(product) ? product : null;
  } catch {
    return null;
  }
}
