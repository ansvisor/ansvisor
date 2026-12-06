/**
 * Build the evaluation context every signal reads from. One fetch of the
 * target page (via Scrape.do) plus the public robots.txt / llms.txt, parsed
 * once into a shared cheerio document and an extracted plain-text body.
 *
 * Signals MUST treat `$` as read-only — text extraction runs on a separate
 * parse so removing <script>/<style> doesn't strip the JSON-LD blocks that
 * structural signals need.
 */

import * as cheerio from 'cheerio';
import { fetchViaScrapeDo } from './fetcher.js';
import { probeBotAccess } from './bot-access.js';
import { createSiteFiles } from './site-files.js';
import { canonicalHref, probeAuditCanonical } from './canonical.js';
import { canonicalAuditUrl } from './audit-address.js';

/**
 * Normalize user-supplied input into an absolute http(s) URL.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw Object.assign(new Error('A URL is required'), { status: 400 });
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error('bad protocol');
    }
    return u.toString();
  } catch {
    throw Object.assign(new Error(`Invalid URL: ${raw}`), { status: 400 });
  }
}

/**
 * @typedef {Object} AuditContext
 * @property {string} url            normalized, fetched URL
 * @property {string} origin         scheme + host
 * @property {string} protocol       'https' | 'http'
 * @property {number} statusCode     Scrape.do response status
 * @property {string} html           raw page HTML
 * @property {number} htmlBytes      HTML size in bytes
 * @property {import('cheerio').CheerioAPI} $  parsed DOM (read-only)
 * @property {string} text           extracted body text (scripts/styles stripped)
 * @property {number} wordCount      word count of `text`
 * @property {string|null} robotsTxt
 * @property {string|null} llmsTxt
 * @property {string|null} query     optional target buyer query (later phases)
 * @property {Awaited<ReturnType<typeof probeBotAccess>>} [botAccess]
 *   the live AI-bot access test (SA-008); absent for a page not fetched
 * @property {{ html: string, from: string } | null} [rawPage]
 *   the page's HTML as the first AI bot let in got it, before JavaScript
 *   (SA-009); `html` above is the page as a browser renders it
 * @property {Awaited<ReturnType<typeof probeAuditCanonical>>} [canonicalTarget]
 *   where the page's canonical tag points, read once when it isn't the page
 *   (AC plan P-11, canonical.js); absent for a page not fetched
 * @property {Awaited<ReturnType<typeof import('./bot-access.js').probeGooglebot>> | null} [googlebot]
 *   the page asked as Googlebot, for Google's eligibility checks
 *   (google-eligibility.js); absent for a page not fetched
 * @property {{ listed: boolean, lastmod?: string|null } | null} [sitemapEntry]
 *   the page in its site's sitemap (site-files.js), null when none could be
 *   read; absent for a page not fetched
 */

/**
 * @param {string} rawUrl
 * @param {{ query?: string|null, siteFiles?: ReturnType<typeof createSiteFiles> }} [opts]
 *   `siteFiles`: the run's site files (site-files.js), so the pages of one
 *   run read each site's robots.txt, llms.txt and sitemap once
 * @returns {Promise<AuditContext>}
 */
export async function buildAuditContext(
  rawUrl,
  { query = null, siteFiles = createSiteFiles() } = {},
) {
  const fetched = normalizeUrl(rawUrl);

  const page = await fetchViaScrapeDo(fetched, { render: true });
  if (page.error === 'too_deep') {
    throw Object.assign(new Error('The page nests its elements too deeply to read'), {
      status: 422,
    });
  }
  if (!page.ok || !page.html) {
    throw Object.assign(new Error(`Failed to fetch page (status ${page.status})`), { status: 502 });
  }

  const first = auditContextOf({
    url: fetched,
    statusCode: page.status,
    html: page.html,
    robotsTxt: null,
    llmsTxt: null,
    query,
  });
  // The page's own address, as its canonical tag gives it (www or not): the
  // audit is of that page, so the files, the bot test and the canonical read
  // go to it, not to the address that redirected, and it is the address stored
  // and shown (final_url).
  const url = canonicalAuditUrl(fetched, canonicalHref(first.$));
  const u = new URL(url);
  const origin = `${u.protocol}//${u.host}`;
  const read =
    url === fetched ? first : { ...first, url, origin, protocol: u.protocol.slice(0, -1) };
  // The live bot test (SA-008) asks the page itself, Googlebot last, alongside
  // the two files; the canonical tag's target is read once (AC plan P-11),
  // and the page looked up in its site's sitemap, read once a run.
  const robotsRead = siteFiles.robotsTxt(origin);
  const [robotsTxt, llmsTxt, botAccess, canonicalTarget, sitemapEntry] = await Promise.all([
    robotsRead,
    siteFiles.llmsTxt(origin),
    probeBotAccess(url, { googlebot: true }).catch(() => null),
    probeAuditCanonical(url, canonicalHref(read.$)).catch(() => null),
    robotsRead.then((robots) => siteFiles.sitemapEntry(origin, robots, url)).catch(() => null),
  ]);

  // The HTML the first AI bot let in got, before any JavaScript ran, for the
  // no-JS check (SA-009); the bot check keeps the answers, and Google's
  // eligibility checks Googlebot's.
  const { page: rawPage = null, googlebot = null, ...access } = botAccess ?? {};
  return {
    ...read,
    robotsTxt,
    llmsTxt,
    botAccess: botAccess ? access : null,
    rawPage,
    canonicalTarget,
    googlebot,
    sitemapEntry,
  };
}

/**
 * The context of a page already read: its HTML parsed once, its text
 * extracted. Pure, so a page that isn't fetched (the demo brand's, lib/demo)
 * is read exactly as a fetched one.
 *
 * @param {{ url: string, statusCode: number, html: string, robotsTxt: string|null,
 *   llmsTxt: string|null, query?: string|null, now?: number }} page
 * @returns {AuditContext}
 */
export function auditContextOf({
  url,
  statusCode,
  html,
  robotsTxt,
  llmsTxt,
  query = null,
  now = Date.now(),
}) {
  const u = new URL(url);
  const $ = cheerio.load(html);

  // Plain-text extraction on a throwaway parse so the shared `$` keeps its
  // <script type="application/ld+json"> blocks intact for structural signals.
  const $text = cheerio.load(html);
  $text('script, style, noscript, template, svg').remove();
  const text = $text('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = text ? text.split(/\s+/).length : 0;

  return {
    url,
    origin: `${u.protocol}//${u.host}`,
    protocol: u.protocol.replace(':', ''),
    statusCode,
    html,
    htmlBytes: Buffer.byteLength(html, 'utf8'),
    $,
    text,
    wordCount,
    robotsTxt,
    llmsTxt,
    query,
    now,
  };
}
