/**
 * Catalog-fed suggestion candidates (ECOM-003).
 *
 * Shopping questions start from what the brand sells: its catalog's
 * categories (00278), each with how many live products it has and their
 * price band, so the model can ask what a shopper asks an assistant before
 * buying there ("best hiking backpacks under $150"). The categories are
 * counted in the database (catalog_suggestion_categories, 00371), which
 * returns only those offered, however big the catalog. Everything up to the
 * LLM handoff is deterministic. Any failure returns [] so the base
 * suggestion flow never degrades; a brand without a catalog gets no rows.
 *
 * Scale PR 24 (00635): the categories are no longer the 8 largest every
 * time. A person's focus categories come first, and the others take turns
 * refresh after refresh, best-selling or largest first
 * (catalog/suggestion-focus.js); each candidate says which (`slot`). Before
 * that migration, the 8 largest, as before.
 *
 * Extended for AC plan P-8 (spec §6.3), still with no call of its own:
 *  - each category keeps its id, so a prompt accepted from it remembers it
 *    (prompts.source_data, 00525);
 *  - the top products, best-selling or most shown on AI shopping cards
 *    (product_page_candidates, 00493, ranked as P-6 ranks them), go to the
 *    same model call for product-level buyer prompts;
 *  - a category with products in stock that no topic covers is suggested as
 *    a topic, on the Topics tab's refresh.
 *
 * Scale PR 23: two of those top products from one category, both selling or
 * both shown on AI shopping cards, are paired for the head-to-head question a
 * shopper asks before choosing ("X or Y?"), in the same call (productPairs).
 */

import supabaseAdmin from '../config/supabase.js';
import { chooseProductPages } from './action-center/product-page-groups.js';
import { boundedTopicName } from './brand-setup-input.js';
import { leafName } from './catalog/category-pages.js';
import { advanceRotation, refreshCategories } from './catalog/suggestion-focus.js';
import { topicCategories } from './catalog/topic-categories.js';
import { foldLetters } from './letters.js';
import { logger } from './logger.js';

/** Categories offered to the model before 00635, those with the most products first. */
export const MAX_CANDIDATES = 8;
/** A category with fewer live products than this isn't offered. */
export const MIN_PRODUCTS = 2;

/** A price rounded up to one a shopper would name: 40, 150, 2,500. */
export function roundPrice(value) {
  if (!(value > 0)) return null;
  const scale = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10]) {
    if (step * scale >= value) return Math.round(step * scale * 100) / 100;
  }
  return 10 * scale;
}

/** Budgets offered per category at most. */
export const MAX_PRICE_TIERS = 4;
/** A budget is offered only when it is this many times the one below it. */
export const TIER_STEP = 1.5;

/**
 * Round budgets a shopper names for a category, lowest first: its 25th,
 * 50th, 75th and 90th-percentile prices, each rounded up (roundPrice), kept
 * only when it is TIER_STEP times the budget below it, so a narrow category
 * gets one budget and a wide one ("phones, 8,000–120,000") gets several:
 * 20,000, 50,000, 100,000. A read without the percentiles (before 00628)
 * gives the one budget it has, `under`.
 *
 * @param {{ p25?: number|null, p50?: number|null, p75?: number|null, p90?: number|null }} percentiles
 * @param {number|null} under
 * @returns {number[]}
 */
export function priceTiers({ p25, p50, p75, p90 } = {}, under = null) {
  const tiers = [];
  for (const value of [p25, p50, p75, p90]) {
    const price = roundPrice(Number(value));
    if (price === null) continue;
    const last = tiers[tiers.length - 1];
    if (last !== undefined && price < last * TIER_STEP) continue;
    tiers.push(price);
  }
  if (tiers.length === 0) return under === null ? [] : [under];
  return tiers.slice(0, MAX_PRICE_TIERS);
}

/**
 * The database's categories as candidates, in its order: each one's live
 * products and, when its priced products share a currency, their lowest
 * and highest price and the round price most of them sell under (the 75th
 * percentile, rounded up), with the round budgets shoppers name in it
 * (priceTiers).
 *
 * catalog_focus_categories' rows (00635) also carry their id and `slot`
 * ("focus" or "rotation"), which the candidates keep.
 *
 * @param {{ category: string, products: number, price_low: number|string|null, price_high: number|string|null, price_p75: number|string|null, currency: string|null,
 *   price_p25?: number|string|null, price_p50?: number|string|null, price_p90?: number|string|null,
 *   category_id?: string, slot?: 'focus'|'rotation' }[]} rows
 * @param {number} [limit] categories kept at most
 */
export function catalogCandidates(rows, limit = MAX_CANDIDATES) {
  return rows.slice(0, limit).map((row) => {
    const under = roundPrice(Number(row.price_p75));
    const band = Boolean(row.currency) && under !== null;
    return {
      ...(row.category_id ? { categoryId: row.category_id } : {}),
      ...(row.slot ? { slot: row.slot } : {}),
      category: row.category,
      products: Number(row.products),
      priceLow: band ? Number(row.price_low) : null,
      priceHigh: band ? Number(row.price_high) : null,
      priceUnder: band ? under : null,
      priceTiers: band
        ? priceTiers(
            { p25: row.price_p25, p50: row.price_p50, p75: row.price_p75, p90: row.price_p90 },
            under,
          )
        : [],
      currency: band ? row.currency : null,
    };
  });
}

/**
 * The brand's catalog categories as shopping-question candidates, each with
 * its id (`categoryId`, null when it can't be read) and, from 00635, its
 * `slot`; [] for a brand without a catalog, or when it can't be read. The
 * list carries the turn to record once the refresh is written
 * (`candidates.rotation`, not enumerable: advanceCatalogRotation).
 *
 * @param {string} brandId
 * @param {{ db?: object, plan?: object|null, now?: Date }} [options]
 */
export async function getCatalogSuggestionCandidates(
  brandId,
  { db = supabaseAdmin, plan = null, now = new Date() } = {},
) {
  try {
    const { rows, rotation } = await refreshCategories(brandId, { plan, db, now });
    const candidates = catalogCandidates(rows, rows.length);
    Object.defineProperty(candidates, 'rotation', { value: rotation, enumerable: false });
    return candidates;
  } catch (err) {
    // Before 00635, or when its read fails: the largest, as before.
    logger.warn({ err, brandId }, '[catalog-suggestions] focus read failed, largest categories');
    return largestCandidates(brandId, db);
  }
}

/** The turn a refresh's categories took, recorded once its list is written. Never throws. */
export async function advanceCatalogRotation(brandId, candidates, { db = supabaseAdmin } = {}) {
  await advanceRotation(brandId, candidates?.rotation, { db });
}

/** The 8 largest categories (catalog_suggestion_categories, 00371/00628). */
async function largestCandidates(brandId, db) {
  try {
    const { data, error } = await db.rpc('catalog_suggestion_categories', {
      p_brand_id: brandId,
      p_limit: MAX_CANDIDATES,
      p_min_products: MIN_PRODUCTS,
    });
    if (error) throw new Error(error.message);
    const candidates = catalogCandidates(data ?? []);
    if (candidates.length === 0) return [];
    // A category's name is its key in the brand's catalog (00278): the ids
    // of the few offered, read by name. Without them the names still serve.
    const ids = await db
      .from('catalog_categories')
      .select('id, name')
      .eq('brand_id', brandId)
      .in(
        'name',
        candidates.map((c) => c.category),
      );
    if (ids.error) logger.warn({ err: ids.error, brandId }, '[catalog-suggestions] category ids');
    const idOf = new Map((ids.data ?? []).map((row) => [row.name, row.id]));
    return candidates.map((c) => ({ ...c, categoryId: idOf.get(c.category) ?? null }));
  } catch (err) {
    logger.error({ err, brandId }, '[catalog-suggestions] candidate read failed');
    return [];
  }
}

// ─── Product-level prompts (P-8) ────────────────────────────────────────────

/** Products offered to the model at most. */
export const MAX_PRODUCTS = 6;
/** Days of shopping cards, AI visits, orders and GA item revenue a product is ranked by, as P-6. */
export const PRODUCT_DAYS = 30;
const DAY_MS = 86_400_000;
/** Tracked prompts read to tell which products already have one. */
const TRACKED_READ = 1000;

/** Letters and digits only, lowercased, spaced: "Atmos AG-65" → " atmos ag 65 ". */
const spaced = (text) =>
  ` ${foldLetters(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/** A category's depth: "Bags > Hiking > Packs" → 3. */
const depthOf = (name) =>
  String(name ?? '')
    .split(/[>›/|]/)
    .filter((step) => step.trim()).length;

/**
 * The products to ask about, best first: product_page_candidates' rows
 * ranked as the product page groups rank them (shown on the shopping cards
 * of the brand's prompts, selling, in stock, with a live page), less the
 * ones a tracked prompt already covers: one accepted from a suggestion
 * about it (`trackedIds`), or one naming it (`trackedTexts`).
 *
 * @param {{ candidates: object[], trackedIds?: Set<string>, trackedTexts?: string[] }} input
 * @returns {{ productId: string, product: string, cardPrompts: number, orders: number,
 *   aiVisits: number }[]}
 */
export function catalogProducts({ candidates = [], trackedIds = new Set(), trackedTexts = [] }) {
  const texts = trackedTexts.map(spaced);
  return rankedProducts(candidates)
    .filter((p) => !trackedIds.has(p.productId) && !texts.some((text) => names(text, p.product)))
    .slice(0, MAX_PRODUCTS);
}

/** Whether a text (spaced) names a product's title: its words, in order. */
function names(text, title) {
  const words = spaced(title);
  return words.trim().length > 2 && text.includes(words);
}

/** product_page_candidates' rows ranked as the product page groups rank them, best first. */
function rankedProducts(candidates) {
  return chooseProductPages({ candidates })
    .filter((p) => p.productId)
    .map((p) => ({
      productId: p.productId,
      product: p.title,
      cardPrompts: p.prompts,
      orders: p.orders,
      aiVisits: p.aiVisits,
    }));
}

/**
 * Each product with its type and its most specific category (the deepest,
 * then by name), as the model reads them.
 *
 * @param {ReturnType<typeof catalogProducts>} products
 * @param {{ types?: Map<string, string|null>, links?: { product_id: string,
 *   category_id: string }[], categories?: Map<string, string> }} catalog
 */
export function withCategories(
  products,
  { types = new Map(), links = [], categories = new Map() },
) {
  return products.map((p) => {
    const own = links
      .filter((l) => l.product_id === p.productId && categories.has(l.category_id))
      .map((l) => ({ id: l.category_id, name: categories.get(l.category_id) }))
      .sort((a, b) => depthOf(b.name) - depthOf(a.name) || a.name.localeCompare(b.name));
    return {
      ...p,
      productType: types.get(p.productId) || null,
      category: own[0]?.name ?? null,
      categoryId: own[0]?.id ?? null,
    };
  });
}

/**
 * Products a tracked prompt was accepted for (prompts.source_data, 00525):
 * `ids`, those of a question about one product, and `pairs`, the pairKeys of
 * a comparison of two (scale PR 23). Empty before that migration, or when it
 * can't be read: the names in the prompts' texts still count.
 */
async function trackedProducts(db, brandId) {
  const { data, error } = await db
    .from('prompts')
    .select('source_data, prompt_sets!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId)
    .eq('source_data->>kind', 'catalog_product')
    .limit(TRACKED_READ);
  if (error) {
    logger.warn({ err: error, brandId }, '[catalog-suggestions] tracked products not read');
    return { ids: new Set(), pairs: new Set() };
  }
  const lists = (data ?? [])
    .map((row) => row.source_data?.product_ids)
    .filter((ids) => Array.isArray(ids));
  return {
    ids: new Set(lists.filter((ids) => ids.length === 1).flat()),
    pairs: new Set(lists.filter((ids) => ids.length === 2).map(([a, b]) => pairKey(a, b))),
  };
}

/** Suggestions read to tell which comparisons the brand already has. */
const SUGGESTED_READ = 1000;

/**
 * The pairKeys of the comparisons the brand dismissed (prompt_suggestions,
 * source 'catalog', with `pairWith`), and on a top-up (`waiting`) those still
 * waiting too, which stay: none is suggested again. Empty when they can't be
 * read.
 */
async function suggestedPairs(db, brandId, { waiting = false } = {}) {
  const { data, error } = await db
    .from('prompt_suggestions')
    .select('source_data')
    .eq('brand_id', brandId)
    .in('status', waiting ? ['dismissed', 'new'] : ['dismissed'])
    .eq('source', 'catalog')
    .limit(SUGGESTED_READ);
  if (error) {
    logger.warn({ err: error, brandId }, '[catalog-suggestions] suggested pairs not read');
    return new Set();
  }
  return new Set(
    (data ?? [])
      .map((row) => row.source_data)
      .filter((d) => typeof d?.productId === 'string' && typeof d?.pairWith?.productId === 'string')
      .map((d) => pairKey(d.productId, d.pairWith.productId)),
  );
}

/**
 * The brand's top products as buyer-question candidates (spec §6.3: the
 * top-selling or most-carded), each with its type and category; [] for a
 * brand without a catalog or any sign a product sells or shows, or when it
 * can't be read. The list carries the comparisons to ask about
 * (`candidates.pairs`, not enumerable: productPairs), drawn from the same
 * ranking before the tracked products are left out: a product with a
 * question of its own can still be compared.
 *
 * `waiting`: a top-up, whose waiting suggestions stay; a comparison one of
 * them asks isn't suggested again.
 *
 * @param {string} brandId
 * @param {{ db?: object, now?: Date, trackedTexts?: string[], waiting?: boolean }} [options]
 */
export async function getCatalogProductCandidates(
  brandId,
  { db = supabaseAdmin, now = new Date(), trackedTexts = [], waiting = false } = {},
) {
  try {
    const { data, error } = await db.rpc('product_page_candidates', {
      p_brand_id: brandId,
      p_from: new Date(now.getTime() - PRODUCT_DAYS * DAY_MS).toISOString(),
    });
    if (error) throw new Error(error.message);
    const ranked = rankedProducts(data ?? []);
    if (ranked.length === 0) return withPairs([], []);
    const tracked = await trackedProducts(db, brandId);
    const products = catalogProducts({ candidates: data, trackedIds: tracked.ids, trackedTexts });
    // A pair needs two products; a single question, one not tracked yet.
    if (ranked.length < 2 && products.length === 0) return withPairs([], []);

    const ids = ranked.map((p) => p.productId);
    const [types, links] = await Promise.all([
      db.from('catalog_products').select('id, product_type').eq('brand_id', brandId).in('id', ids),
      db
        .from('catalog_product_categories')
        .select('product_id, category_id')
        .eq('brand_id', brandId)
        .in('product_id', ids),
    ]);
    if (types.error) throw new Error(types.error.message);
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

    const catalog = {
      types: new Map((types.data ?? []).map((row) => [row.id, row.product_type])),
      links: links.data ?? [],
      categories: new Map((names.data ?? []).map((row) => [row.id, row.name])),
    };
    const pairs = productPairs({
      products: withCategories(ranked, catalog),
      trackedPairs: tracked.pairs,
      suggested: await suggestedPairs(db, brandId, { waiting }),
      trackedTexts,
    });
    return withPairs(withCategories(products, catalog), pairs);
  } catch (err) {
    logger.error({ err, brandId }, '[catalog-suggestions] product read failed');
    return withPairs([], []);
  }
}

/** The products with their comparisons, as `pairs`, kept out of their equality and JSON. */
function withPairs(products, pairs) {
  Object.defineProperty(products, 'pairs', { value: pairs, enumerable: false });
  return products;
}

// ─── Model comparisons (scale PR 23) ────────────────────────────────────────

/** Comparisons offered per category at most. */
export const MAX_PAIRS_PER_CATEGORY = 2;
/** Comparisons offered per refresh at most. */
export const MAX_PAIRS = 6;

/** A pair's key, the same whichever product comes first: A vs B is B vs A. */
export const pairKey = (a, b) => [String(a), String(b)].sort().join('|');

/**
 * Pairs of the brand's top products to compare ("X or Y?"), best first: two
 * products of the same most specific category (withCategories), both selling
 * (`basis` 'orders') or else both shown on AI shopping cards ('cards'). Each
 * pair once, whichever comes first; none the brand tracks (`trackedPairs`,
 * or a prompt naming both) or already suggested (`suggested`), none of two products
 * with the same name. A category gives MAX_PAIRS_PER_CATEGORY at most, pairs
 * of four different products first; MAX_PAIRS in all, each with a key the
 * model names it by (M1, M2…).
 *
 * @param {{ products: ReturnType<typeof withCategories>, trackedPairs?: Set<string>,
 *   suggested?: Set<string>, trackedTexts?: string[] }} input
 * @returns {{ key: string, pairKey: string, basis: 'orders'|'cards', category: string,
 *   categoryId: string, products: ReturnType<typeof withCategories> }[]}
 */
export function productPairs({
  products = [],
  trackedPairs = new Set(),
  suggested = new Set(),
  trackedTexts = [],
}) {
  const texts = trackedTexts.map(spaced);
  const byCategory = new Map();
  for (const p of products) {
    if (!p.productId || !p.categoryId) continue;
    const group = byCategory.get(p.categoryId) ?? [];
    if (!group.some((q) => q.productId === p.productId)) group.push(p);
    byCategory.set(p.categoryId, group);
  }

  const out = [];
  for (const group of byCategory.values()) {
    const pairs = [];
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const [a, b] = [group[i], group[j]];
        const key = pairKey(a.productId, b.productId);
        if (trackedPairs.has(key) || suggested.has(key)) continue;
        if (spaced(a.product) === spaced(b.product)) continue;
        if (texts.some((text) => names(text, a.product) && names(text, b.product))) continue;
        const basis =
          a.orders > 0 && b.orders > 0
            ? 'orders'
            : a.cardPrompts > 0 && b.cardPrompts > 0
              ? 'cards'
              : null;
        if (basis) pairs.push({ pairKey: key, basis, a, b });
      }
    }
    // Pairs of products not compared yet first, then the rest, in rank order.
    const chosen = [];
    const used = new Set();
    for (const pair of pairs) {
      if (chosen.length === MAX_PAIRS_PER_CATEGORY) break;
      if (used.has(pair.a.productId) || used.has(pair.b.productId)) continue;
      chosen.push(pair);
      used.add(pair.a.productId).add(pair.b.productId);
    }
    for (const pair of pairs) {
      if (chosen.length === MAX_PAIRS_PER_CATEGORY) break;
      if (!chosen.includes(pair)) chosen.push(pair);
    }
    for (const { pairKey: key, basis, a, b } of chosen) {
      out.push({
        key: `M${out.length + 1}`,
        pairKey: key,
        basis,
        category: a.category,
        categoryId: a.categoryId,
        products: [a, b],
      });
      if (out.length === MAX_PAIRS) return out;
    }
  }
  return out;
}

// ─── Category → topic (P-8) ─────────────────────────────────────────────────

/** A category with fewer products in stock than this isn't suggested as a topic. */
export const MIN_TOPIC_IN_STOCK = 3;
/** Topics suggested from the catalog per refresh, at most. */
export const MAX_CATALOG_TOPICS = 5;

const nameKey = (name) =>
  String(name ?? '')
    .trim()
    .toLowerCase();

/**
 * Categories to suggest as topics, best first: those with MIN_TOPIC_IN_STOCK
 * products in stock or more that no topic covers (topic-categories.js: a
 * link worked out from the words, or a person's), each named by its own
 * name ("Bags > Hiking backpacks" → "Hiking backpacks"). A name a topic or
 * a decided suggestion already has (`takenNames`, case aside) isn't
 * suggested again; MAX_CATALOG_TOPICS at most.
 *
 * @param {{ counts: { category: string, products: number, in_stock: number }[],
 *   topics: { categories: { id: string }[] }[], categories: { id: string, name: string }[],
 *   takenNames?: string[] }} input
 * @returns {{ name: string, category: string, categoryId: string, products: number,
 *   inStock: number }[]}
 */
export function catalogTopics({ counts = [], topics = [], categories = [], takenNames = [] }) {
  const linked = new Set(topics.flatMap((t) => (t.categories ?? []).map((c) => c.id)));
  const idOf = new Map(categories.map((c) => [c.name, c.id]));
  const taken = new Set(takenNames.map(nameKey));
  const out = [];
  const rows = counts
    .map((r) => ({
      category: r.category,
      products: Number(r.products),
      inStock: Number(r.in_stock),
    }))
    .filter((r) => r.inStock >= MIN_TOPIC_IN_STOCK)
    .sort(
      (a, b) =>
        b.inStock - a.inStock || b.products - a.products || a.category.localeCompare(b.category),
    );
  for (const row of rows) {
    const categoryId = idOf.get(row.category);
    if (!categoryId || linked.has(categoryId)) continue;
    const name = boundedTopicName(leafName(row.category));
    if (!name || taken.has(nameKey(name))) continue;
    taken.add(nameKey(name));
    out.push({ name, categoryId, ...row });
    if (out.length === MAX_CATALOG_TOPICS) break;
  }
  return out;
}

/**
 * The catalog's categories to suggest as topics; [] for a brand without a
 * catalog, one whose categories all have a topic, or when it can't be read.
 * The topics are read only once a category has enough in stock.
 *
 * @param {string} brandId
 * @param {{ db?: object, takenNames?: string[] }} [options]
 */
export async function getCatalogTopicCandidates(
  brandId,
  { db = supabaseAdmin, takenNames = [] } = {},
) {
  try {
    const { data, error } = await db.rpc('catalog_category_counts', { p_brand_id: brandId });
    if (error) throw new Error(error.message);
    const counts = (data ?? []).filter((r) => Number(r.in_stock) >= MIN_TOPIC_IN_STOCK);
    if (counts.length === 0) return [];
    const { topics, categories } = await topicCategories(brandId, { db });
    return catalogTopics({
      counts,
      topics,
      categories,
      takenNames: [...takenNames, ...topics.map((t) => t.name)],
    });
  } catch (err) {
    logger.error({ err, brandId }, '[catalog-suggestions] topic read failed');
    return [];
  }
}
