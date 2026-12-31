import { logger } from '../logger.js';
import { extractPageContent, textLength } from '../page-content.js';
import { fetchPage } from '../safe-fetch.js';
import { onSite } from './answer-body.js';

/**
 * Opens the brand's own pages that the answers cite, when a person starts a
 * simulation: each once a run, however many prompts share it. Only the
 * brand's own site is read, each redirect checked too, through safe-fetch and
 * its limits. What a page says isn't compared with the answers yet; its text
 * isn't kept. A page that can't be read never stops the run.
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

/**
 * @param {string} address
 * @returns {Promise<'read' | 'gone' | 'unread'>}
 */
async function openPage(address, { domains, signal, fetcher }) {
  const { status, html, url } = await fetcher(address, {
    timeoutMs: PAGE_MS,
    signal,
    allowUrl: (next) => onSite(next.hostname.replace(/^www\./, ''), domains),
  });
  if (status === 404 || status === 410) return 'gone';
  if (status < 200 || status >= 300) return 'unread';
  return textLength(extractPageContent(html, url).html) < MIN_TEXT ? 'unread' : 'read';
}

/**
 * How reading each page went, by address. A page left out for the limits
 * isn't in it: nothing is known of it.
 *
 * @param {Array<{ url: string, answers: number }>} pages - one for each result that lists it
 * @param {string[]} [domains] - the brand's own
 * @returns {Promise<Map<string, 'read' | 'gone' | 'unread'>>}
 */
export async function openPages(
  pages,
  domains = [],
  { fetcher = fetchPage, signal = AbortSignal.timeout(ALL_MS) } = {},
) {
  const cited = new Map();
  for (const { url, answers } of pages) cited.set(url, (cited.get(url) ?? 0) + answers);
  const waiting = [...cited]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MOST)
    .map(([url]) => url);

  const found = new Map();
  const worker = async () => {
    while (waiting.length && !signal.aborted) {
      const url = waiting.shift();
      try {
        found.set(url, await openPage(url, { domains, signal, fetcher }));
      } catch (err) {
        // Out of time for all of them: this one's own answer isn't known.
        if (signal.aborted) return;
        logger.info({ code: err?.code }, 'simulation: own page not read');
        found.set(url, 'unread');
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return found;
}
