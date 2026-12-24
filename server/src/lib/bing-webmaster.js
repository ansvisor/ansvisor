import supabaseAdmin from '../config/supabase.js';
import { credentialsConfigured, openCredentials, sealCredentials } from './catalog/credentials.js';
import { hostOf } from './indexnow.js';
import { logger } from './logger.js';

/**
 * Bing Webmaster Tools (#2381, 00694): a brand can give its own Bing
 * Webmaster Tools API key, and each page that Send to CMS confirms live is
 * then submitted to Bing Webmaster Tools once, on the brand's site there,
 * beside the IndexNow ping (indexnow.js), which keeps working as it does.
 *
 * The key is sealed as a CMS sign-in is (catalog/credentials.js: AES-256-GCM
 * under CONNECTOR_CREDENTIALS_KEY), bound to `bing:<brand id>`, in
 * brand_bing_webmaster, which only the service role reads. It is never sent
 * back, logged or put in an error: Bing takes it in the query string, so a
 * call's address is never logged either.
 *
 * Bing sets each site's daily quota (by its verified age and traffic, up to
 * 10,000 URLs a day). The quota is read before each submission: a full one
 * leaves the page unsubmitted ('quota'), and nothing is tried again.
 */

export const BING_API = 'https://ssl.bing.com/webmaster/api.svc/json';
const CALL_TIMEOUT_MS = 10_000;

/** What the page's submission came to, as content_drafts.bing_submit_result keeps it. */
export const BING_RESULTS = ['submitted', 'quota', 'refused', 'failed'];

/** Bing's ApiErrorCode values that mean the key, or its user, isn't let in. */
const KEY_REFUSED = new Set([3, 6, 10]); // InvalidApiKey, UserBlocked, UserNotFound
/** The site isn't one of the key's user's verified sites. */
const SITE_REFUSED = new Set([11, 13, 14]); // NotFound, NotAllowed, NotAuthorized
/** Too many calls or URLs for now. */
const THROTTLED = new Set([4, 5]); // ThrottleUser, ThrottleHost

const bound = (brandId) => `bing:${brandId}`;

/** The site's address as Bing Webmaster Tools keeps it: https://<host>/. */
export function siteUrlOf(host) {
  return `https://${host}/`;
}

/**
 * One call to Bing's JSON API. Answers `{ ok, code, data }`: `code` is 'key'
 * (the key refused), 'site' (the site isn't the key's), 'throttled',
 * 'refused' (anything else Bing refused) or 'unreachable'. Never throws.
 */
export async function bingCall(
  method,
  apiKey,
  query = {},
  body,
  { fetch = globalThis.fetch } = {},
) {
  const url = new URL(`${BING_API}/${method}`);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  url.searchParams.set('apikey', apiKey);
  let res;
  try {
    res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json; charset=utf-8' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, code: 'unreachable', data: null };
  }
  const answer = await res.json().catch(() => null);
  if (res.status >= 200 && res.status <= 299)
    return { ok: true, code: null, data: answer?.d ?? null };
  const errorCode = Number(answer?.ErrorCode);
  if (res.status === 401 || KEY_REFUSED.has(errorCode))
    return { ok: false, code: 'key', data: null };
  if (SITE_REFUSED.has(errorCode)) return { ok: false, code: 'site', data: null };
  if (res.status === 429 || THROTTLED.has(errorCode)) {
    return { ok: false, code: 'throttled', data: null };
  }
  if (res.status >= 500) return { ok: false, code: 'unreachable', data: null };
  return { ok: false, code: 'refused', data: null };
}

/** The site's quota for today and this month, or the call's failure. */
export async function readQuota(apiKey, siteUrl, options) {
  const call = await bingCall('GetUrlSubmissionQuota', apiKey, { siteUrl }, undefined, options);
  if (!call.ok) return call;
  const daily = Number(call.data?.DailyQuota);
  const monthly = Number(call.data?.MonthlyQuota);
  return {
    ok: true,
    code: null,
    quota: {
      daily: Number.isFinite(daily) ? daily : null,
      monthly: Number.isFinite(monthly) ? monthly : null,
    },
  };
}

/** The brand's primary domain as a host (brand_domains), or null. */
async function brandHost(brandId, db) {
  const { data, error } = await db
    .from('brand_domains')
    .select('domain, is_primary')
    .eq('brand_id', brandId);
  if (error) throw new Error(`Could not read the brand's domains: ${error.message}`);
  const ordered = [...(data ?? [])].sort(
    (a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)),
  );
  return ordered.map((row) => hostOf(row.domain)).find(Boolean) ?? null;
}

async function readRow(brandId, db) {
  const { data, error } = await db
    .from('brand_bing_webmaster')
    .select('site_url, secret, set_at, key_refused_at')
    .eq('brand_id', brandId)
    .maybeSingle();
  if (error) throw new Error(`brand_bing_webmaster read: ${error.code ?? 'error'}`);
  return data ?? null;
}

/** The row's key, or null when it can't be opened (or the API has no key). */
function openKey(brandId, row) {
  try {
    const opened = openCredentials(bound(brandId), row.secret);
    return typeof opened?.apiKey === 'string' ? opened.apiKey : null;
  } catch {
    return null;
  }
}

/**
 * The brand's Bing Webmaster Tools as Settings shows it, never with its key:
 * the site, when the key was saved and last refused, today's quota (read
 * from Bing; null when it can't be), the host it would use (the brand's
 * primary domain), and whether this server can keep a key at all.
 */
export async function readBingWebmaster(brandId, { db = supabaseAdmin, fetch } = {}) {
  const [row, domainHost] = await Promise.all([readRow(brandId, db), brandHost(brandId, db)]);
  const configured = credentialsConfigured();
  if (!row) {
    return { siteUrl: null, setAt: null, keyRefusedAt: null, quota: null, domainHost, configured };
  }
  let quota = null;
  const apiKey = openKey(brandId, row);
  if (apiKey) {
    const read = await readQuota(apiKey, row.site_url, { fetch });
    if (read.ok) quota = read.quota;
  }
  return {
    siteUrl: row.site_url,
    setAt: row.set_at,
    keyRefusedAt: row.key_refused_at ?? null,
    quota,
    domainHost,
    configured,
  };
}

/** The sites a key is tried on: the primary domain's host, then its www. twin. */
function candidateSites(host) {
  const twin = host.startsWith('www.') ? host.slice(4) : `www.${host}`;
  return [siteUrlOf(host), siteUrlOf(twin)];
}

/**
 * Saves (or replaces) the brand's key, once Bing let it read the quota of
 * the brand's site with it: on the primary domain's host, or its www. twin
 * (as the site was added there). Answers `{ ok: true }` or `{ ok: false,
 * code }`: 'not_configured', 'no_domain', 'key', 'site', 'unreachable'.
 */
export async function saveBingWebmaster(
  brandId,
  apiKey,
  { setBy = null, db = supabaseAdmin, fetch } = {},
) {
  if (!credentialsConfigured()) return { ok: false, code: 'not_configured' };
  const host = await brandHost(brandId, db);
  if (!host) return { ok: false, code: 'no_domain' };
  for (const siteUrl of candidateSites(host)) {
    const read = await readQuota(apiKey, siteUrl, { fetch });
    if (read.ok) {
      const secret = sealCredentials(bound(brandId), { apiKey });
      const { error } = await db.from('brand_bing_webmaster').upsert(
        {
          brand_id: brandId,
          site_url: siteUrl,
          secret,
          set_at: new Date().toISOString(),
          set_by: setBy,
          key_refused_at: null,
        },
        { onConflict: 'brand_id' },
      );
      if (error) throw new Error(`brand_bing_webmaster write: ${error.code ?? 'error'}`);
      return { ok: true };
    }
    // A refused key is refused on every site; Bing not answering, the same.
    if (read.code === 'key' || read.code === 'unreachable' || read.code === 'throttled') {
      return { ok: false, code: read.code === 'throttled' ? 'unreachable' : read.code };
    }
  }
  return { ok: false, code: 'site' };
}

/** Turns it off: the key goes, and nothing more is submitted. */
export async function removeBingWebmaster(brandId, { db = supabaseAdmin } = {}) {
  const { error } = await db.from('brand_bing_webmaster').delete().eq('brand_id', brandId);
  if (error) throw new Error(`brand_bing_webmaster delete: ${error.code ?? 'error'}`);
}

/**
 * Submits a page that went live to Bing Webmaster Tools, once, when its
 * brand saved a key and the page is on the brand's site there. Kept on the
 * page before the call, and its result after. Never throws: answers what it
 * did ('submitted', 'quota', 'refused', 'failed', or 'off', 'other_host',
 * 'already' when nothing was sent) for the tests and the log.
 *
 * @param {{ draftId: string, url: string }} page
 */
export async function submitPublishedPage(
  { draftId, url },
  { db = supabaseAdmin, fetch = globalThis.fetch, now = new Date() } = {},
) {
  let claimed = false;
  const keep = async (result) => {
    if (!claimed) return result;
    const { error } = await db
      .from('content_drafts')
      .update({ bing_submit_result: result })
      .eq('id', draftId);
    if (error) throw new Error(error.message);
    return result;
  };
  try {
    const { data: draft, error } = await db
      .from('content_drafts')
      .select('brand_id, bing_submitted_at')
      .eq('id', draftId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!draft) return 'off';
    if (draft.bing_submitted_at) return 'already';
    const row = await readRow(draft.brand_id, db);
    if (!row) return 'off';
    let pageHost;
    try {
      pageHost = new URL(url).host.toLowerCase();
    } catch {
      return 'other_host';
    }
    if (siteUrlOf(pageHost) !== row.site_url) return 'other_host';
    const apiKey = openKey(draft.brand_id, row);
    if (!apiKey) return 'off';

    // Kept before the call: two reads of the same publish submit it once.
    const { data: mine, error: claimError } = await db
      .from('content_drafts')
      .update({ bing_submitted_at: now.toISOString() })
      .eq('id', draftId)
      .is('bing_submitted_at', null)
      .select('id');
    if (claimError) throw new Error(claimError.message);
    if (!mine?.length) return 'already';
    claimed = true;

    const keyRefused = async () => {
      await db
        .from('brand_bing_webmaster')
        .update({ key_refused_at: now.toISOString() })
        .eq('brand_id', draft.brand_id);
      return keep('refused');
    };

    const quota = await readQuota(apiKey, row.site_url, { fetch });
    if (!quota.ok) {
      if (quota.code === 'key') return keyRefused();
      if (quota.code === 'throttled') return keep('quota');
      if (quota.code === 'unreachable') return keep('failed');
      return keep('refused');
    }
    if (quota.quota.daily !== null && quota.quota.daily <= 0) return keep('quota');

    const sent = await bingCall('SubmitUrl', apiKey, {}, { siteUrl: row.site_url, url }, { fetch });
    if (sent.ok) return keep('submitted');
    logger.warn({ code: sent.code }, '[bing-webmaster] the submission was refused');
    if (sent.code === 'key') return keyRefused();
    if (sent.code === 'throttled') return keep('quota');
    if (sent.code === 'unreachable') return keep('failed');
    return keep('refused');
  } catch (err) {
    logger.warn(
      { code: err?.code ?? err?.name ?? 'error' },
      '[bing-webmaster] could not submit a page',
    );
    try {
      return await keep('failed');
    } catch {
      return 'failed';
    }
  }
}
