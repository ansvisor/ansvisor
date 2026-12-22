import supabaseAdmin from '../../config/supabase.js';
import { catalogCandidates, withCategories } from '../catalog-suggestions.js';
import { categoriesByIds } from './suggestion-focus.js';

/**
 * Find New Prompts from picked catalog items (owner, 2026-12-22, option A):
 * a person picks categories and products in a dialog, and the next list is
 * written from those only, in the same model calls as any list.
 *
 *  - productPickerPage: a page of the brand's live products to pick from,
 *    searched by title, each with its price and category;
 *  - pickedCandidates: the picked ids as the refresh's catalog candidates,
 *    read by brand, so an id of another brand's finds nothing.
 */

/** Categories and products one list is written from at most. */
export const MAX_PICKED = 25;
/** Products a page of the picker shows. */
export const PRODUCT_PAGE_SIZE = 50;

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
  { categoryIds = [], productIds = [] },
  { db = supabaseAdmin, now = new Date() } = {},
) {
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
  };
}
