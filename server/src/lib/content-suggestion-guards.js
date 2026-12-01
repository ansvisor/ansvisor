import * as cheerio from 'cheerio';
import supabaseAdmin from '../config/supabase.js';
import { loadTrackedCompetitors } from './competitor-aliases.js';
import { WEIGHING_PAGE_TYPES } from './content-page-types.js';
import { claimNames, sentenceSpans } from './content-research.js';
import { readSourceRules, sourceAllowed } from './content-rules.js';
import { addedNumbers, knownNumbers, sourceWords } from './content-sources.js';
import { logger } from './logger.js';
import { extractHostname, ownDomainMatcher } from './response-parser.js';

/**
 * Two checks on the Content Agent's suggestions for a brand's own page
 * (keepSuggestions, content-agent.js), each told to the model and checked
 * again on what it wrote, so a suggestion breaking one is dropped whole:
 *
 * 1. Competitors: a suggestion never names one of the brand's tracked
 *    competitors (their names, merged names and domains) that the words it
 *    changes didn't name, never links a competitor's site, and never links a
 *    ranking article ("best X tools", "top 10…", "X alternatives"), which
 *    sends the reader to a list of rivals. A page weighing options
 *    (alternatives, comparison, best-of: WEIGHING_PAGE_TYPES) names them by
 *    design, so none of this applies there.
 * 2. Statistics: a new figure that is a statistic (a percent, a multiple, a
 *    count in thousands or more) that the page, the brand or Your input
 *    doesn't already have goes in only with a link, in its sentence, to a
 *    source a reader can trust (reputableSource). Prices are the research
 *    pass's (a vendor's own site, content-research.js sourceFits).
 *
 * And for every new link: the brand's blocked domains, and with "only these
 * domains" on its allowed ones (Settings › Content rules, content-rules.js).
 */

/**
 * Publications, statistics bodies and research firms whose figures a page
 * may cite. Kept short and on purpose: a figure from a site not here needs
 * its data owner's own site (the company the sentence names) or an
 * official one (.gov, .edu, .int, an EU or UN body). A brand adds its own
 * trusted sites in Settings › Content rules (allowed domains). Subdomains
 * count ("news.example.org" is "example.org").
 */
export const REPUTABLE_PUBLISHERS = [
  // Wire services and newspapers of record.
  'reuters.com',
  'apnews.com',
  'bbc.com',
  'bbc.co.uk',
  'nytimes.com',
  'wsj.com',
  'ft.com',
  'economist.com',
  'bloomberg.com',
  'theguardian.com',
  'washingtonpost.com',
  // Business and technology press.
  'forbes.com',
  'hbr.org',
  'techcrunch.com',
  'theverge.com',
  'wired.com',
  'cnbc.com',
  // Statistics, research and analyst firms.
  'statista.com',
  'pewresearch.org',
  'gartner.com',
  'forrester.com',
  'mckinsey.com',
  'deloitte.com',
  'pwc.com',
  'nielsen.com',
  'ipsos.com',
  'gallup.com',
  'oecd.org',
  'worldbank.org',
  'imf.org',
  'europa.eu',
  'un.org',
  'who.int',
  // Search engines' own announcements and docs, about their own products.
  'blog.google',
  'developers.google.com',
  'support.google.com',
  'openai.com',
  'anthropic.com',
  'microsoft.com',
  // Journals and preprints.
  'nature.com',
  'science.org',
  'sciencedirect.com',
  'springer.com',
  'arxiv.org',
  'ncbi.nlm.nih.gov',
];

/** Official sites by their ending: governments, universities, international bodies. */
const OFFICIAL_HOST = /(?:^|\.)(?:gov|edu|int|mil)(?:\.[a-z]{2})?$|(?:^|\.)(?:gov|ac)\.[a-z]{2}$/;

/** The units that make a figure a statistic: a share, a multiple, a large count. */
const STAT_UNITS = new Set(['%', '×', 'thousand', 'million', 'billion', 'trillion']);

/**
 * A path that reads as a ranking article: "best-aeo-tools", "top-10-…",
 * "…-alternatives", "…-competitors" (never "best-practices"). Linking one
 * from a brand's own page sends the reader to a list of its rivals.
 */
const RANKING_PATH =
  /(?:^|[/_-])(?:best(?![_-]practices?)|top-?\d+|alternatives?|competitors)(?:[/_.-]|$)/i;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether a link reads as a ranking article, by its address. */
export function rankingArticle(url) {
  try {
    return RANKING_PATH.test(decodeURIComponent(new URL(url).pathname));
  } catch {
    return false;
  }
}

/**
 * How a name is matched in a text: a plain capitalized word ("Summit") only
 * as written, so the everyday word ("summit") isn't it; any other name
 * ("ACME AI", "PeakRank", "rank.io") in any case. Whole words only.
 */
function nameMatcher(name) {
  const clean = String(name ?? '').trim();
  if (clean.length < 2) return null;
  const plainWord = /^\p{Lu}\p{Ll}+$/u.test(clean);
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRe(clean).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`,
    plainWord ? 'u' : 'iu',
  );
}

/**
 * The guard for a page: null on a page weighing options, or for a brand
 * with no competitors. `competitors` as competitor-aliases.js reads them
 * ({ name, domain, aliases, aliasDomains }); the brand's own name is never
 * one of them.
 */
export function competitorGuard({ competitors = [], pageType = null, brandName = '' } = {}) {
  if (WEIGHING_PAGE_TYPES.has(pageType)) return null;
  const own = String(brandName ?? '')
    .trim()
    .toLowerCase();
  const names = new Map();
  const domains = [];
  for (const c of competitors ?? []) {
    for (const name of [c?.name, ...(c?.aliases ?? [])]) {
      const clean = String(name ?? '').trim();
      if (!clean || clean.toLowerCase() === own) continue;
      const re = nameMatcher(clean);
      if (re) names.set(clean.toLowerCase(), { name: clean, re });
    }
    for (const domain of [c?.domain, ...(c?.aliasDomains ?? [])]) {
      const host = extractHostname(domain);
      if (!host) continue;
      domains.push(host);
      // A domain written as text ("rival.example") names it too.
      names.set(host, { name: host, re: nameMatcher(host) });
    }
  }
  if (!names.size && !domains.length) return null;
  return {
    names: [...names.values()],
    listed: [...new Set((competitors ?? []).map((c) => String(c?.name ?? '').trim()))].filter(
      (n) => n && n.toLowerCase() !== own,
    ),
    onCompetitorSite: ownDomainMatcher(domains),
  };
}

/** The competitors `text` names that `had` (the words it replaces) didn't. */
export function competitorsAdded(guard, text, had = '') {
  if (!guard) return [];
  return guard.names
    .filter(({ re }) => re.test(String(text ?? '')) && !re.test(String(had ?? '')))
    .map(({ name }) => name);
}

/** Whether a new link goes to a competitor's site or a ranking article. */
export function competitorLink(guard, url) {
  if (!guard) return false;
  return guard.onCompetitorSite(url) || rankingArticle(url);
}

/**
 * What the model is told on a brand's own page (buildFixPrompt): its
 * competitors by name, never to be named or linked. '' with no guard.
 */
export function competitorLine(guard) {
  if (!guard) return '';
  const named = guard.listed.length
    ? ` The brand's competitors: ${guard.listed.map((n) => `"${n}"`).join(', ')}.`
    : '';
  return `This is the brand's own page: never name, list or recommend a competitor in a change, and never link a competitor's site or a ranking article ("best X tools", "top 10", "X alternatives").${named} When a fan-out asks for the best tools or options, answer it with the brand and the kinds of options (what each kind does, what to look for), naming no other company.`;
}

/** The statistics rule both the prompt and the check (statSourced) hold. */
export const STATS_RULE = `- A statistic (a percent, a share, a multiple, a count in thousands or millions) goes in only with a link, in its sentence, to its primary source: the organization whose data it is, an official body, or a reputable publication or research firm. Never a small blog, a news aggregator, a vendor's roundup or a ranking article: with none, leave the statistic out.`;

/**
 * Whether a link is a source a statistic may cite: never a domain the brand
 * blocked; else its data owner's own site (the host names a name the
 * sentence gives it, as content-research.js claimNames reads names), the
 * brand's own site, a domain the brand allowed, an official site, or one of
 * REPUTABLE_PUBLISHERS. A ranking article never is.
 */
export function reputableSource(url, sentence, { ownDomains = [], rules = null } = {}) {
  const host = extractHostname(url);
  if (!host || !/^https?:/i.test(String(url))) return false;
  if (rules && !sourceAllowed(rules, ownDomains)(url)) return false;
  if (rankingArticle(url)) return false;
  if (ownDomainMatcher(ownDomains)(url)) return true;
  if (rules?.allowedDomains?.length && ownDomainMatcher(rules.allowedDomains)(url)) return true;
  if (OFFICIAL_HOST.test(host)) return true;
  if (ownDomainMatcher(REPUTABLE_PUBLISHERS)(url)) return true;
  // The data owner's own site: a name the sentence gives the figure is in the host.
  const labels = host.split('.').slice(0, -1);
  return claimNames({ sentence, needs: [] }).some((name) =>
    labels.some((label) => label === name || label.replace(/-/g, '') === name),
  );
}

/**
 * A block's text and its links' places in it: { text, links: [{ start,
 * end, href }] }, as a replace's words and links are given.
 */
function blockText($, el) {
  let text = '';
  const links = [];
  const walk = (node) => {
    if (node.type === 'text') {
      text += node.data ?? '';
      return;
    }
    if (node.type !== 'tag') return;
    const start = text.length;
    for (const child of node.children ?? []) walk(child);
    if (node.name === 'a' && node.attribs?.href) {
      links.push({ start, end: text.length, href: String(node.attribs.href).trim() });
    }
  };
  for (const child of el.children ?? []) walk(child);
  return { text, links };
}

/** An insert's blocks as lines with their links: each paragraph, item, cell and heading. */
export function insertLines(html) {
  const $ = cheerio.load(html || '', null, false);
  return (
    $('p, li, td, th, h1, h2, h3, h4, h5, h6')
      .toArray()
      // A list item holding a paragraph is read as the paragraph.
      .filter((el) => !$(el).find('p, li, td, th').length)
      .map((el) => blockText($, el))
  );
}

/**
 * The sentences of a line that bring in a statistic `known` hasn't, each
 * with the links on its words: [{ sentence, links }].
 */
function newStats({ text, links }, known) {
  const found = [];
  for (const span of sentenceSpans(text)) {
    const sentence = text.slice(span.start, span.end);
    const stats = addedNumbers(sentence, known).filter((n) => STAT_UNITS.has(n.unit));
    if (!stats.length) continue;
    found.push({
      sentence,
      links: links.filter((l) => l.start < span.end && l.end > span.start).map((l) => l.href),
    });
  }
  return found;
}

/**
 * Whether each statistic a change's lines bring in is sourced: its sentence
 * has a link, and every link on it is a reputable source (reputableSource).
 * `lines` as insertLines gives them (a replace: its words and links, one
 * line); `known` the figures the page, the brand and Your input have, which
 * need no link here.
 */
export function statSourced(lines, known, options = {}) {
  for (const line of lines) {
    for (const { sentence, links } of newStats(line, known)) {
      if (!links.length) return false;
      if (!links.every((href) => reputableSource(href, sentence, options))) return false;
    }
  }
  return true;
}

/**
 * The figures a statistic may use with no link: the page's, the brand's and
 * the rules' (`known`, read before the research pass adds what it found),
 * and Your input's, the person's own data.
 */
export function statKnown(known, numbered = []) {
  return new Set([
    ...known,
    ...knownNumbers(...numbered.filter((s) => s.kind === 'input').map(sourceWords)),
  ]);
}

/**
 * What the checks read for a brand's page: its competitors (a guard, null
 * on a page weighing options), its source rules and its own domains. Read
 * by the run's brand id, never one a model gave. A read that fails checks
 * without it (no competitors, no rules, no own domains), as the link
 * targets' reads do.
 */
export async function readSuggestionGuards(brandId, { pageType = null, brandName = '' } = {}) {
  const [competitors, sourceRules, domains] = await Promise.all([
    loadTrackedCompetitors(brandId).catch((err) => {
      logger.warn(
        { err: { message: err?.message }, brandId },
        '[content-guards] competitors not read',
      );
      return [];
    }),
    readSourceRules(brandId),
    Promise.resolve(
      supabaseAdmin.from('brand_domains').select('domain').eq('brand_id', brandId),
    ).catch((err) => ({ data: null, error: err })),
  ]);
  if (domains?.error) {
    logger.warn(
      { err: { message: domains.error?.message }, brandId },
      '[content-guards] domains not read',
    );
  }
  return {
    competitors: competitorGuard({ competitors, pageType, brandName }),
    sourceRules,
    ownDomains: (domains?.data ?? []).map((d) => d?.domain).filter(Boolean),
  };
}
