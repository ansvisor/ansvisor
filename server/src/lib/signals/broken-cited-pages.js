/**
 * Broken cited pages from the site reads we already keep (#3523).
 *
 * A page on the brand's site that AI answers cite, which answered 404 or 410
 * the last time the page inventory read it (site_pages.fetch_status, re-read
 * every 30 days). Until now only the AI traffic snippet found these, from
 * the visitors who landed on them, so a brand without the snippet never
 * heard. Nothing is fetched here: a page with no stored status is skipped.
 *
 * Each broken page gets the live page to redirect it to, picked as the
 * snippet's broken-links read picks it (ai_traffic_broken_links, AT-012): a
 * page whose path shares at least half its words, else the closest parent
 * page, else the home page. Pure.
 */

/** The statuses that say the page is gone. */
export const GONE_STATUSES = [404, 410];
/** Words two paths share, over the words either has, for a "similar" page. */
const SIMILAR_OVERLAP = 0.5;

/**
 * A URL or path as the page it names, like normalize_page_path: no host,
 * query, fragment or trailing slash, escapes decoded where possible; '/' for
 * the home page.
 */
export function pagePath(url) {
  let path = String(url ?? '')
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '')
    .split('?')[0]
    .split('#')[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // Kept as it is, like url_decode_safe.
  }
  return path.replace(/\/+$/, '') || '/';
}

/** A path's words, as the SQL splits them: alphanumeric runs of 2+, a plural 's' dropped. */
function pathWords(key) {
  return new Set(
    key
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 2)
      .map((w) => w.replace(/^(.{3,})s$/u, '$1')),
  );
}

/**
 * The live page to send a broken one to, and why: 'similar', 'parent' or
 * 'home'. None for the home page itself.
 *
 * @param {string} path the broken page's path
 * @param {Array<{ path: string, weight?: number }>} live working pages
 * @returns {{ target: string, reason: 'similar' | 'parent' | 'home' } | null}
 */
export function suggestRedirect(path, live) {
  const key = path.toLowerCase();
  if (key === '/') return null;
  const words = pathWords(key);
  let best = null;
  for (const page of live) {
    const candidate = page.path.toLowerCase();
    if (candidate === key) continue;
    const theirs = pathWords(candidate);
    let shared = 0;
    for (const w of theirs) if (words.has(w)) shared += 1;
    if (shared === 0) continue;
    const overlap = shared / (words.size + theirs.size - shared);
    if (overlap < SIMILAR_OVERLAP) continue;
    const weight = page.weight ?? 0;
    // Most overlap, then most visited, then the shortest path, then by name.
    const better =
      !best ||
      overlap > best.overlap ||
      (overlap === best.overlap &&
        (weight > best.weight ||
          (weight === best.weight &&
            (page.path.length < best.path.length ||
              (page.path.length === best.path.length && page.path < best.path)))));
    if (better) best = { path: page.path, overlap, weight };
  }
  if (best) return { target: best.path, reason: 'similar' };

  let parent = null;
  for (const page of live) {
    const candidate = page.path.toLowerCase();
    if (candidate === '/' || !key.startsWith(`${candidate}/`)) continue;
    if (!parent || candidate.length > parent.toLowerCase().length) parent = page.path;
  }
  if (parent) return { target: parent, reason: 'parent' };
  return { target: '/', reason: 'home' };
}

/**
 * The brand's cited pages its last read found gone, each with its redirect.
 *
 * @param {Array<{ url: string, fetch_status: number | null, ai_citations: number }>} pages
 *   the cited site_pages rows (any status)
 * @param {Array<{ url: string, weight?: number }>} live pages that answered 2xx, and the sitemap's
 * @returns {Array<{ page: string, status: number, citations: number, target: string | null }>}
 */
export function brokenFromSiteReads(pages, live) {
  const broken = pages.filter((p) => GONE_STATUSES.includes(Number(p.fetch_status)));
  if (broken.length === 0) return [];
  const goneKeys = new Set(broken.map((p) => pagePath(p.url).toLowerCase()));
  // One entry a page, the most visited; never a page that is itself gone.
  const byKey = new Map();
  for (const l of live) {
    const path = pagePath(l.url);
    const key = path.toLowerCase();
    if (goneKeys.has(key)) continue;
    const weight = Number(l.weight) || 0;
    if (!byKey.has(key) || byKey.get(key).weight < weight) byKey.set(key, { path, weight });
  }
  const candidates = [...byKey.values()];
  return broken
    .map((p) => {
      const page = pagePath(p.url);
      return {
        page,
        status: Number(p.fetch_status),
        citations: Number(p.ai_citations) || 0,
        target: suggestRedirect(page, candidates)?.target ?? null,
      };
    })
    .sort((a, b) => b.citations - a.citations || a.page.localeCompare(b.page));
}
