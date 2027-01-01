import { TextDecoder } from 'node:util';
import { robotsAllows } from '../../audit/google-eligibility.js';
import { settlePool } from '../../concurrency.js';
import { logger } from '../../logger.js';
import { fetchPage } from '../../safe-fetch.js';
import { pageOf } from '../pages.js';

/**
 * Opens the pages an AI agent's searches found. Any public site, unlike
 * pages.js, so each site's robots.txt is asked first, for the agent name Site
 * Audit goes by, and again for a site a page redirects to. Pages are only
 * read: no form is sent, nothing is put in a cart, no sign-in is made.
 *
 * @typedef {object} AgentPage
 * @property {'read' | 'gone' | 'unread' | 'closed'} state - closed: robots.txt asks to stay out
 * @property {string} [text] - a read page's, as the next ones
 * @property {boolean} [cut]
 * @property {string | null} [price]
 * @property {boolean} [visual] - it shows pictures or a video beside its words
 */

const AGENT = 'ansvisorbot';
const PAGE_MS = 8_000;
const ROBOTS_MS = 4_000;
/** Google reads as much of a robots.txt. */
const ROBOTS_BYTES = 500 * 1024;
/** All the pages of one call. */
const ALL_MS = 60_000;
/** One page a site, so each is asked once at a time. */
const AT_ONCE = 6;
/** Origins one address may lead through: http, https and www are three of one site. */
const MOST_SITES = 5;
/** Pictures in the page's own content that make it a page that shows. */
const PICTURES = 3;
const VIDEO = 'video,iframe[src*="youtube"],iframe[src*="youtu.be"],iframe[src*="vimeo"]';

/**
 * A site's rules, or '' where it has none. Null: they couldn't be asked for,
 * which counts as "stay out", as the standard has it (RFC 9309).
 */
async function readRobots(origin, { fetcher, signal }) {
  try {
    const { body } = await fetcher(`${origin}/robots.txt`, {
      timeoutMs: ROBOTS_MS,
      signal,
      maxBytes: ROBOTS_BYTES,
      truncate: true,
      raw: true,
      types: /^/,
      accept: 'text/plain,*/*;q=0.5',
    });
    return new TextDecoder().decode(body);
  } catch (err) {
    // No such file, or not for anyone: no rules. Anything else: it isn't known.
    const { status } = err ?? {};
    return status >= 400 && status < 500 && status !== 429 ? '' : null;
  }
}

/** @returns {Promise<AgentPage>} */
async function openOne(address, { robots, fetcher, signal }) {
  const known = new Map();
  for (let i = 0; i < MOST_SITES; i += 1) {
    let ask = null;
    let shut = false;
    const allowUrl = (next) => {
      if (!known.has(next.origin)) {
        ask = next.origin;
        return false;
      }
      const rules = known.get(next.origin);
      shut =
        rules === null || !robotsAllows(rules, AGENT, `${next.pathname}${next.search}`).allowed;
      return !shut;
    };
    try {
      const answer = await fetcher(address, { timeoutMs: PAGE_MS, signal, allowUrl });
      const { $, ...page } = pageOf(answer);
      if (page.state !== 'read') return page;
      return {
        ...page,
        visual: $(VIDEO).length > 0 || $('main img, article img').length >= PICTURES,
      };
    } catch (err) {
      if (shut) return { state: 'closed' };
      if (err?.status === 404 || err?.status === 410) return { state: 'gone' };
      if (!ask) throw err;
      known.set(ask, await robots(ask));
    }
  }
  return { state: 'unread' };
}

/**
 * What came of opening each page, by address. Never rejects: a page that fails
 * is `unread`.
 *
 * @param {string[]} urls
 * @returns {Promise<Map<string, AgentPage>>}
 */
export async function openAgentPages(
  urls,
  { fetcher = fetchPage, signal = AbortSignal.timeout(ALL_MS) } = {},
) {
  const asked = new Map();
  const robots = (origin) => {
    if (!asked.has(origin)) asked.set(origin, readRobots(origin, { fetcher, signal }));
    return asked.get(origin);
  };
  const list = [...new Set(urls)];
  const pages = await settlePool(list, AT_ONCE, (url) =>
    signal.aborted ? { state: 'unread' } : openOne(url, { robots, fetcher, signal }),
  );
  return new Map(
    pages.map(({ value, reason }, i) => {
      if (reason) logger.info({ code: reason?.code }, 'simulation: agent page not read');
      return [list[i], value ?? { state: 'unread' }];
    }),
  );
}
