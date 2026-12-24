/**
 * "Mark fixed" on a check of Google's AI Overviews & AI Mode eligibility
 * (google-eligibility.js): the group read again on the page now, with the
 * free reader only (safe-fetch, never Scrape.do), so a fix can be confirmed
 * without a new, paid audit.
 *
 * - The page is asked as AnsvisorBot (the control, its status, its HTML
 *   and its X-Robots-Tag header), then as Googlebot (bot-access.js
 *   probeGooglebot): the same two answers the audit's group reads.
 * - robots.txt and the sitemap are read once (site-files.js), the canonical
 *   tag's target once (canonical.js).
 * - There is no browser here: the control's HTML stands for the rendered
 *   page, Googlebot's for the HTML before JavaScript. The main text is
 *   compared with the audit's word count (`previous.mainWords`), and the
 *   date check's hash rule waits for the next audit (the audit's hash is of
 *   the rendered main text).
 *
 * Null when the page couldn't be read at all, as neither: nothing is
 * concluded then.
 */

import { BOT_ACCESS, probeGooglebot, robotsTagOf } from './bot-access.js';
import { canonicalHref, probeCanonical } from './canonical.js';
import { auditContextOf } from './context.js';
import { evaluateGoogleEligibility } from './google-eligibility.js';
import { createSiteFiles } from './site-files.js';
import { fetchPage } from '../safe-fetch.js';

/** The control's answer: its status, HTML, address after redirects and X-Robots-Tag lines. */
async function askControl(url, fetchImpl) {
  try {
    const page = await fetchImpl(url, {
      timeoutMs: BOT_ACCESS.timeoutMs,
      maxBytes: BOT_ACCESS.pageBytes,
      truncate: true,
      headers: true,
    });
    return {
      http: page.status,
      html: page.html ?? '',
      url: page.url || url,
      robotsTag: robotsTagOf(page.headers),
    };
  } catch (err) {
    return { http: err?.status ?? null, html: null, url, robotsTag: [] };
  }
}

/**
 * @param {string} url - the audited page (its final address)
 * @param {object|null} previous - the audit's stored group
 * @param {{ fetchImpl?: typeof fetchPage, siteFiles?: ReturnType<typeof createSiteFiles>,
 *   now?: number }} [deps]
 */
export async function recheckGoogleEligibility(
  url,
  previous,
  { fetchImpl = fetchPage, siteFiles = createSiteFiles(), now = Date.now() } = {},
) {
  const origin = new URL(url).origin;
  const control = await askControl(url, fetchImpl);
  const [googlebot, robotsTxt] = await Promise.all([
    probeGooglebot(url, { fetchImpl, controlRobotsTag: control.robotsTag }),
    siteFiles.robotsTxt(origin),
  ]);
  const html = control.html ?? googlebot.html;
  if (html === null || html === undefined) return null;

  const ctx = auditContextOf({
    url,
    statusCode: googlebot.answer === 'ok' ? googlebot.http : control.http,
    html,
    robotsTxt,
    llmsTxt: null,
    now,
  });
  const [canonicalTarget, sitemapEntry] = await Promise.all([
    probeCanonical(control.url, canonicalHref(ctx.$), { fetchImpl }).catch(() => null),
    siteFiles.sitemapEntry(origin, robotsTxt, url).catch(() => null),
  ]);
  return evaluateGoogleEligibility(
    {
      ...ctx,
      googlebot,
      // Only the control was asked: whether it got in.
      botAccess: { tested: control.html !== null, control: control.http, bots: [] },
      rawPage: null,
      canonicalTarget,
      sitemapEntry,
    },
    { previous, recheck: true, now },
  );
}
