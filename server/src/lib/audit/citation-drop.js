/**
 * Citations that dropped after a page's text changed (#3534).
 *
 * Each completed audit keeps a hash of the page's main text
 * (`site_audits.google_eligibility.mainHash`, google-eligibility.js). Two
 * audits of the same page in a row with different hashes say the text changed
 * between them; we don't know the day, only that it was after the earlier
 * audit and by the later one. So the page's citations in the days before the
 * earlier audit are compared with as many days after the later one, from the
 * daily citation rollup (citation_url_daily). A drop past both thresholds is
 * shown on the later audit's report and on the lost-citations evidence (R02).
 *
 * Nothing is fetched: only stored audits and citations. A page audited fewer
 * than twice, or whose audits carry no hash, is skipped.
 */

import supabaseAdmin from '../../config/supabase.js';
import { chunkIds } from '../chunked-in.js';
import { pageKey } from './history.js';

const DAY_MS = 86_400_000;

/** Days compared on each side of the change. */
export const WINDOW_DAYS = 14;
/** The fewest full days after the change before a drop is judged. */
export const MIN_AFTER_DAYS = 7;
/** A drop counts when it is at least this share of the citations before… */
export const MIN_DROP_SHARE = 0.4;
/** …and at least this many citations. */
export const MIN_DROP = 5;
/** How far back a change is looked for on the lost-citations evidence. */
export const CHANGE_LOOKBACK_DAYS = 60;

/** 'YYYY-MM-DD' of a date or ISO string, in UTC. */
function dayOf(value) {
  return new Date(value).toISOString().slice(0, 10);
}

/** `day` plus `n` calendar days. */
function addDays(day, n) {
  return dayOf(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS);
}

/** The text hash a stored audit row carries, or null. */
export function mainHashOf(row) {
  const hash = row?.main_hash ?? row?.google_eligibility?.mainHash;
  return typeof hash === 'string' && hash ? hash : null;
}

/**
 * The newest change of one page's text: the latest two completed audits in a
 * row (skipping those without a hash) whose hashes differ.
 *
 * @param {Array<{ id: string, created_at: string, status?: string }>} auditsNewestFirst
 *   one page's audits, newest first, each with `main_hash` or `google_eligibility`
 * @returns {{ earlier: object, later: object } | null}
 */
export function latestContentChange(auditsNewestFirst) {
  const hashed = (auditsNewestFirst ?? []).filter(
    (row) => (row.status ?? 'completed') === 'completed' && mainHashOf(row),
  );
  for (let i = 0; i + 1 < hashed.length; i += 1) {
    if (mainHashOf(hashed[i]) !== mainHashOf(hashed[i + 1])) {
      return { later: hashed[i], earlier: hashed[i + 1] };
    }
  }
  return null;
}

/**
 * The days compared around a change: as many full days before the earlier
 * audit as have passed after the later one, at most WINDOW_DAYS. Null until
 * MIN_AFTER_DAYS full days have passed.
 */
export function citationWindows(change, now = new Date()) {
  const earlierDay = dayOf(change.earlier.created_at);
  const laterDay = dayOf(change.later.created_at);
  const yesterday = addDays(dayOf(now), -1);
  const afterFrom = addDays(laterDay, 1);
  const passed = Math.round((Date.parse(yesterday) - Date.parse(afterFrom)) / DAY_MS) + 1;
  const days = Math.min(WINDOW_DAYS, passed);
  if (days < MIN_AFTER_DAYS) return null;
  return {
    days,
    beforeFrom: addDays(earlierDay, -days),
    beforeTo: addDays(earlierDay, -1),
    afterFrom,
    afterTo: addDays(afterFrom, days - 1),
  };
}

/**
 * The citations before and after, when they dropped past both thresholds.
 *
 * @param {Map<string, number>} daily citations by 'YYYY-MM-DD'
 * @param {{ beforeFrom: string, beforeTo: string, afterFrom: string, afterTo: string }} windows
 * @returns {{ before: number, after: number } | null}
 */
export function citationDrop(daily, windows) {
  let before = 0;
  let after = 0;
  for (const [day, count] of daily ?? []) {
    if (day >= windows.beforeFrom && day <= windows.beforeTo) before += count;
    else if (day >= windows.afterFrom && day <= windows.afterTo) after += count;
  }
  const drop = before - after;
  if (drop < MIN_DROP || drop / before < MIN_DROP_SHARE) return null;
  return { before, after };
}

/**
 * The drop as the report and the evidence carry it, or null when the text
 * didn't change or the citations didn't drop.
 */
export function describeDrop(change, windows, drop) {
  if (!change || !windows || !drop) return null;
  return {
    changedAfter: change.earlier.created_at,
    changedBy: change.later.created_at,
    previousAuditId: change.earlier.id,
    auditId: change.later.id,
    days: windows.days,
    before: drop.before,
    after: drop.after,
  };
}

/** Escapes LIKE's wildcards. */
function likeLiteral(text) {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The brand's daily citations of each page, by its key (history.js pageKey),
 * over [from, to]. One read of the page's URL spellings per page, one of the
 * daily rollup for them all.
 *
 * @param {string} brandId
 * @param {string[]} urls the pages, any spelling
 * @returns {Promise<Map<string, Map<string, number>>>}
 */
export async function readPageDailyCitations(brandId, urls, from, to) {
  const byKey = new Map();
  const keyOfUrlId = new Map();
  for (const url of urls) {
    const page = pageKey(url);
    if (!page || byKey.has(page.key)) continue;
    byKey.set(page.key, new Map());
    const { data, error } = await supabaseAdmin
      .from('citation_urls')
      .select('id, url')
      .eq('domain', page.host)
      .ilike('url', `%${likeLiteral(page.key)}%`)
      .limit(200);
    if (error) throw new Error(`page citation urls read failed: ${error.message}`);
    for (const row of data ?? []) {
      if (pageKey(row.url)?.key === page.key) keyOfUrlId.set(row.id, page.key);
    }
  }
  for (const chunk of chunkIds([...keyOfUrlId.keys()])) {
    for (let start = 0; ; start += 1000) {
      const { data, error } = await supabaseAdmin
        .from('citation_url_daily')
        .select('day, url_id, citations')
        .eq('brand_id', brandId)
        .in('url_id', chunk)
        .gte('day', from)
        .lte('day', to)
        .order('day', { ascending: true })
        .range(start, start + 999);
      if (error) throw new Error(`page daily citations read failed: ${error.message}`);
      for (const row of data ?? []) {
        const daily = byKey.get(keyOfUrlId.get(row.url_id));
        if (daily) daily.set(row.day, (daily.get(row.day) ?? 0) + (Number(row.citations) || 0));
      }
      if ((data ?? []).length < 1000) break;
    }
  }
  return byKey;
}

/** The brand's completed audits since `since`, newest first, with their text hash. */
async function readHashedAudits(brandId, since) {
  const rows = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await supabaseAdmin
      .from('site_audits')
      .select('id, url, final_url, status, created_at, main_hash:google_eligibility->>mainHash')
      .eq('brand_id', brandId)
      .eq('status', 'completed')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(start, start + 999);
    if (error) throw new Error(`audit hashes read failed: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return rows;
}

/** An audit row's page key, by its final URL first, as the Pages list groups them. */
function auditPageKey(row) {
  return pageKey(row.final_url ?? row.url)?.key ?? null;
}

/**
 * For each page, the newest change of its text in the last
 * CHANGE_LOOKBACK_DAYS that its citations dropped after, by page key.
 * Best-effort callers catch the throw.
 *
 * @param {string} brandId
 * @param {string[]} urls the brand's pages, any spelling
 * @returns {Promise<Map<string, ReturnType<typeof describeDrop>>>}
 */
export async function pageCitationDrops(brandId, urls, { now = new Date() } = {}) {
  const found = new Map();
  const wanted = new Set(urls.map((url) => pageKey(url)?.key).filter(Boolean));
  if (wanted.size === 0) return found;

  // An earlier audit can sit before the lookback: the window before it is read too.
  const since = new Date(now.getTime() - (CHANGE_LOOKBACK_DAYS + 90) * DAY_MS).toISOString();
  const audits = await readHashedAudits(brandId, since);
  const byPage = new Map();
  for (const row of audits) {
    const key = auditPageKey(row);
    if (!key || !wanted.has(key)) continue;
    const list = byPage.get(key);
    if (list) list.push(row);
    else byPage.set(key, [row]);
  }

  const lookback = now.getTime() - CHANGE_LOOKBACK_DAYS * DAY_MS;
  const changes = new Map();
  for (const [key, rows] of byPage) {
    const change = latestContentChange(rows);
    if (!change || Date.parse(change.later.created_at) < lookback) continue;
    const windows = citationWindows(change, now);
    if (windows) changes.set(key, { change, windows, url: rows[0].final_url ?? rows[0].url });
  }
  if (changes.size === 0) return found;

  const all = [...changes.values()];
  const from = all.map((c) => c.windows.beforeFrom).sort()[0];
  const to = all
    .map((c) => c.windows.afterTo)
    .sort()
    .at(-1);
  const daily = await readPageDailyCitations(
    brandId,
    all.map((c) => c.url),
    from,
    to,
  );
  for (const [key, { change, windows }] of changes) {
    const drop = describeDrop(change, windows, citationDrop(daily.get(key), windows));
    if (drop) found.set(key, drop);
  }
  return found;
}

/**
 * The drop one audit's report shows: when its page's text differs from the
 * page's previous hashed audit and the citations dropped after. Null otherwise.
 *
 * @param {object} audit the site_audits row (with google_eligibility)
 * @param {object|null} previous the page's previous completed audit row, with google_eligibility
 */
export async function auditCitationDrop(audit, previous, { now = new Date() } = {}) {
  if (!previous) return null;
  const change = latestContentChange([audit, previous]);
  if (!change || change.later.id !== audit.id) return null;
  const windows = citationWindows(change, now);
  if (!windows) return null;
  const url = audit.final_url ?? audit.url;
  const key = pageKey(url)?.key;
  if (!key) return null;
  const daily = await readPageDailyCitations(
    audit.brand_id,
    [url],
    windows.beforeFrom,
    windows.afterTo,
  );
  return describeDrop(change, windows, citationDrop(daily.get(key), windows));
}
