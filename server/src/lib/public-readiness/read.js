/**
 * A site's agent readiness for the free public page (#3833): its home page
 * and up to three key pages, read as an AI bot reads them and levelled with
 * Site Audit's rules (audit/agent-readiness.js).
 *
 * A stranger names the site, so:
 *   * every read goes through safe-fetch (public addresses only, checked
 *     again on each redirect) and never through a paid fetcher; Site Audit's
 *     buildAuditContext and fetchText aren't used here for that reason;
 *   * a redirect must stay on the site. One that leads elsewhere is named
 *     ('moved'), not followed, so a limit per domain can't be got around by
 *     pointing other domains at one;
 *   * the whole read has one time limit, and a cap on its requests;
 *   * robots.txt is asked first, and followed when it keeps AnsvisorBot out;
 *   * nothing here knows the database, an account or a model (worker.js runs
 *     it in a thread of its own, without the server's environment).
 *
 * No browser renders the pages, so JavaScript's text is never seen: a home
 * page with next to no text of its own fails `main-text` with `text_none`,
 * a code of this page's.
 */

import { robotsAllows } from '../audit/google-eligibility.js';
import { evaluateAgentReadiness } from '../audit/agent-readiness.js';
import { isProductPage, readProductPage } from '../audit/agent-readiness-product.js';
import { hasWords, pathWords } from '../audit/agent-readiness-words.js';
import { probeBotAccess, robotsTagOf } from '../audit/bot-access.js';
import { auditContextOf } from '../audit/html-context.js';
import { botProtectionPage } from '../audit/no-js.js';
import { classifyLinks } from '../audit/signals/helpers.js';
import { createSiteFiles } from '../audit/site-files.js';
import { nestsTooDeep } from '../html-depth.js';
import { PageFetchError, fetchPage } from '../safe-fetch.js';
import { onSite } from './site.js';

export const READ = Object.freeze({
  /** The whole read's time limit. */
  budgetMs: 25_000,
  /** One page's. */
  pageMs: 8_000,
  robotsMs: 5_000,
  /** Bytes of a page and of robots.txt read. */
  pageBytes: 1024 * 1024,
  robotsBytes: 256 * 1024,
  maxRedirects: 3,
  /** Requests in all, redirects aside, and sitemap files among them. */
  maxRequests: 18,
  maxSitemaps: 5,
  /** Pages read besides the home page. */
  keyPages: 3,
  /** Words a home page that runs scripts needs without them. */
  minWords: 50,
  fixes: 3,
  /** The longest text of the site's own passed on. */
  textMax: 80,
  pathMax: 200,
});

/** The checks each page answers for itself; the others are the home page's to answer for the site. */
const PAGE_CHECKS = new Set([
  ...['robots', 'indexable', 'wall', 'embeds', 'form-fields', 'control-names'],
]);

const WORST = { fail: 2, warn: 1 };

/** Why a site couldn't be read, as the page words it. */
export function failureOf(err) {
  if (!(err instanceof PageFetchError)) return 'unreachable';
  if (err.code === 'blocked' || err.code === 'invalid_url') return 'refused';
  if (err.code === 'http_error') {
    return [401, 403, 405, 406, 429, 451, 503].includes(err.status) ? 'turned_away' : 'error_page';
  }
  if (err.code === 'timeout') return 'timeout';
  if (err.code === 'not_html' || err.code === 'too_deep') return 'not_a_page';
  return 'unreachable';
}

const failed = (reason, extra = {}) => ({ status: 'failed', result: { reason, ...extra } });

/** safe-fetch with this read's rules: the site only, the limits, one clock and one count. */
function boundFetch(site, { fetchImpl, signal }) {
  let requests = 0;
  let movedTo = null;
  const read = async (address, opts = {}) => {
    requests += 1;
    if (requests > READ.maxRequests) throw new PageFetchError('timeout', 'Too many requests');
    const page = await fetchImpl(address, {
      ...opts,
      signal,
      maxRedirects: READ.maxRedirects,
      allowUrl: (url) => {
        if (!onSite(site, url.hostname)) {
          movedTo = url.hostname.toLowerCase().replace(/^www\./, '');
          return false;
        }
        return opts.allowUrl ? opts.allowUrl(url) : true;
      },
    });
    // The bot test reads any type, which safe-fetch doesn't measure.
    if (typeof page.html === 'string' && nestsTooDeep(page.html)) {
      throw new PageFetchError('too_deep', 'The page nests its elements too deeply to read');
    }
    return page;
  };
  return { read, movedTo: () => movedTo };
}

/** robots.txt's text, null when there is none; throws when the site can't be reached at all. */
async function readRobots(origin, read) {
  try {
    const { html } = await read(`${origin}/robots.txt`, {
      timeoutMs: READ.robotsMs,
      maxBytes: READ.robotsBytes,
      truncate: true,
      types: /^\s*text\/plain/i,
      accept: 'text/plain,*/*;q=0.1',
    });
    return /<html[\s>]/i.test(html) ? null : html;
  } catch (err) {
    if (['unreachable', 'blocked', 'invalid_url'].includes(err?.code)) throw err;
    return null;
  }
}

/** The site's address that answers: the domain, else its "www.". */
async function openSite(site, read) {
  try {
    const origin = `https://${site}`;
    return { origin, robotsTxt: await readRobots(origin, read) };
  } catch (err) {
    if (err?.code !== 'unreachable') throw err;
    const origin = `https://www.${site}`;
    return { origin, robotsTxt: await readRobots(origin, read) };
  }
}

const readPage = (read, url) =>
  read(url, { timeoutMs: READ.pageMs, maxBytes: READ.pageBytes, truncate: true, headers: true });

const contextOf = (page, robotsTxt) =>
  auditContextOf({
    url: page.url,
    statusCode: page.status,
    html: page.html ?? '',
    robotsTxt,
    llmsTxt: null,
  });

/** A challenge or block page served with a 200, told without a rendered page to compare with. */
const PLENTY_OF_WORDS = `<p>${'word '.repeat(400)}</p>`;
const isChallenge = (html) => botProtectionPage(html, PLENTY_OF_WORDS);

/** The home page's links to what the site sells, a way to get in touch and who it is. */
export function keyPageLinks(home, { count, skip = [] }) {
  const seen = new Set([new URL(home.url).pathname, ...skip]);
  const links = classifyLinks(home).internal.filter(
    (url) => robotsAllows(home.robotsTxt, 'ansvisorbot', `${url.pathname}${url.search}`).allowed,
  );
  const picked = [];
  for (const kind of ['offer', 'contact', 'about']) {
    if (picked.length >= count) break;
    const link = links.find((url) => !seen.has(url.pathname) && hasWords(kind, pathWords(url)));
    if (!link) continue;
    seen.add(link.pathname);
    link.hash = '';
    picked.push(link.href);
  }
  return picked;
}

/** The no-JS check, from the HTML alone: only an all but empty page that runs scripts fails. */
function mainText(ctx, isHome) {
  const evidence = { hiddenPercent: 0, hiddenWords: 0, mainWords: ctx.wordCount };
  let status = 'na';
  if (ctx.wordCount >= READ.minWords) status = 'pass';
  else if (isHome && ctx.$('script').length > 0) status = 'fail';
  return { key: 'no-js-content', status, evidence };
}

const levelsOf = (ctx, { home = false, product = null } = {}) =>
  evaluateAgentReadiness(ctx, { signals: [mainText(ctx, home)], product });

const pathOf = (url) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`.slice(0, READ.pathMax);
};

const paramsOf = (params) =>
  Object.fromEntries(
    Object.entries(params ?? {}).map(([key, value]) => [
      key,
      typeof value === 'string' ? value.slice(0, READ.textMax) : value,
    ]),
  );

/**
 * One level for the site: a level is reached when no page read fails one of
 * its checks, and with every level below it. The fixes come in the levels'
 * order, the ones that hold a level first. `checks` is every check of the
 * levels that apply, for the comparison of two sites (compare.js).
 */
export function siteReadiness(home, pages, productUrl = null) {
  const found = [];
  const checks = [];
  let level = 0;
  let of = 0;
  const levels = home.readiness.levels.map((own) => {
    if (own.status === 'na') return { key: own.key, status: 'na' };
    let clear = true;
    for (const check of own.checks) {
      let worst = { check, url: own.key === 'buyable' ? (productUrl ?? home.url) : home.url };
      if (PAGE_CHECKS.has(check.key)) {
        for (const page of pages) {
          const other = page.readiness.levels
            .find((l) => l.key === own.key)
            ?.checks.find((c) => c.key === check.key);
          if ((WORST[other?.status] ?? 0) > (WORST[worst.check.status] ?? 0)) {
            worst = { check: other, url: page.url };
          }
        }
      }
      const { status, code, params } = worst.check;
      // One that wasn't told says why: a page without forms isn't one we couldn't check.
      const entry = { key: check.key, level: own.key, status, ...(status === 'na' && { code }) };
      checks.push(entry);
      if (!WORST[status]) continue;
      if (status === 'fail') clear = false;
      const toFix = {
        code: code === 'text_hidden' ? 'text_none' : code,
        params: paramsOf(params),
        page: pathOf(worst.url),
      };
      Object.assign(entry, toFix);
      found.push({ ...toFix, holds: status === 'fail' });
    }
    if (clear && level === of) level += 1;
    of += 1;
    return { key: own.key, status: clear ? 'done' : 'open' };
  });
  const ordered = [...found.filter((f) => f.holds), ...found.filter((f) => !f.holds)];
  return {
    level,
    of,
    levels,
    fixes: ordered.slice(0, READ.fixes),
    more: Math.max(0, ordered.length - READ.fixes),
    checks,
  };
}

/**
 * Reads the site and works out its level. Never throws.
 *
 * @param {string} site - a host (site.js siteOf)
 * @param {{ fetchImpl?: typeof fetchPage, budgetMs?: number }} [deps]
 * @returns {Promise<{ status: 'done'|'failed', result: object }>}
 */
export async function readSite(site, { fetchImpl = fetchPage, budgetMs = READ.budgetMs } = {}) {
  const signal = AbortSignal.timeout(budgetMs);
  const { read, movedTo } = boundFetch(site, { fetchImpl, signal });
  try {
    const { origin, robotsTxt } = await openSite(site, read);
    if (robotsTxt && !robotsAllows(robotsTxt, 'ansvisorbot', '/').allowed) return failed('robots');

    const page = await readPage(read, `${origin}/`);
    if (isChallenge(page.html)) return failed('turned_away');
    const first = contextOf(page, robotsTxt);

    let sitemaps = 0;
    const siteFiles = createSiteFiles({
      fetchTextImpl: async () => null,
      fetchImpl: (address, opts) => {
        sitemaps += 1;
        if (sitemaps > READ.maxSitemaps) throw new PageFetchError('timeout', 'Too many sitemaps');
        return read(address, opts);
      },
    });
    const product = isProductPage(first) ? null : readProductPage(first, { fetchImpl: read });
    const others = Promise.resolve(product).then((shop) =>
      Promise.all(
        keyPageLinks(first, {
          count: READ.keyPages - (shop ? 1 : 0),
          skip: shop ? [new URL(shop.url).pathname] : [],
        }).map((url) => readPage(read, url).catch(() => null)),
      ),
    );
    const [shop, extra, botAccess, sitemapEntry, sitemapState] = await Promise.all([
      product,
      others,
      probeBotAccess(first.url, { fetchImpl: read }).catch(() => null),
      siteFiles.sitemapEntry(first.origin, robotsTxt, first.url).catch(() => null),
      siteFiles.sitemapState(first.origin, robotsTxt).catch(() => 'unknown'),
    ]);

    const { page: rawPage = null, ...access } = botAccess ?? {};
    const ctx = {
      ...first,
      botAccess: botAccess ? access : null,
      rawPage,
      // Googlebot isn't asked; its place carries our own answer's X-Robots-Tag.
      googlebot: {
        http: null,
        answer: 'not_tested',
        html: null,
        robotsTag: [],
        controlRobotsTag: robotsTagOf(page.headers),
      },
      sitemapEntry,
      sitemapState,
    };
    const pages = extra
      .filter((p) => p && !isChallenge(p.html))
      .map((p) => ({ url: p.url, readiness: levelsOf(contextOf(p, robotsTxt)) }));
    const home = { url: ctx.url, readiness: levelsOf(ctx, { home: true, product: shop }) };
    return {
      status: 'done',
      result: {
        ...siteReadiness(home, pages, shop?.url ?? null),
        pages: [home.url, shop?.url, ...pages.map((p) => p.url)].filter(Boolean).map(pathOf),
      },
    };
  } catch (err) {
    if (err?.code === 'not_allowed' && movedTo()) return failed('moved', { to: movedTo() });
    return failed(failureOf(err));
  }
}
