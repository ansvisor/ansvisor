/**
 * Site page inventory (#857, Phase 2): the pages a brand's site has, so a
 * content opportunity can tell "update the page you have" from "write a new
 * one".
 *
 * The site is not crawled. Pages come from three lists the brand already
 * publishes or we already hold:
 *
 * - the sitemap (robots.txt `Sitemap:` lines, else /sitemap.xml),
 * - the landing pages GA reports traffic for,
 * - the brand's own pages AI answers cite.
 *
 * Up to 500 are kept, pages with AI citations and traffic first. Every
 * address the sitemap lists, up to 5,000, is kept besides in
 * site_sitemap_urls (00581), unread: similar pages and category pages are
 * matched on them too (sitemapPages). For each,
 * only the title, meta description and first heading are read, and a page is
 * re-read every 30 days. Pages, robots.txt and the sitemaps are asked for
 * directly, through safe-fetch: a brand's domain and the addresses its files
 * list are a person's to set, so only public addresses are read, each
 * redirect checked again. Only a page that answers with a block (403, 429, a
 * bot challenge) goes through Scrape.do, unrendered, so most sites cost no
 * credits at all.
 */

import { gunzipSync } from 'node:zlib';
import supabaseAdmin from '../config/supabase.js';
import { fetchViaScrapeDo, proxyFetcherConfigured } from './audit/fetcher.js';
import { isExcludedPath } from './page-paths.js';
import { logger } from './logger.js';
import { PageFetchError, fetchPage } from './safe-fetch.js';
import { decode, parseSitemap, robotsSitemaps } from './sitemap-xml.js';

// Still the page inventory's own exports: its tests read them here.
export { parseSitemap, robotsSitemaps };

export const MAX_PAGES = 500;
const REFRESH_DAYS = 30;
const WINDOW_DAYS = 30;
export const MAX_SITEMAP_URLS = 5000;
/** Rows written or read in one request: PostgREST answers 1,000 rows at most. */
const BATCH = 1000;
const MAX_CHILD_SITEMAPS = 20;
const FETCH_TIMEOUT_MS = 10_000;
const CONCURRENCY = 5;
const FIELD_MAX = 300;
/** The most of a robots.txt read (RFC 9309 asks crawlers to read 500 KiB). */
const ROBOTS_MAX_BYTES = 512 * 1024;
/** The most of a sitemap read: its start lists more pages than MAX_SITEMAP_URLS. */
const SITEMAP_MAX_BYTES = 10 * 1024 * 1024;
/** A gzipped sitemap, at most, and what it may open to (the sitemap protocol's 50 MB). */
const SITEMAP_GZ_MAX_BYTES = 10 * 1024 * 1024;
const SITEMAP_OPENED_MAX_BYTES = 50 * 1024 * 1024;
const SITEMAP_ACCEPT = 'application/xml,text/xml;q=0.9,*/*;q=0.8';
const ANY_TYPE = /(?:)/;

const NON_HTML =
  /\.(pdf|jpe?g|png|gif|webp|svg|ico|mp4|mp3|zip|gz|xml|txt|json|css|js|docx?|xlsx?|pptx?)$/i;

// ─── Pure helpers ────────────────────────────────────────────────────────────

const bareHost = (host) => host.toLowerCase().replace(/^www\./, '');

/**
 * A page URL in one canonical form — https, no www., no query or fragment,
 * no trailing slash except the root — or null when it is not a page of this site worth
 * listing: another host, a file, or a checkout/legal/careers path.
 * Subdomains of the brand's domain count as its site.
 */
export function normalizePageUrl(raw, domain) {
  let url;
  try {
    url = new URL(String(raw).trim(), `https://${domain}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = bareHost(url.hostname);
  const site = bareHost(domain);
  if (host !== site && !host.endsWith(`.${site}`)) return null;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (NON_HTML.test(path) || isExcludedPath(path)) return null;
  // www. is dropped so the same page listed both ways is one entry; reading
  // it follows the site's redirect.
  return `https://${host}${path === '/' ? '' : path}`;
}

const clip = (s) => (s ? decode(s.replace(/<[^>]+>/g, ' ')).slice(0, FIELD_MAX) || null : null);

/** The title, meta description and first h1 of an HTML page. */
export function parseHead(html) {
  const text = String(html);
  const meta = (attr, value) => {
    const re = new RegExp(`<meta[^>]*${attr}\\s*=\\s*["']${value}["'][^>]*>`, 'i');
    const el = text.match(re)?.[0];
    return (
      el
        ?.match(/content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i)
        ?.slice(1)
        .find(Boolean) ?? null
    );
  };
  return {
    title: clip(text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? null),
    description: clip(meta('name', 'description') ?? meta('property', 'og:description')),
    h1: clip(text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? null),
  };
}

/** Whether a direct request was turned away by a bot wall, so Scrape.do should try. */
export function looksBlocked(status, html) {
  if ([401, 403, 429, 503].includes(status)) return true;
  return /cf-challenge|just a moment\.\.\.|captcha|access denied/i.test(
    String(html).slice(0, 5000),
  );
}

/**
 * The pages to keep: merged from the three sources, pages with AI citations
 * first, then traffic, then sitemap order.
 *
 * @param {{ sitemap: {loc: string, lastmod: string|null}[], ga: [string, number][], citations: {url: string, cur_citations: number}[] }} sources
 */
export function selectPages({ sitemap, ga, citations }, domain, limit = MAX_PAGES) {
  const pages = new Map();
  const add = (raw, source, fields = {}) => {
    const url = normalizePageUrl(raw, domain);
    if (!url) return;
    const page = pages.get(url) || {
      url,
      sources: [],
      lastmod: null,
      ga_sessions: 0,
      ai_citations: 0,
      order: pages.size,
    };
    if (!page.sources.includes(source)) page.sources.push(source);
    if (fields.lastmod && !page.lastmod) page.lastmod = fields.lastmod;
    page.ga_sessions += fields.ga_sessions || 0;
    page.ai_citations += fields.ai_citations || 0;
    pages.set(url, page);
  };

  for (const c of citations) add(c.url, 'citation', { ai_citations: Number(c.cur_citations) || 0 });
  for (const [path, sessions] of ga) add(path, 'ga', { ga_sessions: Number(sessions) || 0 });
  for (const u of sitemap) {
    const lastmod =
      u.lastmod && !Number.isNaN(Date.parse(u.lastmod)) ? new Date(u.lastmod).toISOString() : null;
    add(u.loc, 'sitemap', { lastmod });
  }

  return [...pages.values()]
    .sort(
      (a, b) =>
        b.ai_citations - a.ai_citations || b.ga_sessions - a.ga_sessions || a.order - b.order,
    )
    .slice(0, limit)
    .map(({ order: _order, ...page }) => page);
}

/**
 * The sitemap's pages as site_sitemap_urls keeps them: in site_pages'
 * canonical form, each once, with its lastmod, at most MAX_SITEMAP_URLS.
 *
 * @param {{loc: string, lastmod: string|null}[]} sitemap
 */
export function sitemapRows(sitemap, domain) {
  const rows = new Map();
  for (const u of sitemap) {
    const url = normalizePageUrl(u.loc, domain);
    if (!url || rows.has(url)) continue;
    const lastmod =
      u.lastmod && !Number.isNaN(Date.parse(u.lastmod)) ? new Date(u.lastmod).toISOString() : null;
    rows.set(url, { url, lastmod });
    if (rows.size >= MAX_SITEMAP_URLS) break;
  }
  return [...rows.values()];
}

/**
 * The brand's sitemap pages that aren't in site_pages, in its page shape:
 * an address and nothing read, so they are matched on their address alone
 * (page-matching.js, category-pages.js). A page site_pages has is left out
 * however its read went: one that answered 404 stays out.
 *
 * @param {string} brandId
 */
export async function sitemapPages(brandId, { db = supabaseAdmin } = {}) {
  const listed = await db.from('site_pages').select('url').eq('brand_id', brandId);
  if (listed.error) throw new Error(`site pages read: ${listed.error.message}`);
  const skip = new Set((listed.data ?? []).map((p) => p.url));
  const pages = [];
  for (let from = 0; from < MAX_SITEMAP_URLS; from += BATCH) {
    const { data, error } = await db
      .from('site_sitemap_urls')
      .select('url, lastmod')
      .eq('brand_id', brandId)
      .order('url')
      .range(from, from + BATCH - 1);
    if (error) throw new Error(`sitemap urls read: ${error.message}`);
    for (const row of data ?? []) {
      if (skip.has(row.url)) continue;
      pages.push({
        url: row.url,
        title: null,
        h1: null,
        description: null,
        lastmod: row.lastmod,
        ai_citations: 0,
        ga_sessions: 0,
      });
    }
    if ((data ?? []).length < BATCH) break;
  }
  return pages;
}

/**
 * Keeps the sitemap's addresses (site_sitemap_urls): writes this read's and
 * drops the ones it no longer lists. A sitemap that couldn't be read leaves
 * the last list as it was.
 */
async function writeSitemapUrls(brandId, rows, stamp) {
  if (!rows.length) return;
  for (let i = 0; i < rows.length; i += BATCH) {
    const { error } = await supabaseAdmin.from('site_sitemap_urls').upsert(
      rows.slice(i, i + BATCH).map((r) => ({ brand_id: brandId, ...r, updated_at: stamp })),
      { onConflict: 'brand_id,url' },
    );
    if (error) throw new Error(error.message);
  }
  const { error } = await supabaseAdmin
    .from('site_sitemap_urls')
    .delete()
    .eq('brand_id', brandId)
    .lt('updated_at', stamp);
  if (error) throw new Error(error.message);
}

// ─── Fetching ────────────────────────────────────────────────────────────────

/** How each kind of file is read: its types, its size limit, and whether as text. */
const READS = {
  // A page's head is all that's read of it: its start is enough.
  page: { truncate: true },
  robots: { types: ANY_TYPE, accept: 'text/plain', maxBytes: ROBOTS_MAX_BYTES, truncate: true },
  sitemap: {
    types: ANY_TYPE,
    accept: SITEMAP_ACCEPT,
    maxBytes: SITEMAP_MAX_BYTES,
    truncate: true,
  },
  // Whole or not at all: a gzipped file cut short doesn't open.
  'sitemap-gz': {
    types: ANY_TYPE,
    accept: SITEMAP_ACCEPT,
    maxBytes: SITEMAP_GZ_MAX_BYTES,
    raw: true,
  },
};

/**
 * One direct read, through safe-fetch: public addresses only, checked again
 * on every redirect, on the standard web ports, with a time and a size limit.
 * Its status and body; or not ok, with an error answer's status, so a bot
 * wall is still told from a miss (looksBlocked), else 0 (no answer, too slow,
 * an address that isn't public, not a web page).
 *
 * @param {string} url
 * @param {{ kind?: keyof typeof READS, lookup?: Function, ports?: string[] }} [opts]
 *   `kind` the file read (READS); `lookup` and `ports` reach a local server
 *   in tests, as safe-fetch's.
 * @returns {Promise<{ ok: boolean, status: number, body: string|Buffer }>} body:
 *   a 'sitemap-gz' read's bytes, else text ('' when not ok)
 */
export async function fetchDirect(url, { kind = 'page', lookup, ports } = {}) {
  try {
    const res = await fetchPage(url, {
      timeoutMs: FETCH_TIMEOUT_MS,
      ...READS[kind],
      lookup,
      ports,
    });
    return { ok: true, status: res.status, body: res.body ?? res.html };
  } catch (err) {
    const status = err instanceof PageFetchError && err.code === 'http_error' ? err.status : 0;
    return { ok: false, status: status ?? 0, body: '' };
  }
}

/**
 * A sitemap's XML, or null when it can't be read. A .gz one is opened here,
 * unless its server already sent it opened (Content-Encoding: gzip).
 *
 * @param {string} url
 * @param {{ lookup?: Function, ports?: string[] }} [opts] as fetchDirect's
 */
export async function fetchSitemap(url, opts = {}) {
  let gz;
  try {
    gz = /\.gz$/i.test(new URL(url).pathname);
  } catch {
    return null;
  }
  const res = await fetchDirect(url, { ...opts, kind: gz ? 'sitemap-gz' : 'sitemap' });
  if (!res.ok) return null;
  if (!gz) return res.body;
  const bytes = res.body;
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.toString('utf8');
  try {
    return gunzipSync(bytes, { maxOutputLength: SITEMAP_OPENED_MAX_BYTES }).toString('utf8');
  } catch {
    return null;
  }
}

/** Page entries from the site's sitemaps, following one level of sitemap index. */
async function readSitemaps(domain) {
  const robots = await fetchDirect(`https://${domain}/robots.txt`, { kind: 'robots' });
  let queue = robots.ok ? robotsSitemaps(robots.body) : [];
  if (!queue.length)
    queue = [`https://${domain}/sitemap.xml`, `https://${domain}/sitemap_index.xml`];

  const urls = [];
  const seen = new Set();
  let children = 0;
  while (queue.length && urls.length < MAX_SITEMAP_URLS) {
    const next = queue.shift();
    if (seen.has(next)) continue;
    seen.add(next);
    const xml = await fetchSitemap(next);
    if (!xml) continue;
    const parsed = parseSitemap(xml);
    urls.push(...parsed.urls);
    for (const child of parsed.sitemaps) {
      if (children >= MAX_CHILD_SITEMAPS) break;
      children += 1;
      queue.push(child);
    }
  }
  return urls.slice(0, MAX_SITEMAP_URLS);
}

/** Read one page's head: directly, then through Scrape.do if the direct request was blocked. */
async function readPage(url) {
  const direct = await fetchDirect(url);
  if (direct.ok) return { status: direct.status, via: 'direct', head: parseHead(direct.body) };
  if (!looksBlocked(direct.status, direct.body) || !proxyFetcherConfigured()) {
    return { status: direct.status, via: 'direct', head: null };
  }
  const proxied = await fetchViaScrapeDo(url, { render: false });
  return {
    status: proxied.status,
    via: 'scrapedo',
    head: proxied.ok ? parseHead(proxied.html) : null,
  };
}

// ─── Refresh ─────────────────────────────────────────────────────────────────

/**
 * Brings a brand's page inventory up to date: re-selects the 500 pages and
 * reads the ones never read or read more than 30 days ago.
 */
export async function refreshSitePages(brandId) {
  const { data: domains } = await supabaseAdmin
    .from('brand_domains')
    .select('domain, is_primary')
    .eq('brand_id', brandId);
  const primary = (domains || []).find((d) => d.is_primary) || domains?.[0];
  if (!primary) return;
  const domain = bareHost(primary.domain.replace(/^https?:\/\//, '').split('/')[0]);

  const now = Date.now();
  const since = new Date(now - WINDOW_DAYS * 86_400_000);
  const [sitemap, gaRes, citeRes, existingRes] = await Promise.all([
    readSitemaps(domain),
    supabaseAdmin.rpc('brand_landing_page_sessions', {
      p_brand_id: brandId,
      p_since: since.toISOString().slice(0, 10),
    }),
    supabaseAdmin.rpc('ae_owned_citations', {
      p_brand_id: brandId,
      p_cur_from: since.toISOString(),
      p_prev_from: since.toISOString(),
    }),
    supabaseAdmin.from('site_pages').select('id, url, fetched_at').eq('brand_id', brandId),
  ]);
  for (const r of [gaRes, citeRes, existingRes]) if (r.error) throw new Error(r.error.message);

  const selected = selectPages(
    { sitemap, ga: gaRes.data || [], citations: citeRes.data || [] },
    domain,
  );
  const existing = new Map((existingRes.data || []).map((p) => [p.url, p]));
  const keep = new Set(selected.map((p) => p.url));

  const dropped = [...existing.values()].filter((p) => !keep.has(p.url)).map((p) => p.id);
  if (dropped.length) {
    const { error } = await supabaseAdmin.from('site_pages').delete().in('id', dropped);
    if (error) throw new Error(error.message);
  }
  const stamp = new Date(now).toISOString();
  const sitemapUrls = sitemapRows(sitemap, domain);
  await writeSitemapUrls(brandId, sitemapUrls, stamp);
  if (selected.length) {
    const { error } = await supabaseAdmin.from('site_pages').upsert(
      selected.map((p) => ({ brand_id: brandId, ...p, updated_at: stamp })),
      { onConflict: 'brand_id,url' },
    );
    if (error) throw new Error(error.message);
  }

  const stale = selected.filter((p) => {
    const fetchedAt = existing.get(p.url)?.fetched_at;
    return !fetchedAt || now - Date.parse(fetchedAt) > REFRESH_DAYS * 86_400_000;
  });
  const counts = { direct: 0, scrapedo: 0, failed: 0 };
  for (let i = 0; i < stale.length; i += CONCURRENCY) {
    await Promise.all(
      stale.slice(i, i + CONCURRENCY).map(async (p) => {
        const read = await readPage(p.url);
        if (read.head) counts[read.via] += 1;
        else counts.failed += 1;
        const { error } = await supabaseAdmin
          .from('site_pages')
          .update({
            ...(read.head || {}),
            fetch_status: read.status,
            fetched_via: read.via,
            fetched_at: new Date().toISOString(),
          })
          .eq('brand_id', brandId)
          .eq('url', p.url);
        if (error) logger.error({ err: error, brandId, url: p.url }, '[site-pages] write failed');
      }),
    );
  }

  logger.info(
    {
      brandId,
      domain,
      sitemapUrls: sitemap.length,
      sitemapKept: sitemapUrls.length,
      pages: selected.length,
      dropped: dropped.length,
      read: stale.length,
      ...counts,
    },
    '[site-pages] refreshed',
  );
}
