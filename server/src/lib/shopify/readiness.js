import supabaseAdmin from '../../config/supabase.js';
import { hasFeature } from '../../config/plans.js';
import { pageKey } from '../audit/history.js';
import { sourceKey } from '../catalog/sources.js';
import { PlanLimitError, getOrgPlan } from '../plan-guard.js';
import { shopifyAllowedFor } from './config.js';

/**
 * A product's AI shopping readiness in the Shopify admin (#3812): the score
 * and each check the product's block shows, from what Ansvisor already
 * holds. No page is fetched, no tracking run started and no model called.
 *
 *   - Feed fields: the eight checks of Product Visibility's Products table,
 *     with the same points (web/src/lib/shopping/products.ts `readiness`,
 *     ported here: keep the two the same).
 *   - Structured data: the product page's Product schema, as the brand's
 *     latest finished Site Audit of that page read it (product-structured-data).
 *   - AI shopping cards: whether a tracked AI answer showed the product on a
 *     shopping card in the last CARD_DAYS days.
 *
 * A check that can't be made (no product type, no audit of the page, no
 * tracked shopping answers) is "unknown": it is shown, with how to make it,
 * and left out of the score, which is then out of the other checks' points.
 */

/** The checks and what each is worth. The first eight are the Products table's. */
export const READINESS_POINTS = Object.freeze({
  gtin: 20,
  image: 15,
  inStock: 15,
  price: 10,
  description: 15,
  typeFirst: 10,
  category: 10,
  brand: 5,
  structuredData: 15,
  aiCards: 15,
});

/** Days of AI shopping cards the block reads. */
export const CARD_DAYS = 30;
/** Words a description needs to say enough (products.ts). */
const DESCRIPTION_WORDS = 25;
/** ChatGPT reads about this many words of a description (products.ts FIRST_WORDS). */
const FIRST_WORDS = 40;
/** Cards of one product the block reads at most. */
const CARD_ROWS = 1000;
const IN_STOCK = new Set(['in_stock', 'instock', 'available', 'limited_availability']);

const wordsOf = (text) =>
  String(text ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Whether the description names the product's type in its first 40 words;
 * null without a type (its feed's product type, else its category's last part).
 */
function typeFirst(product) {
  const type = wordsOf(
    product.productType?.trim() || product.category?.split('>').at(-1)?.trim() || null,
  );
  if (!type.length) return null;
  const firstWords = wordsOf(product.description).slice(0, FIRST_WORDS);
  const last = type.at(-1);
  return [last, last.replace(/s$/, '')].some((word) =>
    firstWords.some((w) => w === word || w.replace(/s$/, '') === word),
  );
}

/**
 * The structured data check from the page's latest audit: pass, missing (with
 * the Product fields it lacks; none listed when the page has no Product
 * schema at all), or unknown when the page wasn't audited.
 *
 * @param {{ status: string, evidence?: { missing?: string[] } } | null} signal
 */
function structuredDataCheck(signal) {
  if (!signal) return { passed: null };
  if (signal.status === 'pass') return { passed: true };
  if (signal.status === 'na') return { passed: false, detail: { fields: [], noSchema: true } };
  const fields = Array.isArray(signal.evidence?.missing) ? signal.evidence.missing : [];
  return { passed: false, detail: { fields: fields.slice(0, 8), noSchema: false } };
}

/**
 * A product's readiness: its score, 0–100, and every check with its state
 * (pass, missing, unknown), what it's worth, and what the block shows with it.
 *
 * @param {{ title: string, description: string|null, productType: string|null, category: string|null,
 *   brand: string|null, image: string|null, price: number|null, inStock: boolean, hasGtin: boolean }} product
 * @param {{ structuredData: { status: string, evidence?: object } | null,
 *   cards: { shown: number, platforms: string[], lastSeenAt: string|null, tracked: boolean } }} found
 */
export function productReadiness(product, { structuredData, cards }) {
  const description = wordsOf(product.description);
  const schema = structuredDataCheck(structuredData);
  const passed = {
    gtin: { passed: product.hasGtin },
    image: { passed: !!product.image },
    inStock: { passed: product.inStock },
    price: { passed: product.price !== null },
    description: { passed: description.length >= DESCRIPTION_WORDS },
    typeFirst: { passed: typeFirst(product) },
    category: { passed: !!product.category },
    brand: { passed: !!product.brand },
    structuredData: schema,
    aiCards: {
      passed: cards.shown > 0 ? true : cards.tracked ? false : null,
      detail:
        cards.shown > 0
          ? { shown: cards.shown, platforms: cards.platforms, lastSeenAt: cards.lastSeenAt }
          : undefined,
    },
  };
  const keys = Object.keys(READINESS_POINTS);
  const checked = keys.filter((key) => passed[key].passed !== null);
  const total = checked.reduce((sum, key) => sum + READINESS_POINTS[key], 0);
  const earned = checked
    .filter((key) => passed[key].passed)
    .reduce((sum, key) => sum + READINESS_POINTS[key], 0);
  const checks = keys.map((key) => {
    const state = passed[key].passed;
    return {
      key,
      status: state === null ? 'unknown' : state ? 'pass' : 'missing',
      // What a missing check costs the score; none for one that wasn't made.
      points: state === null || !total ? 0 : Math.round((100 * READINESS_POINTS[key]) / total),
      ...(passed[key].detail ? { detail: passed[key].detail } : {}),
    };
  });
  return { score: total ? Math.round((100 * earned) / total) : 0, checks };
}

/** The numeric id of a Shopify product, from its GID (gid://shopify/Product/1) or the number. */
export function shopifyProductId(value) {
  const match = /^(?:gid:\/\/shopify\/Product\/)?(\d{1,20})$/.exec(String(value ?? '').trim());
  return match ? match[1] : null;
}

/**
 * The brand a shop feeds, or null: the app installed and connected to a
 * brand's Shopify source, and not removed since.
 *
 * @returns {Promise<{ installId: string, sourceId: string, brandId: string, organizationId: string } | null>}
 */
export async function connectedStore(shop, { db = supabaseAdmin } = {}) {
  const { data: install, error } = await db
    .from('shopify_installs')
    .select('id, source_id, uninstalled_at')
    .eq('shop', shop)
    .maybeSingle();
  if (error) throw new Error(`shopify_installs read: ${error.code ?? 'error'}`);
  if (!install?.source_id || install.uninstalled_at) return null;
  const { data: source, error: sourceError } = await db
    .from('catalog_sources')
    .select('id, brand_id')
    .eq('id', install.source_id)
    .eq('kind', 'shopify')
    .maybeSingle();
  if (sourceError) throw new Error(`catalog_sources read: ${sourceError.code ?? 'error'}`);
  if (!source) return null;
  const { data: brand, error: brandError } = await db
    .from('brands')
    .select('id, organization_id')
    .eq('id', source.brand_id)
    .maybeSingle();
  if (brandError) throw new Error(`brands read: ${brandError.code ?? 'error'}`);
  if (!brand) return null;
  return {
    installId: install.id,
    sourceId: source.id,
    brandId: brand.id,
    organizationId: brand.organization_id,
  };
}

/** Whether the workspace's plan has Product Visibility (shopping_analytics); false without one. */
export async function shoppingInPlan(organizationId, { planOf = getOrgPlan } = {}) {
  try {
    return hasFeature(await planOf(organizationId), 'shopping_analytics');
  } catch (err) {
    if (err instanceof PlanLimitError) return false;
    throw err;
  }
}

/** The catalog product a Shopify product is in the brand's catalog, as the Products table reads it. */
async function catalogProduct(store, productId, db) {
  const { data: row, error } = await db
    .from('catalog_products')
    .select('id, title, url, product_type, product_brand, description')
    .eq('brand_id', store.brandId)
    .eq('source', sourceKey(store.sourceId))
    .eq('external_id', productId)
    .is('removed_at', null)
    .maybeSingle();
  if (error) throw new Error(`catalog_products read: ${error.code ?? 'error'}`);
  if (!row) return null;
  const scoped = (table, columns) =>
    db.from(table).select(columns).eq('brand_id', store.brandId).eq('product_id', row.id);
  const [variants, images, categories] = await Promise.all([
    scoped('catalog_variants', 'gtin, price, sale_price, availability').is('removed_at', null),
    scoped('catalog_images', 'url, position'),
    scoped('catalog_product_categories', 'category:category_id ( name )').order('category_id'),
  ]);
  for (const read of [variants, images, categories]) {
    if (read.error) throw new Error(`catalog read: ${read.error.code ?? 'error'}`);
  }
  const own = variants.data ?? [];
  const stocked = own.filter((v) =>
    IN_STOCK.has(
      String(v.availability ?? '')
        .toLowerCase()
        .replace(/[\s-]+/g, '_'),
    ),
  );
  const prices = (stocked.length ? stocked : own)
    .map((v) => v.sale_price ?? v.price)
    .filter((price) => price !== null && price !== undefined);
  const image = (images.data ?? []).slice().sort((a, b) => a.position - b.position)[0];
  const category = (categories.data ?? []).find((c) => c.category?.name)?.category.name ?? null;
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    productType: row.product_type,
    brand: row.product_brand,
    description: row.description,
    image: image?.url ?? null,
    category,
    price: prices.length ? Math.min(...prices.map(Number)) : null,
    inStock: stocked.length > 0,
    hasGtin: own.some((v) => !!v.gtin),
  };
}

/** The product page's Product schema as the brand's latest finished audit of it read it. */
async function pageStructuredData(brandId, url, db) {
  const key = url ? pageKey(url)?.key : null;
  if (!key) return null;
  const { data: audit, error } = await db
    .from('site_audits')
    .select('id')
    .eq('brand_id', brandId)
    .eq('page_key', key)
    .eq('status', 'completed')
    .order('completed_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`site_audits read: ${error.code ?? 'error'}`);
  if (!audit) return null;
  const { data: signal, error: signalError } = await db
    .from('audit_signal_results')
    .select('status, evidence')
    .eq('audit_id', audit.id)
    .eq('signal_key', 'product-structured-data')
    .maybeSingle();
  if (signalError) throw new Error(`audit_signal_results read: ${signalError.code ?? 'error'}`);
  return signal ?? null;
}

/** The product's AI shopping cards in the last CARD_DAYS days, and whether the brand had any. */
async function productCards(brandId, productId, db, now) {
  const since = new Date(now.getTime() - CARD_DAYS * 86_400_000).toISOString();
  const { data, error } = await db
    .from('prompt_result_shopping_cards')
    .select('platform, created_at')
    .eq('brand_id', brandId)
    .eq('catalog_product_id', productId)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(CARD_ROWS);
  if (error) throw new Error(`prompt_result_shopping_cards read: ${error.code ?? 'error'}`);
  const rows = data ?? [];
  let tracked = rows.length > 0;
  if (!tracked) {
    const { count, error: countError } = await db
      .from('prompt_result_shopping_cards')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .gte('created_at', since)
      .limit(1);
    if (countError)
      throw new Error(`prompt_result_shopping_cards read: ${countError.code ?? 'error'}`);
    tracked = (count ?? 0) > 0;
  }
  return {
    shown: rows.length,
    platforms: [...new Set(rows.map((row) => row.platform))].sort(),
    lastSeenAt: rows[0]?.created_at ?? null,
    tracked,
  };
}

/**
 * The readiness the product's admin block shows, for the shop a valid
 * session token named. Every read is limited to the brand that shop is
 * connected to: the product id only picks among that brand's products.
 *
 * @returns {Promise<{ status: 'not_connected' | 'no_plan' | 'not_found' }
 *   | { status: 'ok', product: { title: string, ansvisorUrl: string }, score: number, checks: object[] }>}
 */
export async function readProductReadiness(
  { shop, productId },
  { config, db = supabaseAdmin, now = new Date(), planOf } = {},
) {
  const store = await connectedStore(shop, { db });
  if (!store || !shopifyAllowedFor(config, store.organizationId)) {
    return { status: 'not_connected' };
  }
  if (!(await shoppingInPlan(store.organizationId, { planOf }))) return { status: 'no_plan' };
  const product = await catalogProduct(store, productId, db);
  if (!product) return { status: 'not_found' };
  const [structuredData, cards] = await Promise.all([
    pageStructuredData(store.brandId, product.url, db),
    productCards(store.brandId, product.id, db, now),
  ]);
  const ansvisorUrl = new URL(`/dashboard/shopping/products/${product.id}`, config.appUrl);
  return {
    status: 'ok',
    product: { title: product.title, ansvisorUrl: ansvisorUrl.toString() },
    ...productReadiness(product, { structuredData, cards }),
  };
}
