import supabaseAdmin from '../../config/supabase.js';
import { onlyTrackedBrands, trackedBrandColumns } from '../active-subscriptions.js';
import { logger } from '../logger.js';
import { credentialsConfigured } from '../catalog/credentials.js';
import { markDeliveryPublished } from '../content-published.js';
import { readCmsCredentials } from './credentials.js';
import { liveUrlOf } from './github-markdown.js';
import { SanityError, readDocument } from './sanity.js';
import { collectionOf, targetOf } from './sanity-delivery.js';

/**
 * Pages sent to Sanity, published there since (Send to CMS #2160; 00738):
 * nothing calls back when a document is published, so Ansvisor reads the
 * documents its sends made, as Strapi's entries (strapi-status.js). Published
 * is the document without its `drafts.` prefix existing. A headless CMS has no
 * page address of its own: it marks its page published at the live address
 * the brand set (`{slug}` filled in). A document deleted closes its send,
 * only when Sanity answers that no version of it exists: a project down or a
 * token no longer allowed closes nothing.
 * Read when the Library opens (throttled by its route) and once a day.
 */

/** Documents the Library's check reads: the newest sends. The daily sweep reads the rest. */
export const DOCUMENTS_ON_DEMAND = 10;
/** Documents the daily sweep reads a brand. */
export const DOCUMENTS_DAILY = 100;
/** Sends older than this aren't read again: a draft left that long stays one. */
const LOOK_BACK_MS = 60 * 24 * 60 * 60 * 1000;
/** Document reads that fail in a row before a check stops: Sanity is down. */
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
    .eq('provider', 'sanity')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[sanity-status] refusal not kept');
}

/** A send whose document is gone: closed. The page's next send makes a new one. */
async function closeRemoved(send) {
  const { error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .update({ status: 'failed', error: 'Removed in Sanity' })
    .eq('id', send.id)
    .eq('status', 'sent');
  if (error) logger.warn({ err: error, deliveryId: send.id }, '[sanity-status] removal not kept');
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
 * Reads the brand's pages sent to Sanity and not yet seen published
 * (each page's latest such send to the connected dataset and type,
 * newest first, up to `limit`), and marks the published ones published.
 *
 * @returns {Promise<{ checked: number, published: { draftId: string|null, url: string }[] }>}
 */
export async function checkSanityPublished(brandId, { limit = DOCUMENTS_ON_DEMAND, request } = {}) {
  if (!credentialsConfigured()) return none;
  const { data: connection, error } = await supabaseAdmin
    .from('brand_cms_connections')
    .select('id, brand_id, status, site_id, account, collection_id, field_map, updated_at')
    .eq('brand_id', brandId)
    .eq('provider', 'sanity')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!connection || connection.status !== 'connected' || !connection.collection_id) return none;
  const pattern = connection.field_map?.liveUrl ?? null;
  if (!pattern) return none;

  const { data: rows, error: rowsError } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, draft_id, status, published_url, external_id, target_collection, slug, sent_at')
    .eq('brand_id', brandId)
    .eq('target', 'sanity')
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
    let document;
    try {
      document = await readDocument(targetOf(connection), credentials.token, send.external_id, {
        request,
      });
    } catch (err) {
      if (err instanceof SanityError && err.code === 'auth_failed') {
        await markRefused(connection);
        return { checked, published };
      }
      logger.warn({ err: logged(err), deliveryId: send.id }, '[sanity-status] document not read');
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

/** The daily check, for tracked brands with Sanity connected, in a shuffled order. */
export async function sweepSanityPublished() {
  if (!credentialsConfigured()) return { brands: 0, published: 0 };
  const started = Date.now();
  const { data, error } = await onlyTrackedBrands(
    supabaseAdmin
      .from('brand_cms_connections')
      .select(`brand_id, brands!inner(${trackedBrandColumns()})`),
  )
    .eq('provider', 'sanity')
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
      const result = await checkSanityPublished(row.brand_id, { limit: DOCUMENTS_DAILY });
      brands++;
      published += result.published.length;
    } catch (err) {
      logger.error({ err: logged(err), brandId: row.brand_id }, '[sanity-status] check failed');
    }
  }
  return { brands, published };
}
