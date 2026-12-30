import supabaseAdmin from '../../config/supabase.js';
import { catalogCandidates, withCategories } from '../catalog-suggestions.js';
import { summaryText } from '../ga-suggestions.js';
import { isExcludedPath } from '../page-paths.js';
import { categoriesByIds } from './suggestion-focus.js';

/**
 * Find New Prompts from picked catalog items (owner, 2026-12-22, option A):
 * a person picks categories and products in a dialog, and the next list is
 * written from those only, in the same model calls as any list.
 *
 *  - productPickerPage: a page of the brand's live products to pick from,
 *    searched by title, each with its price and category;
 *  - pagePickerPage: a page of the site's own pages, from Google Analytics
 *    (last PAGE_DAYS), most visited first, or without it from the page list
 *    the brand's tracking keeps (site-pages.js), most cited by AI first;
 *  - pickedCandidates: the picked ids and pages as the refresh's
 *    candidates, read by brand, so another brand's find nothing. A page is
 *    passed by its path, its numbers and the words already kept, never read:
 *    no proxy cost.
 */

/** Categories and products one list is written from at most. */
export const MAX_PICKED = 25;
/** Products a page of the picker shows. */
export const PRODUCT_PAGE_SIZE = 50;
/** Pages a page of the picker shows. */
export const SITE_PAGE_SIZE = 50;
/** Days of Analytics the pages are listed by, as the GA suggestions read. */
export const PAGE_DAYS = 28;
const DAY_MS = 86_400_000;

/**
 * The brand's Analytics landing pages, most visited first, without the
 * placeholders and utility paths (page-paths.js). ga_page_ai_visibility reads
 * them by brand, one row a page.
 */
async function analyticsPages(db, brandId, now) {
  const since = new Date(now.getTime() - PAGE_DAYS * DAY_MS).toISOString().slice(0, 10);
  const { data, error } = await db.rpc('ga_page_ai_visibility', {
    p_brand_id: brandId,
    p_since: since,
  });
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((row) => !isExcludedPath(row.landing_page))
    .map((row) => ({
      path: row.landing_page,
      sessions: Number(row.sessions ?? 0),
      keyEvents: Number(row.key_events ?? 0),
      transactions: Number(row.transactions ?? 0),
      revenue: Number(row.revenue ?? 0),
      aiSessions: Number(row.ai_sessions ?? 0),
      aiPlatforms: Array.isArray(row.ai_platforms) ? row.ai_platforms : [],
    }))
    .sort((a, b) => b.sessions - a.sessions || a.path.localeCompare(b.path));
}

/** The path of a stored address, or null for something that isn't one. */
function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}

/**
 * The site's page list (site_pages, 500 at most: its sitemap and the pages AI
 * answers cite), most cited first, with what each page says it is about,
 * already read.
 */
async function listedPages(db, brandId) {
  const { data, error } = await db
    .from('site_pages')
    .select('url, title, h1, description, ai_citations')
    .eq('brand_id', brandId)
    .order('ai_citations', { ascending: false })
    .order('url');
  if (error) throw new Error(error.message);
  const pages = new Map();
  for (const row of data ?? []) {
    const path = pathOf(row.url);
    if (!path || pages.has(path) || isExcludedPath(path)) continue;
    pages.set(path, {
      path,
      sessions: 0,
      keyEvents: 0,
      transactions: 0,
      revenue: 0,
      aiSessions: 0,
      aiPlatforms: [],
      title: row.title ?? row.h1 ?? null,
      citations: Number(row.ai_citations ?? 0),
      text: summaryText(row),
    });
  }
  return [...pages.values()];
}

/** The site's pages: Analytics' own, else the kept page list's. */
async function sitePages(db, brandId, now) {
  const visited = await analyticsPages(db, brandId, now);
  return visited.length
    ? { from: 'analytics', pages: visited }
    : { from: 'site', pages: await listedPages(db, brandId) };
}

/**
 * A page of the brand's site pages for the picker, searched by path or
 * title. `from` says which list they are: 'analytics' with visits, 'site'
 * with AI citations and titles. None before the site's list was first read.
 *
 * @param {string} brandId
 * @param {{ search?: string|null, offset?: number, db?: object, now?: Date }} [options]
 */
export async function pagePickerPage(
  brandId,
  { search = null, offset = 0, db = supabaseAdmin, now = new Date() } = {},
) {
  const term = search?.trim().toLowerCase();
  const { from, pages } = await sitePages(db, brandId, now);
  const all = pages.filter(
    (p) => !term || p.path.toLowerCase().includes(term) || p.title?.toLowerCase().includes(term),
  );
  return {
    from,
    pages: all.slice(offset, offset + SITE_PAGE_SIZE).map((p) => ({
      path: p.path,
      sessions: p.sessions,
      aiSessions: p.aiSessions,
      ...(from === 'site' && { title: p.title, citations: p.citations }),
    })),
    total: all.length,
  };
}

/** A search typed as a LIKE pattern: its own % and _ matched as themselves. */
const likePattern = (search) => `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The products' categories and types, as the refresh's candidates carry them. */
async function categoriesOf(db, brandId, ids) {
  if (!ids.length) return { links: [], categories: new Map() };
  const links = await db
    .from('catalog_product_categories')
    .select('product_id, category_id')
    .eq('brand_id', brandId)
    .in('product_id', ids);
  if (links.error) throw new Error(links.error.message);
  const categoryIds = [...new Set((links.data ?? []).map((l) => l.category_id))];
  const names = categoryIds.length
    ? await db
        .from('catalog_categories')
        .select('id, name')
        .eq('brand_id', brandId)
        .in('id', categoryIds)
    : { data: [], error: null };
  if (names.error) throw new Error(names.error.message);
  return {
    links: links.data ?? [],
    categories: new Map((names.data ?? []).map((row) => [row.id, row.name])),
  };
}

/**
 * A page of the brand's live products for the picker, by title, with the
 * lowest price of their variants and their category.
 *
 * @param {string} brandId
 * @param {{ search?: string|null, offset?: number, db?: object }} [options]
 */
export async function productPickerPage(
  brandId,
  { search = null, offset = 0, db = supabaseAdmin } = {},
) {
  let query = db
    .from('catalog_products')
    .select('id, title, product_type', { count: 'exact' })
    .eq('brand_id', brandId)
    .is('removed_at', null);
  const term = search?.trim();
  if (term) query = query.ilike('title', likePattern(term));
  const { data, count, error } = await query
    .order('title')
    .range(offset, offset + PRODUCT_PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const ids = rows.map((row) => row.id);
  const [variants, catalog] = await Promise.all([
    ids.length
      ? db
          .from('catalog_variants')
          .select('product_id, price, sale_price, currency')
          .eq('brand_id', brandId)
          .is('removed_at', null)
          .in('product_id', ids)
      : { data: [], error: null },
    categoriesOf(db, brandId, ids),
  ]);
  if (variants.error) throw new Error(variants.error.message);
  const price = new Map();
  for (const v of variants.data ?? []) {
    const amount = Number(v.sale_price ?? v.price);
    if (!(amount >= 0) || v.price === null) continue;
    const seen = price.get(v.product_id);
    if (!seen || amount < seen.amount) price.set(v.product_id, { amount, currency: v.currency });
  }
  const products = withCategories(
    rows.map((row) => ({ productId: row.id, product: row.title })),
    catalog,
  ).map((p) => ({
    id: p.productId,
    title: p.product,
    price: price.get(p.productId)?.amount ?? null,
    currency: price.get(p.productId)?.currency ?? null,
    category: p.category,
  }));
  return { products, total: count ?? products.length };
}

/**
 * The picked categories and products as a refresh's catalog candidates,
 * the brand's own only, live products only. A product picked needs no
 * sales: it is asked about because the person picked it.
 *
 * @param {string} brandId
 * @param {{ categoryIds?: string[], productIds?: string[] }} picks
 */
export async function pickedCandidates(
  brandId,
  { categoryIds = [], productIds = [], pages = [] },
  { db = supabaseAdmin, now = new Date() } = {},
) {
  // The brand's own pages only: a path on neither list is left out.
  const wanted = new Set(pages);
  const sitePicks = wanted.size
    ? (await sitePages(db, brandId, now)).pages
        .filter((p) => wanted.has(p.path))
        .map((p, i) => ({
          kind: 'picked',
          landingPage: p.path,
          rank: i + 1,
          sessions: p.sessions,
          keyEvents: p.keyEvents,
          transactions: p.transactions,
          revenue: p.revenue,
          aiSessions: p.aiSessions,
          aiPlatforms: p.aiPlatforms,
          page: p.title ? { title: p.title } : null,
          pageText: p.text ?? '',
        }))
    : [];
  const [categoryRows, productRows] = await Promise.all([
    categoriesByIds(brandId, categoryIds, { db, now }),
    productIds.length
      ? db
          .from('catalog_products')
          .select('id, title, product_type')
          .eq('brand_id', brandId)
          .is('removed_at', null)
          .in('id', productIds)
      : { data: [], error: null },
  ]);
  if (productRows.error) throw new Error(productRows.error.message);
  const rows = productRows.data ?? [];
  const catalog = await categoriesOf(
    db,
    brandId,
    rows.map((row) => row.id),
  );
  const products = withCategories(
    rows.map((row) => ({
      productId: row.id,
      product: row.title,
      cardPrompts: 0,
      orders: 0,
      aiVisits: 0,
    })),
    { ...catalog, types: new Map(rows.map((row) => [row.id, row.product_type])) },
  );
  Object.defineProperty(products, 'pairs', { value: [], enumerable: false });
  return {
    categories: catalogCandidates(categoryRows, categoryRows.length),
    products,
    pages: sitePicks,
  };
}
