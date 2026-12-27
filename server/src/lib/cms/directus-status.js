import supabaseAdmin from '../../config/supabase.js';
import { onlyTrackedBrands, trackedBrandColumns } from '../active-subscriptions.js';
import { logger } from '../logger.js';
import { credentialsConfigured } from '../catalog/credentials.js';
import { markDeliveryPublished } from '../content-published.js';
import { readCmsCredentials } from './credentials.js';
import { DirectusError, readItem } from './directus.js';
import { collectionOf, liveUrl, readyMap } from './directus-delivery.js';

/**
 * Pages sent to Directus, published there since (Send to CMS #2163; 00736):
 * nothing calls back when an item's status changes, so Ansvisor reads the
 * items its sends made, as Strapi's (strapi-status.js). A headless CMS has
 * no page address of its own: an item with the status picked as published
 * marks its page published at the live address the brand set (`{slug}`
 * filled in). An item deleted closes its send, only when the collection
 * answers without it: a project down, a renamed collection or a token no
 * longer allowed closes nothing. Read when the Library opens (throttled by
 * its route) and once a day.
 */

/** Items the Library's check reads: the newest sends. The daily sweep reads the rest. */
export const ITEMS_ON_DEMAND = 10;
/** Items the daily sweep reads a brand. */
export const ITEMS_DAILY = 100;
/** Sends older than this aren't read again: a draft left that long stays one. */
const LOOK_BACK_MS = 60 * 24 * 60 * 60 * 1000;
/** Item reads that fail in a row before a check stops: the project is down. */
const FAILURES_IN_A_ROW = 3;
const SWEEP_CONNECTIONS = 1000;
const SWEEP_DEADLINE_MS = 10 * 60 * 1000;

const none = { checked: 0, published: [] };

/** The token was refused while reading: Settings asks for a new one (as the check read it). */
async function markRefused(connection) {
  const { error } = await supabaseAdmin
    .from('brand_cms_connections')
    .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('provider', 'directus')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[directus-status] refusal not kept');
}

/** A send whose item is gone: closed. The page's next send makes a new item. */
async function closeRemoved(send) {
  const { error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .update({ status: 'failed', error: 'Removed in Directus' })
    .eq('id', send.id)
    .eq('status', 'sent');
  if (error) logger.warn({ err: error, deliveryId: send.id }, '[directus-status] removal not kept');
}

const logged = (err) => ({ name: err?.name, code: err?.code });

/**
 * Reads the brand's pages sent to Directus and not yet seen published
 * (each page's latest such send to the connected collection,
 * newest first, up to `limit`), and marks the published ones published.
 *
 * @returns {Promise<{ checked: number, published: { draftId: string|null, url: string }[] }>}
 */
export async function checkDirectusPublished(brandId, { limit = ITEMS_ON_DEMAND, request } = {}) {
  if (!credentialsConfigured()) return none;
  const { data: connection, error } = await supabaseAdmin
    .from('brand_cms_connections')
    .select('id, brand_id, status, site_url, collection_id, field_map, updated_at')
    .eq('brand_id', brandId)
    .eq('provider', 'directus')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (connection?.status !== 'connected' || !readyMap(connection)) return none;
  const { key, status, liveUrl: pattern } = connection.field_map;
  if (!pattern || !key) return none;

  const { data: rows, error: rowsError } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, draft_id, status, published_url, external_id, target_collection, slug, sent_at')
    .eq('brand_id', brandId)
    .eq('target', 'directus')
    .eq('target_collection', collectionOf(connection))
    .eq('status', 'sent')
    .not('external_id', 'is', null)
    .gte('sent_at', new Date(Date.now() - LOOK_BACK_MS).toISOString())
    .order('sent_at', { ascending: false })
    .limit(limit * 4);
  if (rowsError) throw new Error(rowsError.message);
  const seen = new Set();
  const sends = [];
  for (const row of rows ?? []) {
    const k = row.draft_id ?? row.id;
    if (seen.has(k)) continue;
    seen.add(k);
    sends.push(row);
    if (sends.length === limit) break;
  }
  if (!sends.length) return none;

  const credentials = await readCmsCredentials(connection.id);
  if (!credentials?.token) {
    await markRefused(connection);
    return none;
  }
  const published = [];
  let checked = 0;
  let failures = 0;
  for (const send of sends) {
    let item;
    try {
      item = await readItem(
        connection.site_url,
        credentials.token,
        connection.collection_id,
        { key, field: status.field, id: send.external_id },
        { request },
      );
    } catch (err) {
      if (err instanceof DirectusError && err.code === 'auth_failed') {
        await markRefused(connection);
        return { checked, published };
      }
      logger.warn({ err: logged(err), deliveryId: send.id }, '[directus-status] item not read');
      if (++failures === FAILURES_IN_A_ROW) break;
      continue;
    }
    failures = 0;
    checked++;
    if (!item) {
      await closeRemoved(send);
      continue;
    }
    const url = item.status === status.published ? liveUrl(pattern, send) : null;
    if (!url) continue;
    await markDeliveryPublished(send, url);
    published.push({ draftId: send.draft_id, url });
  }
  return { checked, published };
}

/** The daily check, for tracked brands with Directus connected, in a shuffled order. */
export async function sweepDirectusPublished() {
  if (!credentialsConfigured()) return { brands: 0, published: 0 };
  const started = Date.now();
  const { data, error } = await onlyTrackedBrands(
    supabaseAdmin
      .from('brand_cms_connections')
      .select(`brand_id, brands!inner(${trackedBrandColumns()})`),
  )
    .eq('provider', 'directus')
    .eq('status', 'connected')
    .limit(SWEEP_CONNECTIONS);
  if (error) throw new Error(`brand_cms_connections read: ${error.message}`);
  const due = data ?? [];
  for (let i = due.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [due[i], due[j]] = [due[j], due[i]];
  }
  let brands = 0;
  let published = 0;
  for (const row of due) {
    if (Date.now() - started > SWEEP_DEADLINE_MS) break;
    try {
      const result = await checkDirectusPublished(row.brand_id, { limit: ITEMS_DAILY });
      brands++;
      published += result.published.length;
    } catch (err) {
      logger.error({ err: logged(err), brandId: row.brand_id }, '[directus-status] check failed');
    }
  }
  return { brands, published };
}
