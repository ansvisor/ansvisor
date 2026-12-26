import supabaseAdmin from '../../config/supabase.js';
import { ENGINE_NAMES } from '../../config/engine-names.js';
import { ConnectorHttpError, requestJson } from '../../connectors/http.js';
import { readCredentials, saveCredentials } from '../catalog/credentials.js';
import { sourceKey } from '../catalog/sources.js';
import { logger } from '../logger.js';
import { SHOPIFY_API_VERSION, shopifyAllowedFor, shopifyConfig } from './config.js';
import { connectedStore, shoppingInPlan } from './readiness.js';
import { ShopifyGrantError, freshGrant } from './tokens.js';

/**
 * The Shopify Flow trigger "Product dropped from AI shopping cards" (#3812),
 * sent hourly from the AI shopping cards Ansvisor already keeps: no tracking
 * run is added and no model called.
 *
 * A shelf is one tracked question on one AI platform; a run is one answer
 * to it (a prompt result) that showed shopping cards. A product dropped
 * when it was on a card of some shelf in the last DROP_DAYS days, and on
 * every shelf it was on, the latest run since showed cards without it. An
 * answer with no cards at all isn't counted: that question showed no shelf
 * then, which isn't a drop.
 *
 * Each drop is kept once (shopify_flow_drops, by product and the time it was
 * last seen) before it is sent, so it is sent once; a product that comes
 * back and drops again is a new drop. A send that fails is forgotten, so the
 * next hour tries again.
 */

/** The trigger's handle, as its extension names it (integrations/shopify). */
export const DROP_TRIGGER_HANDLE = 'product-dropped-from-ai-shopping-cards';
/** A product on a card within this many days can drop. */
export const DROP_DAYS = 7;
/** Drops one shop is sent at most in one pass; the rest go the next hour. */
export const DROPS_PER_PASS = 50;
/** Kept drops are forgotten after this many days (more than DROP_DAYS). */
export const DROP_KEEP_DAYS = 30;
/** Card rows one shop's pass reads at most. */
export const CARD_MAX_ROWS = 50_000;
const PAGE = 1000;
const IDS_PER_READ = 100;

/**
 * The products that dropped, from the brand's cards of the last DROP_DAYS
 * days (every card, its own products' and the others'): each with when it
 * was last seen on a card and on which platforms.
 *
 * @param {{ prompt_result_id: string, catalog_product_id: string|null, platform: string, created_at: string }[]} cards
 * @param {Map<string, string>} promptOf a prompt result's question
 * @returns {{ productId: string, lastSeenAt: string, platforms: string[] }[]}
 */
export function findDrops(cards, promptOf) {
  const runs = new Map();
  for (const card of cards) {
    const promptId = promptOf.get(card.prompt_result_id);
    if (!promptId) continue;
    let run = runs.get(card.prompt_result_id);
    if (!run) {
      run = {
        id: card.prompt_result_id,
        shelf: `${promptId}:${card.platform}`,
        platform: card.platform,
        at: card.created_at,
        products: new Set(),
      };
      runs.set(card.prompt_result_id, run);
    }
    if (card.created_at < run.at) run.at = card.created_at;
    if (card.catalog_product_id) run.products.add(card.catalog_product_id);
  }
  const later = (a, b) => a.at > b.at || (a.at === b.at && a.id > b.id);
  const latest = new Map();
  /** product → shelf → when it was last on it */
  const seen = new Map();
  for (const run of runs.values()) {
    const kept = latest.get(run.shelf);
    if (!kept || later(run, kept)) latest.set(run.shelf, run);
    for (const productId of run.products) {
      if (!seen.has(productId)) seen.set(productId, new Map());
      const shelves = seen.get(productId);
      const at = shelves.get(run.shelf);
      if (!at || run.at > at.at) shelves.set(run.shelf, { at: run.at, platform: run.platform });
    }
  }
  const drops = [];
  for (const [productId, shelves] of seen) {
    const gone = [...shelves].every(([shelf, last]) => {
      const run = latest.get(shelf);
      return run && !run.products.has(productId) && run.at > last.at;
    });
    if (!gone) continue;
    const lasts = [...shelves.values()];
    drops.push({
      productId,
      lastSeenAt: lasts.reduce((a, b) => (b.at > a ? b.at : a), lasts[0].at),
      platforms: [...new Set(lasts.map((last) => last.platform))].sort(),
    });
  }
  return drops.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}

/** A platform as people read it. */
const platformName = (platform) => ENGINE_NAMES[platform] ?? platform;

/**
 * The trigger's payload: the product (its reference, so a workflow can act
 * on it) and the fields its extension lists.
 */
export function dropPayload(drop, product, { appUrl }) {
  return {
    product_id: Number(product.external_id),
    'Product title': product.title,
    'Last seen on AI shopping cards': drop.lastSeenAt,
    'AI platforms': drop.platforms.map(platformName).join(', '),
    'Ansvisor product URL': new URL(
      `/dashboard/shopping/products/${product.id}`,
      appUrl,
    ).toString(),
  };
}

export const TRIGGER_MUTATION = `mutation Dropped($handle: String!, $payload: JSON!) {
  flowTriggerReceive(handle: $handle, payload: $payload) { userErrors { field message } }
}`;

/** Sends one trigger with the shop's token; throws on any error. */
export async function sendTrigger(shop, token, payload, { request = requestJson } = {}) {
  const { data: body } = await request(
    `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: 'POST',
      headers: { 'X-Shopify-Access-Token': token },
      body: { query: TRIGGER_MUTATION, variables: { handle: DROP_TRIGGER_HANDLE, payload } },
    },
  );
  const errors = [
    ...(Array.isArray(body?.errors) ? body.errors : []),
    ...(body?.data?.flowTriggerReceive?.userErrors ?? []),
  ];
  if (errors.length || !body?.data) {
    throw new Error(`flowTriggerReceive: ${errors.length} error(s)`);
  }
}

/** Every row of a read, PAGE at a time, up to `max`. */
async function readAll(build, max) {
  const rows = [];
  for (let start = 0; start < max; start += PAGE) {
    const { data, error } = await build().range(start, Math.min(start + PAGE, max) - 1);
    if (error) throw new Error(`read: ${error.code ?? 'error'}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return rows;
}

/** The brand's cards of the last DROP_DAYS days and their prompt results' questions. */
async function brandCards(brandId, { db, now }) {
  const since = new Date(now.getTime() - DROP_DAYS * 86_400_000).toISOString();
  const cards = await readAll(
    () =>
      db
        .from('prompt_result_shopping_cards')
        .select('id, prompt_result_id, catalog_product_id, platform, created_at')
        .eq('brand_id', brandId)
        .gte('created_at', since)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
    CARD_MAX_ROWS,
  );
  const ids = [...new Set(cards.map((card) => card.prompt_result_id))];
  const promptOf = new Map();
  for (let i = 0; i < ids.length; i += IDS_PER_READ) {
    const { data, error } = await db
      .from('prompt_results')
      .select('id, prompt_id')
      .eq('brand_id', brandId)
      .in('id', ids.slice(i, i + IDS_PER_READ));
    if (error) throw new Error(`prompt_results read: ${error.code ?? 'error'}`);
    for (const row of data ?? []) promptOf.set(row.id, row.prompt_id);
  }
  return { cards, promptOf };
}

/** The store's grant, refreshed when due; a refresh another read beat is read again once. */
async function grantFor(shop, sourceId, config, { db, request }) {
  const save = (next) => saveCredentials(sourceId, next, { db });
  const credentials = await readCredentials(sourceId, { db });
  if (!credentials) return null;
  try {
    return await freshGrant(shop, credentials, config, { save, request });
  } catch (err) {
    if (!(err instanceof ShopifyGrantError)) throw err;
    // A catalog read may have refreshed the pair meanwhile, retiring ours.
    const again = await readCredentials(sourceId, { db });
    if (!again || again.refreshToken === credentials.refreshToken) throw err;
    return freshGrant(shop, again, config, { save, request });
  }
}

/**
 * One shop's pass: its drops found, kept and sent. Returns how many were sent.
 *
 * @param {{ shop: string }} install
 */
export async function sendShopDrops(
  { shop },
  { config, db = supabaseAdmin, now = new Date(), request = requestJson, planOf } = {},
) {
  const store = await connectedStore(shop, { db });
  if (!store || !shopifyAllowedFor(config, store.organizationId)) return 0;
  if (!(await shoppingInPlan(store.organizationId, { planOf }))) return 0;
  const { cards, promptOf } = await brandCards(store.brandId, { db, now });
  const drops = findDrops(cards, promptOf);
  if (!drops.length) return 0;
  // Only this store's products: a drop of another source's product isn't the store's.
  const productOf = new Map();
  for (let i = 0; i < drops.length && productOf.size < DROPS_PER_PASS; i += IDS_PER_READ) {
    const { data: products, error } = await db
      .from('catalog_products')
      .select('id, external_id, title')
      .eq('brand_id', store.brandId)
      .eq('source', sourceKey(store.sourceId))
      .is('removed_at', null)
      .in(
        'id',
        drops.slice(i, i + IDS_PER_READ).map((drop) => drop.productId),
      );
    if (error) throw new Error(`catalog_products read: ${error.code ?? 'error'}`);
    for (const p of products ?? []) if (/^\d+$/.test(p.external_id)) productOf.set(p.id, p);
  }
  const ours = drops.filter((drop) => productOf.has(drop.productId)).slice(0, DROPS_PER_PASS);
  if (!ours.length) return 0;
  const { data: kept, error: keepError } = await db
    .from('shopify_flow_drops')
    .upsert(
      ours.map((drop) => ({
        source_id: store.sourceId,
        catalog_product_id: drop.productId,
        last_seen_at: drop.lastSeenAt,
      })),
      { onConflict: 'catalog_product_id,last_seen_at', ignoreDuplicates: true },
    )
    .select('id, catalog_product_id, last_seen_at');
  if (keepError) throw new Error(`shopify_flow_drops write: ${keepError.code ?? 'error'}`);
  const fresh = kept ?? [];
  if (!fresh.length) return 0;
  const forget = async (rows) => {
    if (!rows.length) return;
    const { error: forgetError } = await db
      .from('shopify_flow_drops')
      .delete()
      .in(
        'id',
        rows.map((row) => row.id),
      );
    if (forgetError) throw new Error(`shopify_flow_drops delete: ${forgetError.code ?? 'error'}`);
  };
  let grant;
  try {
    grant = await grantFor(shop, store.sourceId, config, { db, request });
  } catch (err) {
    await forget(fresh);
    throw err;
  }
  if (!grant) {
    await forget(fresh);
    return 0;
  }
  const byProduct = new Map(ours.map((drop) => [drop.productId, drop]));
  let sent = 0;
  const failed = [];
  for (const row of fresh) {
    const drop = byProduct.get(row.catalog_product_id);
    try {
      await sendTrigger(
        shop,
        grant.accessToken,
        dropPayload(drop, productOf.get(row.catalog_product_id), config),
        { request },
      );
      sent += 1;
      const { error: sentError } = await db
        .from('shopify_flow_drops')
        .update({ sent_at: new Date().toISOString() })
        .eq('id', row.id);
      if (sentError) throw new Error(`shopify_flow_drops write: ${sentError.code ?? 'error'}`);
    } catch (err) {
      failed.push(row);
      // A refused grant fails every send alike: the rest wait for the next hour.
      if (err instanceof ConnectorHttpError && err.code === 'auth') {
        failed.push(...fresh.slice(fresh.indexOf(row) + 1));
        break;
      }
    }
  }
  await forget(failed);
  return sent;
}

/**
 * The hourly pass over every store the app is installed on and connected to
 * a brand. One store's failure doesn't stop the others.
 */
export async function sweepFlowDrops({ db = supabaseAdmin, now = new Date(), env } = {}) {
  const config = shopifyConfig(env);
  if (!config) return { shops: 0, sent: 0 };
  const { data: installs, error } = await db
    .from('shopify_installs')
    .select('shop')
    .not('source_id', 'is', null)
    .is('uninstalled_at', null);
  if (error) throw new Error(`shopify_installs read: ${error.code ?? 'error'}`);
  let sent = 0;
  for (const install of installs ?? []) {
    try {
      sent += await sendShopDrops(install, { config, db, now });
    } catch (err) {
      logger.error({ err: { name: err?.name } }, '[shopify] flow drops pass failed for a shop');
    }
  }
  const before = new Date(now.getTime() - DROP_KEEP_DAYS * 86_400_000).toISOString();
  const { error: purgeError } = await db
    .from('shopify_flow_drops')
    .delete()
    .lt('created_at', before);
  if (purgeError) throw new Error(`shopify_flow_drops purge: ${purgeError.code ?? 'error'}`);
  return { shops: (installs ?? []).length, sent };
}
