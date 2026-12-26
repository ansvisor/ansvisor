/**
 * A site's own files, read once per audit run: robots.txt, llms.txt and the
 * sitemap. A run that audits several pages of one site (a bulk Re-audit, an
 * auto-audit run) asks each site for them once, and every page of the run
 * reads the same answer; a single audit is a run of one.
 *
 * - robots.txt and llms.txt are read as the audit always read them
 *   (fetcher.js fetchText), so every signal that reads them scores the same.
 * - The sitemap is read for Google's date check (google-eligibility.js) and
 *   the agent readiness level (agent-readiness.js):
 *   the robots.txt `Sitemap:` lines on the site's own host, else
 *   /sitemap.xml, following an index's children, at most
 *   SITEMAPS.maxFiles files and SITEMAPS.budgetMs in all. Read with the
 *   free reader (safe-fetch: public addresses only), never Scrape.do. A
 *   gzipped sitemap isn't read. Each page's <lastmod> is kept by its
 *   address as canonical.js keys it (www, a trailing slash aside).
 */

import { fetchText } from './fetcher.js';
import { canonicalKey } from './canonical.js';
import { fetchPage } from '../safe-fetch.js';
import { parseSitemap, robotsSitemaps } from '../sitemap-xml.js';

export const SITEMAPS = Object.freeze({
  /** Sitemap files read for one site: the first, and an index's children. */
  maxFiles: 10,
  /** Pages kept from them. */
  maxUrls: 50_000,
  /** Bytes of one file read. */
  maxBytes: 5 * 1024 * 1024,
  /** One file's time limit, and the whole read's. */
  timeoutMs: 8_000,
  budgetMs: 15_000,
});

const hostOf = (address) => {
  try {
    return new URL(address).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
};

/**
 * The site's sitemap pages, `{ read: true, lastmod: Map<key, string|null> }`,
 * or `{ read: false }` when no sitemap could be read. `complete` says every
 * file was read whole, so a page not in it isn't listed; `missing`, that the
 * site has none (each address asked answered 404 or 410). Never throws.
 *
 * @param {string} origin - scheme and host
 * @param {string|null} robotsTxt
 */
export async function readSitemap(
  origin,
  robotsTxt,
  { fetchImpl = fetchPage, now = Date.now } = {},
) {
  const host = hostOf(origin);
  const declared = robotsSitemaps(robotsTxt ?? '').filter((url) => hostOf(url) === host);
  const queue = declared.length ? declared : [`${origin}/sitemap.xml`];
  const deadline = now() + SITEMAPS.budgetMs;
  const lastmod = new Map();
  const seen = new Set();
  let read = false;
  let complete = true;
  let missing = true;
  while (queue.length && seen.size < SITEMAPS.maxFiles && lastmod.size < SITEMAPS.maxUrls) {
    const next = queue.shift();
    if (seen.has(next)) continue;
    if (/\.gz$/i.test(next) || hostOf(next) !== host) {
      complete = false;
      missing = false;
      continue;
    }
    const timeoutMs = Math.min(SITEMAPS.timeoutMs, deadline - now());
    if (timeoutMs <= 0) {
      complete = false;
      missing = false;
      break;
    }
    seen.add(next);
    let xml;
    try {
      ({ html: xml } = await fetchImpl(next, {
        timeoutMs,
        maxBytes: SITEMAPS.maxBytes,
        truncate: true,
        types: /xml|text\/plain/i,
        accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5',
      }));
    } catch (err) {
      complete = false;
      if (err?.status !== 404 && err?.status !== 410) missing = false;
      continue;
    }
    missing = false;
    if ((xml?.length ?? 0) >= SITEMAPS.maxBytes) complete = false;
    const parsed = parseSitemap(xml ?? '');
    if (parsed.urls.length || parsed.sitemaps.length) read = true;
    for (const entry of parsed.urls) {
      const key = canonicalKey(entry.loc);
      if (key && !lastmod.has(key)) lastmod.set(key, entry.lastmod ?? null);
      if (lastmod.size >= SITEMAPS.maxUrls) break;
    }
    queue.push(...parsed.sitemaps);
  }
  if (queue.length || lastmod.size >= SITEMAPS.maxUrls) complete = false;
  return read ? { read: true, complete, lastmod } : { read: false, missing };
}

/**
 * The files of the sites one run audits, each read once (memoized by
 * origin, the promise itself, so pages audited at the same time share it).
 */
export function createSiteFiles({ fetchTextImpl = fetchText, fetchImpl = fetchPage } = {}) {
  const robots = new Map();
  const llms = new Map();
  const sitemaps = new Map();
  const once = (cache, key, read) => {
    if (!cache.has(key)) cache.set(key, read());
    return cache.get(key);
  };
  const sitemapOf = (origin, robotsTxt) =>
    once(sitemaps, origin, () =>
      readSitemap(origin, robotsTxt, { fetchImpl }).catch(() => ({ read: false })),
    );
  return {
    /** The site's robots.txt, or null. */
    robotsTxt: (origin) => once(robots, origin, () => fetchTextImpl(`${origin}/robots.txt`)),
    /** The site's llms.txt, or null. */
    llmsTxt: (origin) => once(llms, origin, () => fetchTextImpl(`${origin}/llms.txt`)),
    /**
     * The page in the site's sitemap: `{ listed: true, lastmod }`, `{ listed:
     * false }` when the sitemap was read and doesn't list it, null when no
     * sitemap could be read. Never throws.
     */
    async sitemapEntry(origin, robotsTxt, pageUrl) {
      const sitemap = await sitemapOf(origin, robotsTxt);
      if (!sitemap.read) return null;
      const key = canonicalKey(pageUrl);
      if (!key || !sitemap.lastmod.has(key)) return { listed: false };
      return { listed: true, lastmod: sitemap.lastmod.get(key) };
    },
    /**
     * How the site's sitemap read went (agent-readiness.js): 'read' whole,
     * 'partial', 'missing' (the site has none) or 'unknown'. Never throws.
     */
    async sitemapState(origin, robotsTxt) {
      const sitemap = await sitemapOf(origin, robotsTxt);
      if (sitemap.read) return sitemap.complete ? 'read' : 'partial';
      return sitemap.missing ? 'missing' : 'unknown';
    },
  };
}
