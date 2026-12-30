import * as cheerio from 'cheerio';
import { pageWordCount } from './word-count.js';

/**
 * The context of a page already read: its HTML parsed once, its text
 * extracted. Pure, so a page that isn't fetched (the demo brand's, lib/demo)
 * is read exactly as a fetched one.
 *
 * @param {{ url: string, statusCode: number, html: string, robotsTxt: string|null,
 *   llmsTxt: string|null, query?: string|null, now?: number }} page
 * @returns {import('./context.js').AuditContext}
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
  const wordCount = pageWordCount(text);

  return {
    url,
    origin: `${u.protocol}//${u.host}`,
    protocol: u.protocol.replace(':', ''),
    statusCode,
    html,
    // TextEncoder, not Buffer: the browser extension runs this file too.
    htmlBytes: new globalThis.TextEncoder().encode(html).length,
    $,
    text,
    wordCount,
    robotsTxt,
    llmsTxt,
    query,
    now,
  };
}
