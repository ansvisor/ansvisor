import supabaseAdmin from '../../config/supabase.js';
import { factsForPage, pageNames } from '../fact-scope.js';
import { logger } from '../logger.js';

/**
 * What the brand itself states about a page's subject (Content › FAQs,
 * #3867), beside the page's own words: its catalog product, and its approved
 * brand facts (brand-facts.js), brand-wide or scoped to what the page names.
 */

const MAX_VARIANTS = 20;
const MAX_DESCRIPTION = 4000;
const MAX_FACTS = 30;

/** The catalog product as lines of text; '' without one. */
export function productText(product, variants = []) {
  if (!product) return '';
  const lines = [`Name: ${product.title}`];
  if (product.product_brand) lines.push(`Brand: ${product.product_brand}`);
  if (product.product_type) lines.push(`Type: ${product.product_type}`);
  if (product.description) {
    lines.push(
      `Description: ${product.description.replace(/<[^>]+>/g, ' ').slice(0, MAX_DESCRIPTION)}`,
    );
  }
  for (const v of variants.slice(0, MAX_VARIANTS)) {
    const parts = [
      v.title,
      ...Object.entries(v.attributes ?? {}).map(([k, value]) => `${k}: ${value}`),
      v.price != null || v.sale_price != null
        ? `price ${v.sale_price ?? v.price} ${v.currency ?? ''}`.trim()
        : null,
      v.availability,
    ].filter(Boolean);
    if (parts.length) lines.push(`Option: ${parts.join(', ')}`);
  }
  return lines.join('\n').replace(/[^\S\n]+/g, ' ');
}

/** Every approved, current fact of the brand. */
export async function brandFactRows(brandId, { db = supabaseAdmin } = {}) {
  const { data, error } = await db
    .from('brand_facts')
    .select('quote, scope')
    .eq('brand_id', brandId)
    .eq('status', 'approved')
    .is('gone_at', null);
  if (error) {
    // Written without them rather than not at all.
    logger.warn({ err: error, brandId }, '[faqs] brand facts not read');
    return [];
  }
  return data ?? [];
}

/** The page's facts: `catalog` and `brand`, each as text ('' for none). */
export async function pageFacts(page, factRows, { title = '', db = supabaseAdmin } = {}) {
  let catalog = '';
  if (page.product_id) {
    const [product, variants] = await Promise.all([
      db
        .from('catalog_products')
        .select('title, description, product_brand, product_type')
        .eq('id', page.product_id)
        .eq('brand_id', page.brand_id)
        .is('removed_at', null)
        .maybeSingle(),
      db
        .from('catalog_variants')
        .select('title, price, sale_price, currency, availability, attributes')
        .eq('product_id', page.product_id)
        .eq('brand_id', page.brand_id)
        .is('removed_at', null)
        .limit(MAX_VARIANTS),
    ]);
    if (product.error) throw new Error(`catalog_products read: ${product.error.message}`);
    if (variants.error) throw new Error(`catalog_variants read: ${variants.error.message}`);
    catalog = productText(product.data, variants.data ?? []);
  }
  const names = pageNames({ title: `${page.name} ${title}`, urls: [page.url] });
  const brand = factsForPage(factRows, names)
    .slice(0, MAX_FACTS)
    .map((f) => String(f.quote ?? '').trim())
    .filter(Boolean)
    .join('\n');
  return { catalog, brand };
}
