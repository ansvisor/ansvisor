import * as cheerio from 'cheerio';
import { logger } from '../logger.js';
import { extractPageContent, textLength } from '../page-content.js';
import { fetchPage } from '../safe-fetch.js';
import { onSite } from './answer-body.js';

/**
 * Opens the brand's own pages that the answers cite, when a person starts a
 * simulation: each once a run, however many prompts share it. Only the
 * brand's own site is read, each redirect checked too, through safe-fetch and
 * its limits. What a page says is looked up in page-facts.js; its text isn't
 * kept. A page that can't be read never stops the run.
 *
 * @typedef {object} OpenedPage
 * @property {'read' | 'gone' | 'unread'} state
 * @property {string} [text] - all it says, a read page's only
 * @property {boolean} [cut] - the text was too long: its end is missing
 * @property {string | null} [price] - one its structured data gives, "499 TRY"
 */

/** Pages opened in one run at most, the most cited first. */
const MOST = 150;
/** At the same time: they are all on one site. */
const AT_ONCE = 3;
const PAGE_MS = 8_000;
/** Pages not opened by then are left out. */
const ALL_MS = 90_000;
/** Shorter than this is a wall or a shell filled by script, not the page. */
const MIN_TEXT = 200;
/** A longer page is read this far. */
export const MAX_TEXT = 60_000;

/**
 * All a page says, its frame aside. page-content.js's text is a draft's: it
 * leaves out blocks that hold a sixth of the facts customers look for.
 */
export function wholeText($) {
  $('script,style,noscript,template,svg,nav,header,footer').remove();
  $('p,li,td,th,h1,h2,h3,h4,div,dt,dd,button,span').append(' ');
  return $('body')
    .text()
    .replace(/[\u00ad\u200b]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The first price in a page's structured data (schema.org offers). */
export function structuredPrice($) {
  let price = null;
  const look = (node, depth = 0) => {
    if (price || depth > 12 || !node || typeof node !== 'object') return;
    const amount = Number(node.price ?? node.lowPrice);
    if (!Array.isArray(node) && amount > 0 && /^[A-Z]{3}$/.test(node.priceCurrency ?? '')) {
      price = `${amount} ${node.priceCurrency}`;
      return;
    }
    for (const value of Object.values(node)) look(value, depth + 1);
  };
  $('script[type="application/ld+json"]').each((_, script) => {
    try {
      look(JSON.parse($(script).text()));
    } catch {
      // Broken structured data says nothing.
    }
  });
  return price;
}

/**
 * What a page that answered says; `unread` when there is next to nothing on it.
 *
 * @param {{ html: string, url: string }} answer - safe-fetch's
 * @returns {OpenedPage & { $?: import('cheerio').CheerioAPI }} `$` is a read page's, its frame gone
 */
export function pageOf({ html, url }) {
  if (textLength(extractPageContent(html, url).html) < MIN_TEXT) return { state: 'unread' };
  const $ = cheerio.load(html);
  const price = structuredPrice($);
  const text = wholeText($);
  return { state: 'read', text: text.slice(0, MAX_TEXT), cut: text.length > MAX_TEXT, price, $ };
}

/**
 * @param {string} address
 * @returns {Promise<OpenedPage>}
 */
async function openPage(address, { domains, signal, fetcher }) {
  const { $: _page, ...opened } = pageOf(
    await fetcher(address, {
      timeoutMs: PAGE_MS,
      signal,
      allowUrl: (next) => onSite(next.hostname.replace(/^www\./, ''), domains),
    }),
  );
  return opened;
}

/**
 * What came of opening each page, by address, the most cited first. A page
 * left out for the limits isn't in it: nothing is known of it.
 *
 * @param {Array<{ url: string, answers: number }>} pages - one for each result that lists it
 * @param {string[]} [domains] - the brand's own
 * @returns {Promise<Map<string, OpenedPage>>}
 */
export async function openPages(
  pages,
  domains = [],
  { fetcher = fetchPage, signal = AbortSignal.timeout(ALL_MS) } = {},
) {
  const cited = new Map();
  for (const { url, answers } of pages) cited.set(url, (cited.get(url) ?? 0) + answers);
  const urls = [...cited]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MOST)
    .map(([url]) => url);

  const found = new Map();
  const waiting = [...urls];
  const worker = async () => {
    while (waiting.length && !signal.aborted) {
      const url = waiting.shift();
      try {
        found.set(url, await openPage(url, { domains, signal, fetcher }));
      } catch (err) {
        // Out of time for all of them: this one's own answer isn't known.
        if (signal.aborted) return;
        // safe-fetch rejects every answer that isn't a page, these two included.
        const gone = err?.status === 404 || err?.status === 410;
        if (!gone) logger.info({ code: err?.code }, 'simulation: own page not read');
        found.set(url, { state: gone ? 'gone' : 'unread' });
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return new Map(urls.flatMap((url) => (found.has(url) ? [[url, found.get(url)]] : [])));
}
