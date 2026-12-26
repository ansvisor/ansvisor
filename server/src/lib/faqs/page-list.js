import supabaseAdmin from '../../config/supabase.js';
import { brandSite, categorySlug } from '../catalog/category-pages.js';
import { selectInChunks } from '../chunked-in.js';
import { onBrandDomain } from '../audit/host.js';
import { checkPageUrl } from '../safe-fetch.js';
import { sitemapPages } from '../site-pages.js';
import { foldLetters } from '../letters.js';
import { clip } from './text.js';

/**
 * The pages Content › FAQs offers (#3867): the ones FAQs were asked for,
 * then the brand's category and service pages from the page inventory
 * (site_pages and the rest of its sitemap), then its catalog's products, or
 * the inventory's product pages for a brand without a catalog. A page's kind
 * is read from its address; a person says it for one they add.
 */

export const PAGE_TYPES = ['product', 'category', 'service'];
export const PAGE_SIZE = 25;
/** How long a brand's inventory is kept in memory: the list is paged through. */
const INVENTORY_MS = 60_000;
const INVENTORY_BRANDS = 50;
/** Pages FAQs were asked for, read at most. */
const MAX_TRACKED = 1000;
/** Addresses in one filter: they are long, and a request's own address isn't. */
const ADDRESS_CHUNK = 20;

const PRODUCT =
  /\/(products?|product-page|p|dp|items?|urun(ler)?|produkte?|produits?|productos?|prodott[oi]|features?|ozellik(ler)?|funktionen)\/[^/]+/;
const SERVICE =
  /\/(services?|hizmet(ler|lerimiz)?|leistungen|prestations?|servicios?|servizi|servicos|diensten|solutions?|cozum(ler)?|losungen|soluciones|use-cases?|treatments?|courses?|egitim(ler)?|kurslar)\/[^/]+/;
/** Writing, help and the like: not a page a buyer decides on. */
const NOT_A_PAGE =
  /\/(blogs?|news|articles?|posts?|haber(ler)?|help|docs|support|author|tag|etiket)(\/|$)/;

/**
 * One address however it is written: host without www, path without its last
 * slash. The query goes (utm_source, variant), but where it is what names the
 * page (/index.php?product_id=5).
 */
export function urlKey(url) {
  const { hostname, pathname, search } = new URL(url);
  const host = hostname.toLowerCase().replace(/^www\./, '');
  const query = pathname === '/' || /\.(php|aspx?|jsp)$/i.test(pathname) ? search : '';
  return `${host}${pathname.replace(/\/+$/, '')}${query}`.slice(0, 2048);
}

/** What kind of page an address is, or null when it doesn't say. */
export function pageTypeOf(url) {
  let path;
  try {
    path = foldLetters(decodeURI(new URL(url).pathname));
  } catch {
    return null;
  }
  if (NOT_A_PAGE.test(path)) return null;
  if (PRODUCT.test(path)) return 'product';
  if (categorySlug(url)) return 'category';
  if (SERVICE.test(path)) return 'service';
  return null;
}

/** A page's name from its address, when nothing read it: "filter-coffee" → "Filter coffee". */
export function nameFromUrl(url) {
  const { hostname, pathname } = new URL(url);
  const last = pathname.split('/').filter(Boolean).pop() ?? '';
  let words = last;
  try {
    words = decodeURIComponent(last);
  } catch {
    // A broken escape is shown as it is.
  }
  words = words
    .replace(/\.(html?|php|aspx?)$/i, '')
    .replace(/[-_+]+/g, ' ')
    .trim();
  return words ? words[0].toUpperCase() + words.slice(1) : hostname;
}

/** A read title without the site's name after it: "Filter coffee | Brewline" → "Filter coffee". */
export const shortTitle = (title) =>
  clip(
    String(title ?? '')
      .split(/\s+[|–—]\s+/)[0]
      .trim(),
    300,
  );

const inventories = new Map();

/** The brand's inventory pages whose address says what they are. */
async function inventory(brandId, db) {
  const kept = inventories.get(brandId);
  if (kept && kept.until > Date.now()) return kept.pages;
  const [read, rest] = await Promise.all([
    db.from('site_pages').select('url, title, h1, fetch_status').eq('brand_id', brandId),
    sitemapPages(brandId, { db }),
  ]);
  if (read.error) throw new Error(`site pages read: ${read.error.message}`);
  const pages = [];
  for (const page of [...(read.data ?? []).filter((p) => !(p.fetch_status >= 400)), ...rest]) {
    const type = pageTypeOf(page.url);
    if (!type) continue;
    pages.push({
      url: page.url,
      key: urlKey(page.url),
      type,
      name: shortTitle(page.h1 || page.title) || nameFromUrl(page.url),
    });
  }
  const order = { category: 0, service: 1, product: 2 };
  pages.sort((a, b) => order[a.type] - order[b.type] || a.name.localeCompare(b.name));
  if (inventories.size >= INVENTORY_BRANDS) inventories.delete(inventories.keys().next().value);
  inventories.set(brandId, { pages, until: Date.now() + INVENTORY_MS });
  return pages;
}

/** Forgets what is in memory (tests). */
export const forgetInventories = () => inventories.clear();

const matches = (page, words) =>
  !words || foldLetters(`${page.name} ${page.url}`).includes(foldLetters(words));

/** The brand's own FAQ page rows, the ones worked on last first. */
async function trackedPages(brandId, db) {
  const { data, error } = await db
    .from('faq_pages')
    .select('id, url, url_key, name, page_type, product_id, added, existing_count, created_at')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: false })
    .limit(MAX_TRACKED);
  if (error) throw new Error(`faq_pages read: ${error.message}`);
  return data ?? [];
}

/**
 * A page of the list. `rows` are { id, url, name, type, productId, existing };
 * id is null for one never asked for. `setPages`: the ids of the pages with a
 * set, which come first with the added ones.
 */
export async function listPages(
  brandId,
  { type = null, search = '', offset = 0, setPages = new Set(), db = supabaseAdmin } = {},
) {
  const [tracked, pages, catalog] = await Promise.all([
    trackedPages(brandId, db),
    inventory(brandId, db),
    db
      .from('catalog_products')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .is('removed_at', null)
      .not('url', 'is', null),
  ]);
  if (catalog.error) throw new Error(`catalog_products count: ${catalog.error.message}`);
  const hasCatalog = (catalog.count ?? 0) > 0;
  const words = clip(search, 200);
  const known = new Map(tracked.map((p) => [p.url_key, p]));
  const fits = (p) => (!type || p.type === type) && matches(p, words);
  const own = (p) => ({
    id: p.id,
    url: p.url,
    name: p.name,
    type: p.page_type,
    productId: p.product_id,
    existing: p.existing_count,
  });

  const front = tracked.filter((p) => p.added || setPages.has(p.id)).map(own);
  const frontKeys = new Set(front.map((p) => urlKey(p.url)));
  const middle = pages
    .filter((p) => !frontKeys.has(p.key) && !(hasCatalog && p.type === 'product'))
    .map((p) => {
      const row = known.get(p.key);
      return {
        id: row?.id ?? null,
        url: p.url,
        name: p.name,
        type: p.type,
        productId: null,
        existing: row?.existing_count ?? null,
      };
    });
  const head = [...front, ...middle].filter(fits);
  const rows = head.slice(offset, offset + PAGE_SIZE);
  let total = head.length;

  if (hasCatalog && (!type || type === 'product')) {
    const from = Math.max(0, offset - head.length);
    const room = PAGE_SIZE - rows.length;
    let query = db
      .from('catalog_products')
      .select('id, title, url', { count: 'exact' })
      .eq('brand_id', brandId)
      .is('removed_at', null)
      .not('url', 'is', null);
    const like = words.replace(/[%_,()\\]/g, ' ').trim();
    if (like) query = query.ilike('title', `%${like}%`);
    const { data, error, count } = await query
      .order('title', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + Math.max(room, 1) - 1);
    if (error) throw new Error(`catalog_products read: ${error.message}`);
    total += count ?? 0;
    for (const product of room > 0 ? (data ?? []) : []) {
      let key;
      try {
        key = urlKey(product.url);
      } catch {
        continue;
      }
      // Already at the top of the list.
      if (frontKeys.has(key)) continue;
      const row = known.get(key);
      rows.push({
        id: row?.id ?? null,
        url: product.url,
        name: clip(product.title, 300),
        type: 'product',
        productId: product.id,
        existing: row?.existing_count ?? null,
      });
    }
  }
  return { rows, total, pageSize: PAGE_SIZE };
}

/** What a person can act on, with an HTTP status. */
export class FaqsError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'FaqsError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** An address as it is kept, on the brand's own site, or FaqsError. */
export function ownPageUrl(value, site) {
  let url;
  try {
    const text = String(value ?? '').trim();
    url = checkPageUrl(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new FaqsError(400, 'invalid_url', 'That isn’t a page’s address.');
  }
  if (!onBrandDomain(url.toString(), site)) {
    throw new FaqsError(400, 'other_site', 'The page isn’t on this brand’s site.');
  }
  return url.toString();
}

/**
 * The brand's page rows for these addresses, made when missing. Each address
 * is checked against the brand's own site; a catalog product's page is
 * linked to it (the id is read here, never taken from the request).
 *
 * @param {string} brandId
 * @param {Array<{ url: string, type?: string|null, name?: string|null }>} pages
 */
export async function ensurePages(
  brandId,
  pages,
  { userId = null, added = false, db = supabaseAdmin } = {},
) {
  const site = await brandSite(db, brandId);
  const byKey = new Map();
  for (const page of pages) {
    const url = ownPageUrl(page.url, site);
    byKey.set(urlKey(url), { ...page, url });
  }
  const keys = [...byKey.keys()];
  const [rows, products, known] = await Promise.all([
    selectInChunks(
      keys,
      (chunk) => db.from('faq_pages').select('*').eq('brand_id', brandId).in('url_key', chunk),
      ADDRESS_CHUNK,
    ),
    selectInChunks(
      [...byKey.values()].flatMap((p) => [p.url, p.url.replace(/\/$/, '')]),
      (chunk) =>
        db
          .from('catalog_products')
          .select('id, title, url')
          .eq('brand_id', brandId)
          .is('removed_at', null)
          .in('url', chunk),
      ADDRESS_CHUNK,
    ),
    inventory(brandId, db),
  ]);
  if (rows.error) throw new Error(`faq_pages read: ${rows.error.message}`);
  if (products.error) throw new Error(`catalog_products read: ${products.error.message}`);
  const have = new Map((rows.data ?? []).map((r) => [r.url_key, r]));
  const product = new Map((products.data ?? []).map((p) => [urlKey(p.url), p]));
  const listed = new Map(known.map((p) => [p.key, p]));

  const missing = keys
    .filter((key) => !have.has(key))
    .map((key) => {
      const page = byKey.get(key);
      const mine = product.get(key);
      return {
        brand_id: brandId,
        url: page.url,
        url_key: key,
        name: clip(mine?.title || listed.get(key)?.name || nameFromUrl(page.url), 300),
        page_type: mine
          ? 'product'
          : PAGE_TYPES.includes(page.type)
            ? page.type
            : (pageTypeOf(page.url) ?? 'service'),
        product_id: mine?.id ?? null,
        added,
        created_by: userId,
      };
    });
  if (missing.length) {
    const { data, error } = await db
      .from('faq_pages')
      .upsert(missing, { onConflict: 'brand_id,url_key' })
      .select('*');
    if (error) throw new Error(`faq_pages insert: ${error.message}`);
    for (const row of data ?? []) have.set(row.url_key, row);
  }
  return keys.map((key) => have.get(key)).filter(Boolean);
}
