import supabaseAdmin from '../../config/supabase.js';
import { onlyTrackedBrands, trackedBrandColumns } from '../active-subscriptions.js';
import { logger } from '../logger.js';
import { credentialsConfigured } from '../catalog/credentials.js';
import { markDeliveryPublished } from '../content-published.js';
import { readCmsCredentials } from './credentials.js';
import { GitHubError, readPull, repositoryOf } from './github.js';
import { githubSettings, liveUrlOf } from './github-markdown.js';

/**
 * Pages sent to GitHub, merged there since (Send to CMS #3473; 00695): each
 * send is a pull request, and nothing calls back when it's merged, so
 * Ansvisor reads the pull requests its sends opened. One merged is the page
 * published, at the brand's live address with the page's slug (and the date
 * the pull request was opened, for an address that has it). One closed
 * without merging, or gone, closes its send. Read when the Library opens (a
 * brand's newest sends, throttled by its route) and once a day for all, as
 * WordPress's are (wordpress-status.js).
 */

export const PULLS_ON_DEMAND = 10;
export const PULLS_DAILY = 100;
/** Sends older than this aren't read again: a pull request left open that long stays one. */
const LOOK_BACK_MS = 60 * 24 * 60 * 60 * 1000;
const FAILURES_IN_A_ROW = 3;
const SWEEP_CONNECTIONS = 1000;
const SWEEP_DEADLINE_MS = 10 * 60 * 1000;

const none = { checked: 0, published: [] };
const logged = (err) => ({ name: err?.name, code: err?.code });

async function markRefused(connection) {
  const { error } = await supabaseAdmin
    .from('brand_cms_connections')
    .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .eq('provider', 'github')
    .eq('updated_at', connection.updated_at);
  if (error) logger.warn({ err: error }, '[github-status] refusal not kept');
}

/** A send whose pull request was closed unmerged, or is gone: closed. The page's next send opens a new one. */
async function closeSend(send, reason) {
  const { error } = await supabaseAdmin
    .from('content_draft_deliveries')
    .update({ status: 'failed', error: reason })
    .eq('id', send.id)
    .eq('status', 'sent');
  if (error) logger.warn({ err: error, deliveryId: send.id }, '[github-status] close not kept');
}

/**
 * Reads the brand's pages sent to GitHub and not yet merged (each page's
 * latest such send to the connected repository, newest first, up to
 * `limit`), and marks the merged ones published.
 *
 * @returns {Promise<{ checked: number, published: { draftId: string|null, url: string }[] }>}
 */
export async function checkGitHubPublished(brandId, { limit = PULLS_ON_DEMAND, request } = {}) {
  if (!credentialsConfigured()) return none;
  const { data: connection, error } = await supabaseAdmin
    .from('brand_cms_connections')
    .select('id, brand_id, status, site_name, account, field_map, updated_at')
    .eq('brand_id', brandId)
    .eq('provider', 'github')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!connection || connection.status !== 'connected' || !connection.site_name) return none;
  const repo = repositoryOf(connection.site_name);
  const settings = githubSettings.safeParse(connection.field_map ?? {});

  const { data: rows, error: rowsError } = await supabaseAdmin
    .from('content_draft_deliveries')
    .select('id, draft_id, status, slug, published_url, external_id, sent_at')
    .eq('brand_id', brandId)
    .eq('target', 'github')
    .eq('target_collection', repo.fullName)
    .eq('status', 'sent')
    .not('external_id', 'is', null)
    .gte('sent_at', new Date(Date.now() - LOOK_BACK_MS).toISOString())
    .order('sent_at', { ascending: false })
    .limit(limit * 4);
  if (rowsError) throw new Error(rowsError.message);
  // A page's latest send: an earlier one with the same pull request was updated by it.
  const seen = new Set();
  const sends = [];
  for (const row of rows ?? []) {
    const key = row.draft_id ?? row.id;
    if (seen.has(key)) continue;
    seen.add(key);
    sends.push(row);
    if (sends.length === limit) break;
  }
  if (!sends.length) return none;

  const token = (await readCmsCredentials(connection.id))?.token;
  if (!token) {
    await markRefused(connection);
    return none;
  }
  const published = [];
  let checked = 0;
  let failures = 0;
  for (const send of sends) {
    let pull;
    try {
      pull = await readPull(repo, token, send.external_id, { request });
    } catch (err) {
      if (err instanceof GitHubError && err.code === 'auth_failed') {
        await markRefused(connection);
        return { checked, published };
      }
      logger.warn({ err: logged(err), deliveryId: send.id }, '[github-status] pull not read');
      if (++failures === FAILURES_IN_A_ROW) break;
      continue;
    }
    failures = 0;
    checked++;
    if (!pull) {
      await closeSend(send, 'The pull request is gone from GitHub');
      continue;
    }
    if (pull.state === 'open') continue;
    if (!pull.merged) {
      await closeSend(send, 'The pull request was closed without merging');
      continue;
    }
    if (!settings.success || !send.slug) continue;
    let url;
    try {
      url = liveUrlOf(settings.data.liveUrl, {
        slug: send.slug,
        date: (pull.createdAt ?? send.sent_at ?? new Date().toISOString()).slice(0, 10),
      });
    } catch {
      continue;
    }
    await markDeliveryPublished(send, url);
    published.push({ draftId: send.draft_id, url });
  }
  return { checked, published };
}

/** The daily check, for tracked brands with GitHub connected, as WordPress's (wordpress-status.js). */
export async function sweepGitHubPublished() {
  if (!credentialsConfigured()) return { brands: 0, published: 0 };
  const started = Date.now();
  const { data, error } = await onlyTrackedBrands(
    supabaseAdmin
      .from('brand_cms_connections')
      .select(`brand_id, brands!inner(${trackedBrandColumns()})`),
  )
    .eq('provider', 'github')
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
      const result = await checkGitHubPublished(row.brand_id, { limit: PULLS_DAILY });
      brands++;
      published += result.published.length;
    } catch (err) {
      logger.error({ err: logged(err), brandId: row.brand_id }, '[github-status] check failed');
    }
  }
  return { brands, published };
}
