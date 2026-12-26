import supabaseAdmin from '../../config/supabase.js';
import { onlyTrackedBrands, trackedBrandColumns } from '../active-subscriptions.js';
import { logger } from '../logger.js';
import { credentialsConfigured } from '../catalog/credentials.js';
import { markDeliveryPublished } from '../content-published.js';
import { readCmsCredentials } from './credentials.js';
import { GhostError, answersAsGhost, parseAdminKey, readPost } from './ghost.js';

/**
 * Pages sent to Ghost, published there since (Send to CMS #2157; 00698):
 * nothing calls back when a post goes live, so Ansvisor reads the posts its
 * sends made, as WordPress's (wordpress-status.js). A send writes only to a
 * draft, so a post published now was put live after the send: it is marked
 * published at the post's own address. A post gone while the site answers
 * as Ghost closes its send; a site not answering closes nothing. Read when
 * the Library opens (a brand's newest sends, throttled by its route) and
 * once a day for all.
 */

/** Posts the Library's check reads: the newest sends. The daily sweep reads the rest. */
export const POSTS_ON_DEMAND = 10;
/** Posts the daily sweep reads a brand. */
export const POSTS_DAILY = 100;
/** Sends older than this aren't read again: a draft left that long stays one. */
const LOOK_BACK_MS = 60 * 24 * 60 * 60 * 1000;
/** Post reads that fail in a row before a check stops: the site is down. */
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
    .eq('provider', 'ghost')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[ghost-status] refusal not kept');
}

/** A send whose post is gone from Ghost: closed. The page's next send makes a new post. */
async function closeRemoved(send) {
  const { error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .update({ status: 'failed', error: 'Removed in Ghost' })
    .eq('id', send.id)
    .eq('status', 'sent');
  if (error) logger.warn({ err: error, deliveryId: send.id }, '[ghost-status] removal not kept');
}

const logged = (err) => ({ name: err?.name, code: err?.code });

const keyOf = (credentials) => {
  try {
    return credentials?.adminKey ? parseAdminKey(credentials.adminKey) : null;
  } catch {
    return null;
  }
};

/**
 * Reads the brand's pages sent to Ghost and not yet seen live (each page's
 * latest such send to the connected site, newest first, up to `limit`), and
 * marks the published ones published.
 *
 * @returns {Promise<{ checked: number, published: { draftId: string|null, url: string }[] }>}
 */
export async function checkGhostPublished(brandId, { limit = POSTS_ON_DEMAND, request } = {}) {
  if (!credentialsConfigured()) return none;
  const { data: connection, error } = await supabaseAdmin
    .from('brand_cms_connections')
    .select('id, brand_id, status, site_url, updated_at')
    .eq('brand_id', brandId)
    .eq('provider', 'ghost')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!connection || connection.status !== 'connected' || !connection.site_url) return none;

  const { data: rows, error: rowsError } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, draft_id, status, published_url, external_id, target_collection, sent_at')
    .eq('brand_id', brandId)
    .eq('target', 'ghost')
    .eq('target_collection', connection.site_url)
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

  const key = keyOf(await readCmsCredentials(connection.id));
  if (!key) {
    await markRefused(connection);
    return none;
  }
  const published = [];
  let checked = 0;
  let failures = 0;
  let alive = false;
  for (const send of sends) {
    let post;
    try {
      post = await readPost(connection.site_url, key, send.external_id, { request });
    } catch (err) {
      if (err instanceof GhostError && err.code === 'auth_failed') {
        await markRefused(connection);
        return { checked, published };
      }
      logger.warn({ err: logged(err), deliveryId: send.id }, '[ghost-status] post not read');
      if (++failures === FAILURES_IN_A_ROW) break;
      continue;
    }
    if (!post && !alive) {
      alive = await answersAsGhost(connection.site_url, { request });
      if (!alive) {
        logger.warn({ deliveryId: send.id }, '[ghost-status] site not answering as Ghost');
        if (++failures === FAILURES_IN_A_ROW) break;
        continue;
      }
    }
    alive = true;
    failures = 0;
    checked++;
    if (!post) {
      await closeRemoved(send);
      continue;
    }
    const url =
      post.status === 'published' && /^https?:\/\//i.test(post.url ?? '') ? post.url : null;
    if (!url) continue;
    await markDeliveryPublished(send, url);
    published.push({ draftId: send.draft_id, url });
  }
  return { checked, published };
}

/** The daily check, for tracked brands with Ghost connected, in a shuffled order. */
export async function sweepGhostPublished() {
  if (!credentialsConfigured()) return { brands: 0, published: 0 };
  const started = Date.now();
  const { data, error } = await onlyTrackedBrands(
    supabaseAdmin
      .from('brand_cms_connections')
      .select(`brand_id, brands!inner(${trackedBrandColumns()})`),
  )
    .eq('provider', 'ghost')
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
      const result = await checkGhostPublished(row.brand_id, { limit: POSTS_DAILY });
      brands++;
      published += result.published.length;
    } catch (err) {
      logger.error({ err: logged(err), brandId: row.brand_id }, '[ghost-status] check failed');
    }
  }
  return { brands, published };
}
