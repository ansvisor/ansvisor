import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';

/**
 * Focus categories and a rotation for catalog prompt suggestions (scale PR
 * 24, 00635).
 *
 * A refresh used to offer the model the catalog's 8 largest categories, so
 * in a store with 1,000+ categories the same 8 came back every time. Now a
 * person can put some categories first (focus), and the others take turns:
 *  - focus: up to FOCUS_PER_REFRESH of them each refresh, in turn when
 *    there are more (focus_cursor);
 *  - the rest: the leaves only (a category no other one's name continues,
 *    so "Electronics" and "Electronics > Phones" don't ask what "Phones"
 *    does), best-selling first (units sold and shopping cards in the last
 *    SALES_DAYS) or largest first, those under a focus category before the
 *    others. The plan's slice of them each refresh (catalogRotationPerRefresh),
 *    from rotation_cursor; past the last, the round starts again.
 * A refresh never offers fewer categories than before (MIN_CATEGORIES).
 *
 * The cursors move after the refresh wrote its list (advanceRotation), with
 * the cursor read as the condition: of two refreshes at once, one moves it.
 * A catalog sync that adds or removes categories shifts the order a little:
 * at worst a category comes twice in a round, or waits for the next.
 */

/** Focus categories a brand keeps at most, whatever the plan (the table's check). */
export const MAX_FOCUS_STORED = 200;
/** Focus categories offered to the model in one refresh, at most. */
export const FOCUS_PER_REFRESH = 10;
/** Categories a refresh offers at least, as the 8 largest it offered before. */
export const MIN_CATEGORIES = 8;
/** A category with fewer live products takes no turn. */
export const MIN_ROTATION_PRODUCTS = 2;
/** Days of sales and shopping cards the best-selling order counts. */
export const SALES_DAYS = 30;
/** Categories a page of the picker shows. */
export const PAGE_SIZE = 50;
export const ORDERS = Object.freeze(['best_selling', 'largest']);
const DEFAULT_ORDER = 'best_selling';
const DAY_MS = 86_400_000;

/** Plan limits a plan without the keys falls back to: Starter's. */
const FALLBACK_LIMITS = Object.freeze({ maxCatalogFocus: 3, catalogRotationPerRefresh: 5 });

export class FocusError extends Error {
  constructor(message, status, code, extra = {}) {
    super(message);
    this.name = 'FocusError';
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

/**
 * The plan's focus limit (-1, no cap, is MAX_FOCUS_STORED) and rotation
 * slice per refresh.
 *
 * @param {{ limits?: Record<string, unknown> }|null} plan
 */
export function focusLimits(plan) {
  const limits = plan?.limits ?? {};
  const focus = Number(limits.maxCatalogFocus ?? FALLBACK_LIMITS.maxCatalogFocus);
  const slice = Number(
    limits.catalogRotationPerRefresh ?? FALLBACK_LIMITS.catalogRotationPerRefresh,
  );
  return {
    maxFocus: focus < 0 ? MAX_FOCUS_STORED : Math.min(focus, MAX_FOCUS_STORED),
    perRefresh: Math.max(1, slice),
  };
}

/** A row of catalog_focus_categories as the app and the refresh read it. */
export function categoryOf(row) {
  return {
    id: row.category_id,
    name: row.category,
    products: Number(row.products),
    sales: Number(row.sales ?? 0),
    cards: Number(row.cards ?? 0),
    priceLow: row.price_low === null || row.price_low === undefined ? null : Number(row.price_low),
    priceHigh:
      row.price_high === null || row.price_high === undefined ? null : Number(row.price_high),
    currency: row.currency ?? null,
  };
}

/** The brand's focus row, or the defaults (none, best-selling, from the start). */
export async function readFocus(brandId, { db = supabaseAdmin } = {}) {
  const { data, error } = await db
    .from('brand_catalog_focus')
    .select('category_ids, rotation_order, rotation_cursor, rotation_round, focus_cursor')
    .eq('brand_id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return {
    exists: Boolean(data),
    categoryIds: Array.isArray(data?.category_ids) ? data.category_ids : [],
    order: ORDERS.includes(data?.rotation_order) ? data.rotation_order : DEFAULT_ORDER,
    cursor: Number(data?.rotation_cursor ?? 0),
    round: Number(data?.rotation_round ?? 0),
    focusCursor: Number(data?.focus_cursor ?? 0),
  };
}

/** catalog_focus_categories (00635), with the window of days from `now`. */
async function categoryPage(db, brandId, now, args) {
  const { data, error } = await db.rpc('catalog_focus_categories', {
    p_brand_id: brandId,
    p_from: new Date(now.getTime() - SALES_DAYS * DAY_MS).toISOString(),
    p_order: args.order ?? DEFAULT_ORDER,
    p_limit: args.limit,
    p_offset: args.offset ?? 0,
    p_search: args.search ?? null,
    p_only_ids: args.onlyIds ?? null,
    p_exclude_ids: args.excludeIds?.length ? args.excludeIds : null,
    p_leaf_only: args.leafOnly ?? false,
    p_first_under: args.firstUnder?.length ? args.firstUnder : null,
    p_min_products: args.minProducts ?? 1,
  });
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  return { rows, total: rows.length ? Number(rows[0].total) : 0 };
}

/**
 * The brand's categories with these ids, as a refresh reads them: a list
 * written from the categories a person picked (suggestion-picks.js). Only
 * the brand's own come back: the database reads them by brand.
 *
 * @param {string} brandId
 * @param {string[]} ids
 */
export async function categoriesByIds(brandId, ids, { db = supabaseAdmin, now = new Date() } = {}) {
  if (!ids.length) return [];
  const { rows } = await categoryPage(db, brandId, now, { limit: ids.length, onlyIds: ids });
  return rows;
}

/**
 * The focus window a refresh offers: all of them up to FOCUS_PER_REFRESH,
 * else FOCUS_PER_REFRESH of them from `focusCursor`, going round.
 *
 * @param {string[]} ids
 * @param {number} focusCursor
 * @returns {{ window: string[], nextFocusCursor: number }}
 */
export function focusWindow(ids, focusCursor) {
  if (ids.length <= FOCUS_PER_REFRESH) return { window: ids, nextFocusCursor: 0 };
  const start = focusCursor % ids.length;
  const window = Array.from({ length: FOCUS_PER_REFRESH }, (_, i) => ids[(start + i) % ids.length]);
  return { window, nextFocusCursor: (start + FOCUS_PER_REFRESH) % ids.length };
}

/**
 * Where the rotation goes after taking `taken` from `cursor` of `total`:
 * past the last, back to the start and the round counted.
 */
export function nextCursor({ cursor, round, taken, total }) {
  if (total <= 0) return { cursor: 0, round };
  const end = cursor + taken;
  return end >= total ? { cursor: end - total, round: round + 1 } : { cursor: end, round };
}

/**
 * This refresh's categories: the focus window (slot "focus"), then the
 * rotation's slice (slot "rotation"), as catalog_focus_categories' rows,
 * and the cursors to write once the refresh is written. Without the 00635
 * function this throws, and the caller falls back to the largest categories.
 *
 * @param {string} brandId
 * @param {{ plan?: object|null, db?: object, now?: Date }} [options]
 */
export async function refreshCategories(
  brandId,
  { plan = null, db = supabaseAdmin, now = new Date() } = {},
) {
  const focus = await readFocus(brandId, { db });
  const { perRefresh } = focusLimits(plan);
  const { window, nextFocusCursor } = focusWindow(focus.categoryIds, focus.focusCursor);

  const focused = window.length
    ? (
        await categoryPage(db, brandId, now, {
          order: focus.order,
          limit: window.length,
          onlyIds: window,
        })
      ).rows
    : [];
  // Never fewer than before: a brand with little or no focus gets the rest
  // up to MIN_CATEGORIES.
  const slice = Math.max(perRefresh, MIN_CATEGORIES - focused.length);
  const rotationArgs = {
    order: focus.order,
    limit: slice,
    excludeIds: focus.categoryIds,
    leafOnly: true,
    firstUnder: focus.categoryIds,
    minProducts: MIN_ROTATION_PRODUCTS,
  };
  const first = await categoryPage(db, brandId, now, { ...rotationArgs, offset: focus.cursor });
  let { rows, total } = first;
  // A cursor past a catalog that shrank starts again.
  let cursor = focus.cursor;
  if (rows.length === 0 && cursor > 0) {
    cursor = 0;
    ({ rows, total } = await categoryPage(db, brandId, now, { ...rotationArgs, offset: 0 }));
  }
  // The round's end: the slice goes on from the start, without the ones it has.
  if (rows.length < slice && cursor > 0 && total > rows.length) {
    const more = await categoryPage(db, brandId, now, {
      ...rotationArgs,
      offset: 0,
      limit: Math.min(slice - rows.length, cursor),
    });
    rows = [...rows, ...more.rows];
  }
  const next = nextCursor({ cursor, round: focus.round, taken: rows.length, total });

  return {
    rows: [
      ...focused.map((row) => ({ ...row, slot: 'focus' })),
      ...rows.map((row) => ({ ...row, slot: 'rotation' })),
    ],
    rotation: {
      exists: focus.exists,
      from: focus.cursor,
      to: next.cursor,
      round: next.round,
      focusCursor: nextFocusCursor,
      fromFocusCursor: focus.focusCursor,
    },
  };
}

/**
 * The cursors moved once a refresh wrote its list: only while they are
 * where the refresh read them, so two refreshes at once move them once. A
 * brand without a row gets one. Never throws: a turn not moved comes again.
 *
 * @param {string} brandId
 * @param {ReturnType<typeof refreshCategories> extends Promise<infer R> ? R['rotation'] : never} rotation
 */
export async function advanceRotation(brandId, rotation, { db = supabaseAdmin } = {}) {
  if (!rotation) return;
  try {
    const values = {
      rotation_cursor: rotation.to,
      rotation_round: rotation.round,
      focus_cursor: rotation.focusCursor,
    };
    const { error } = rotation.exists
      ? await db
          .from('brand_catalog_focus')
          .update(values)
          .eq('brand_id', brandId)
          .eq('rotation_cursor', rotation.from)
          .eq('focus_cursor', rotation.fromFocusCursor)
      : await db
          .from('brand_catalog_focus')
          .upsert(
            { brand_id: brandId, ...values },
            { onConflict: 'brand_id', ignoreDuplicates: true },
          );
    if (error) throw new Error(error.message);
  } catch (err) {
    logger.warn({ err, brandId }, '[catalog-focus] rotation not moved');
  }
}

/**
 * What the suggestions card shows: the focus categories, the next ones in
 * turn and where the round is, the catalog's size and the plan's limits.
 *
 * @param {string} brandId
 * @param {{ plan?: object|null, db?: object, now?: Date }} [options]
 */
export async function focusState(
  brandId,
  { plan = null, db = supabaseAdmin, now = new Date() } = {},
) {
  const focus = await readFocus(brandId, { db });
  const limits = focusLimits(plan);
  const [focused, next, products, categories] = await Promise.all([
    focus.categoryIds.length
      ? categoryPage(db, brandId, now, {
          order: focus.order,
          limit: focus.categoryIds.length,
          onlyIds: focus.categoryIds,
        })
      : { rows: [], total: 0 },
    categoryPage(db, brandId, now, {
      order: focus.order,
      limit: Math.max(
        limits.perRefresh,
        MIN_CATEGORIES - Math.min(focus.categoryIds.length, FOCUS_PER_REFRESH),
      ),
      offset: focus.cursor,
      excludeIds: focus.categoryIds,
      leafOnly: true,
      firstUnder: focus.categoryIds,
      minProducts: MIN_ROTATION_PRODUCTS,
    }),
    db
      .from('catalog_products')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .is('removed_at', null),
    db
      .from('catalog_categories')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId),
  ]);
  if (products.error) throw new Error(products.error.message);
  if (categories.error) throw new Error(categories.error.message);
  // Focus as the person put it: a category gone from the catalog drops out.
  const byId = new Map(focused.rows.map((row) => [row.category_id, categoryOf(row)]));
  return {
    focus: focus.categoryIds.map((id) => byId.get(id)).filter(Boolean),
    order: focus.order,
    next: next.rows.map(categoryOf),
    position: Math.min(focus.cursor, next.total),
    rotationTotal: next.total,
    round: focus.round,
    products: products.count ?? 0,
    categories: categories.count ?? 0,
    limits,
  };
}

/**
 * A page of the brand's categories for the picker: searched by name, in
 * the order picked, without the focus ones (they're listed apart).
 *
 * @param {string} brandId
 * @param {{ search?: string|null, order?: string, offset?: number, excludeIds?: string[],
 *   db?: object, now?: Date }} [options]
 */
export async function focusCategoryPage(
  brandId,
  {
    search = null,
    order = DEFAULT_ORDER,
    offset = 0,
    excludeIds = [],
    db = supabaseAdmin,
    now = new Date(),
  } = {},
) {
  const page = await categoryPage(db, brandId, now, {
    order,
    limit: PAGE_SIZE,
    offset,
    search: search?.trim() || null,
    excludeIds,
  });
  return { categories: page.rows.map(categoryOf), total: page.total };
}

/**
 * The focus categories and the rotation's order saved. The ids must be the
 * brand's own categories (none of another brand's), at most the plan's
 * limit (FocusError 403 `too_many` past it). A change of either starts the
 * rotation again; the same choice keeps where it is.
 *
 * @param {{ brandId: string, categoryIds: string[], order: string, userId: string,
 *   plan?: object|null, db?: object }} input
 */
export async function saveFocus({
  brandId,
  categoryIds,
  order,
  userId,
  plan = null,
  db = supabaseAdmin,
}) {
  const ids = [...new Set(categoryIds)];
  const { maxFocus } = focusLimits(plan);
  if (ids.length > maxFocus) {
    throw new FocusError(`Your plan keeps ${maxFocus} focus categories at most.`, 403, 'too_many', {
      limit: maxFocus,
    });
  }
  if (ids.length) {
    const { data, error } = await db
      .from('catalog_categories')
      .select('id')
      .eq('brand_id', brandId)
      .in('id', ids);
    if (error) throw new Error(error.message);
    if ((data ?? []).length !== ids.length) {
      throw new FocusError("A category isn't in this brand's catalog.", 404, 'not_found');
    }
  }
  const current = await readFocus(brandId, { db });
  const same =
    current.order === order &&
    current.categoryIds.length === ids.length &&
    current.categoryIds.every((id, i) => id === ids[i]);
  const { error } = await db.from('brand_catalog_focus').upsert(
    {
      brand_id: brandId,
      category_ids: ids,
      rotation_order: order,
      ...(same ? {} : { rotation_cursor: 0, rotation_round: 0, focus_cursor: 0 }),
      updated_by: userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'brand_id' },
  );
  if (error) throw new Error(error.message);
}
