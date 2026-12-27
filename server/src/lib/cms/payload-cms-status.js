import supabaseAdmin from '../../config/supabase.js';
import { onlyTrackedBrands, trackedBrandColumns } from '../active-subscriptions.js';
import { logger } from '../logger.js';
import { credentialsConfigured } from '../catalog/credentials.js';
import { markDeliveryPublished } from '../content-published.js';
import { readCmsCredentials } from './credentials.js';
import { liveUrlOf } from './github-markdown.js';
import { PayloadCmsError, readDocument } from './payload-cms.js';
import { collectionOf, signOf } from './payload-cms-delivery.js';

/**
 * Pages sent to Payload, published there since (Send to CMS #2162; 00737):
 * nothing calls back when a document is published, so Ansvisor reads the
 * documents its sends made, as Strapi's (strapi-status.js). A headless CMS
 * has no page address of its own: a published document marks its page
 * published at the live address the brand set (`{slug}` filled in). A
 * document deleted closes its send, only when the collection answers without
 * it: a site down, a renamed collection or a key no longer known closes
 * nothing.
 * Read when the Library opens (throttled by its route) and once a day.
 */

/** Documents the Library's check reads: the newest sends. The daily sweep reads the rest. */
export const DOCUMENTS_ON_DEMAND = 10;
/** Documents the daily sweep reads a brand. */
export const DOCUMENTS_DAILY = 100;
/** Sends older than this aren't read again: a draft left that long stays one. */
const LOOK_BACK_MS = 60 * 24 * 60 * 60 * 1000;
/** Document reads that fail in a row before a check stops: the site is down. */
const FAILURES_IN_A_ROW = 3;
const SWEEP_CONNECTIONS = 1000;
const SWEEP_DEADLINE_MS = 10 * 60 * 1000;

const none = { checked: 0, published: [] };

/** The key was refused while reading: Settings asks for a new one (as the check read it). */
async function markRefused(connection) {
  const { error } = await supabaseAdmin
    .from('brand_cms_connections')
    .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('provider', 'payload_cms')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[payload-cms-status] refusal not kept');
}

/** A send whose document is gone: closed. The page's next send makes a new document. */
async function closeRemoved(send) {
  const { error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .update({ status: 'failed', error: 'Removed in Payload' })
    .eq('id', send.id)
    .eq('status', 'sent');
  if (error)
    logger.warn({ err: error, deliveryId: send.id }, '[payload-cms-status] removal not kept');
}

const logged = (err) => ({ name: err?.name, code: err?.code });

/** The page's live address from the brand's pattern, or null without one (or a bad one). */
function liveUrl(pattern, send) {
  if (!pattern || !send.slug) return null;
  try {
    return liveUrlOf(pattern, { slug: send.slug, date: String(send.sent_at).slice(0, 10) });
  } catch {
    return null;
  }
}

/**
 * Reads the brand's pages sent to Payload and not yet seen published
 * (each page's latest such send to the connected collection,
 * newest first, up to `limit`), and marks the published ones published.
 *
 * @returns {Promise<{ checked: number, published: { draftId: string|null, url: string }[] }>}
 */
export async function checkPayloadCmsPublished(
  brandId,
  { limit = DOCUMENTS_ON_DEMAND, request } = {},
) {
  if (!credentialsConfigured()) return none;
  const { data: connection, error } = await supabaseAdmin
    .from('brand_cms_connections')
    .select('id, brand_id, status, site_url, account, collection_id, field_map, updated_at')
    .eq('brand_id', brandId)
    .eq('provider', 'payload_cms')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!connection || connection.status !== 'connected' || !connection.collection_id) return none;
  const pattern = connection.field_map?.liveUrl ?? null;
  if (!pattern) return none;

  const { data: rows, error: rowsError } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, draft_id, status, published_url, external_id, target_collection, slug, sent_at')
    .eq('brand_id', brandId)
    .eq('target', 'payload_cms')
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

  const sign = signOf(connection, await readCmsCredentials(connection.id));
  if (!sign) {
    await markRefused(connection);
    return none;
  }
  const published = [];
  let checked = 0;
  let failures = 0;
  for (const send of sends) {
    let document;
    try {
      document = await readDocument(
        connection.site_url,
        sign,
        connection.collection_id,
        send.external_id,
        { request },
      );
    } catch (err) {
      if (err instanceof PayloadCmsError && err.code === 'auth_failed') {
        await markRefused(connection);
        return { checked, published };
      }
      logger.warn(
        { err: logged(err), deliveryId: send.id },
        '[payload-cms-status] document not read',
      );
      if (++failures === FAILURES_IN_A_ROW) break;
      continue;
    }
    failures = 0;
    checked++;
    if (!document) {
      await closeRemoved(send);
      continue;
    }
    const url = document.published ? liveUrl(pattern, send) : null;
    if (!url) continue;
    await markDeliveryPublished(send, url);
    published.push({ draftId: send.draft_id, url });
  }
  return { checked, published };
}

/** The daily check, for tracked brands with Payload connected, in a shuffled order. */
export async function sweepPayloadCmsPublished() {
  if (!credentialsConfigured()) return { brands: 0, published: 0 };
  const started = Date.now();
  const { data, error } = await onlyTrackedBrands(
    supabaseAdmin
      .from('brand_cms_connections')
      .select(`brand_id, brands!inner(${trackedBrandColumns()})`),
  )
    .eq('provider', 'payload_cms')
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
      const result = await checkPayloadCmsPublished(row.brand_id, { limit: DOCUMENTS_DAILY });
      brands++;
      published += result.published.length;
    } catch (err) {
      logger.error(
        { err: logged(err), brandId: row.brand_id },
        '[payload-cms-status] check failed',
      );
    }
  }
  return { brands, published };
}
