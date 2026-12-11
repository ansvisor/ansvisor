/**
 * Topic suggestions from the brand's own connected data (the owner's topic
 * suggestions plan, item 4, 2026-12-11). The Topics refresh already
 * suggests a catalog category no topic covers (catalog-suggestions.js);
 * this adds two more kinds, measured like it:
 *
 *   gsc  Search Console queries with real impressions over the last 28
 *        days that no topic of the brand, and none of its prompts, covers;
 *   ga   GA4 landing pages with visits over the last 28 days whose
 *        subject no topic, and none of its prompts, covers.
 *
 * Read like the prompt suggestions read them (gsc_candidate_queries as in
 * gsc-suggestions.js, ga_page_stats and the page read of ga-suggestions.js).
 * One model call names them, short like every topic, each with the queries
 * or pages it stands for, so the evidence kept with a topic is measured,
 * never the model's: its strongest query and that query's impressions, or
 * its busiest page and that page's sessions. Any failure gives no topics:
 * the refresh goes on with the catalog's and the model's.
 */

import { generateObject } from 'ai';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { resolveModel } from './ai-provider.js';
import { withRetry } from './retry.js';
import { getLanguageName } from './languages.js';
import { boundedTopicName } from './brand-setup-input.js';
import { aggregateByPage, readPage, toAbsoluteUrl } from './ga-suggestions.js';
import { isExcludedPath } from './page-paths.js';
import {
  SHORT_TOPIC_RULE,
  coversText,
  foldText,
  formatAvoidNames,
  sameTopicName,
  sameWord,
  topicWords,
} from './topic-names.js';
import { logger } from './logger.js';

/** Topics a refresh suggests from Search Console, at most. */
export const MAX_GSC_TOPICS = 3;
/** Topics a refresh suggests from GA4, at most. */
export const MAX_GA_TOPICS = 2;

const WINDOW_DAYS = 28;
/** Fewer impressions than this over the window isn't demand yet (gsc-suggestions' head floor). */
export const MIN_IMPRESSIONS = 30;
/** Fewer sessions than this over the window is too little to suggest a topic from. */
export const MIN_SESSIONS = 10;
/** The uncovered queries the model groups, most impressions first. */
const QUERY_SHORTLIST = 40;
/** The uncovered pages read and named, busiest first: each read is a proxy credit. */
const PAGE_SHORTLIST = 6;
/** GA's per-day page rows read, busiest first: enough to rank a site's pages. */
const PAGE_ROWS = 1000;
/** The brand's prompts read to tell what it covers. */
const PROMPTS_READ = 1000;
/** A prompt holding this share of a query's words covers it (gsc-suggestions' COVERAGE_OVERLAP). */
const PROMPT_OVERLAP = 0.6;
/** Pages about the brand itself: their subject is never a topic. */
const ABOUT_SEGMENTS = new Set([
  'about',
  'about-us',
  'contact',
  'contact-us',
  'hakkimizda',
  'iletisim',
]);

/** The same model as the refresh's topic research (routes/topics.js). */
const namingModel = () => process.env.TOPIC_SUGGESTION_MODEL || 'google/gemini-3-flash-preview';

/**
 * Whether the brand covers a query or a page's subject already: a topic
 * name it has or decided on covers it (coversText), or one of its prompts
 * holds most of its words. An empty text counts as covered: nothing in it
 * to suggest.
 *
 * @param {{ names?: string[], prompts?: string[] }} input
 * @returns {(text: string) => boolean}
 */
export function coverageOf({ names = [], prompts = [] }) {
  const nameWords = names.map(topicWords).filter((words) => words.length);
  const promptWords = prompts.map(topicWords).filter((words) => words.length);
  return (text) => {
    const words = topicWords(text);
    if (!words.length) return true;
    if (nameWords.some((name) => coversText(name, words))) return true;
    return promptWords.some(
      (prompt) =>
        words.filter((w) => prompt.some((p) => sameWord(w, p))).length / words.length >=
        PROMPT_OVERLAP,
    );
  };
}

const compact = (text) => foldText(text).replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The brand's own name, as a search or a page title writes it: its name
 * and its domain's first label, without spaces ("Acme Coffee" →
 * "acmecoffee", acme.com → "acme").
 */
export function brandTerms(brandName, domain) {
  const label = String(domain ?? '')
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split(/[./]/)[0];
  return [...new Set([compact(brandName), compact(label)])].filter((term) => term.length >= 3);
}

/**
 * True when a text names the brand: a search for it ("acme login") is
 * about the brand, not a topic. A term of 4 letters or more is found inside
 * the words run together; a shorter one only as a word of its own.
 */
export function namesBrand(text, terms) {
  const joined = compact(text);
  const words = foldText(text).split(/[^\p{L}\p{N}]+/u);
  return terms.some((term) => (term.length >= 4 ? joined.includes(term) : words.includes(term)));
}

/** The words of a page's address: its last part ("/kategori/cocuk-pantolon" → "cocuk pantolon"). */
export function pathWords(path) {
  let raw = String(path ?? '').split(/[?#]/)[0];
  try {
    raw = decodeURIComponent(raw);
  } catch {
    /* read as written */
  }
  const last = raw.split('/').filter(Boolean).at(-1) ?? '';
  return last
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[-_+]+/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A page whose subject can be a topic: not the home page, the brand's own or a transactional one. */
export function isTopicPage(path) {
  if (isExcludedPath(path)) return false;
  const segments = String(path ?? '')
    .split(/[?#]/)[0]
    .split('/')
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  return segments.length > 0 && !segments.some((s) => ABOUT_SEGMENTS.has(s));
}

/**
 * A page's title without the brand's part ("Kids trousers | Acme" → "Kids
 * trousers"): a part naming the brand in two words or fewer is the site's
 * name, not the page's subject. null when nothing is left.
 */
export function cleanTitle(title, terms) {
  const parts = String(title ?? '')
    .split(/\s+[|–—-]\s+|\s*\|\s*/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .filter((part) => !(namesBrand(part, terms) && topicWords(part).length <= 2));
  return parts.join(' – ') || null;
}

const sinceDay = () => new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);

/** The site's Google queries with real impressions, most first (gsc-suggestions' RPC). */
async function readQueries(brandId, since) {
  const { data, error } = await supabaseAdmin.rpc('gsc_candidate_queries', {
    p_brand_id: brandId,
    p_since: since,
    p_min_impressions: MIN_IMPRESSIONS,
  });
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((row) => ({ query: String(row.query ?? '').trim(), impressions: Number(row.impressions) }))
    .filter((row) => row.query && row.impressions >= MIN_IMPRESSIONS);
}

/** The site's landing pages and their sessions over the window, busiest first. */
async function readPages(brandId, since) {
  const { data, error } = await supabaseAdmin
    .from('ga_page_stats')
    .select('landing_page, sessions')
    .eq('brand_id', brandId)
    .gte('date', since)
    .order('sessions', { ascending: false })
    .limit(PAGE_ROWS);
  if (error) throw new Error(error.message);
  return aggregateByPage(data, ['sessions'])
    .map((row) => ({ page: row.landing_page, sessions: row.sessions }))
    .sort((a, b) => b.sessions - a.sessions);
}

/** The texts of the brand's prompts, paused ones too; [] when they can't be read. */
async function readPromptTexts(brandId) {
  const { data, error } = await supabaseAdmin
    .from('prompts')
    .select('text, prompt_sets!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId)
    .limit(PROMPTS_READ);
  if (error) {
    logger.warn({ err: error, brandId }, '[topic-data-suggestions] prompts not read');
    return [];
  }
  return (data ?? []).map((row) => row.text).filter((text) => typeof text === 'string');
}

/**
 * The busiest pages no topic covers, each with its title when the page can
 * be read (its address's words otherwise). Without a domain there is
 * nothing to read, and a page is judged by its address.
 */
async function pageSubjects(pages, { domain, terms, covered }) {
  const shortlist = pages
    .filter((p) => p.sessions >= MIN_SESSIONS && isTopicPage(p.page))
    .filter((p) => pathWords(p.page) && !covered(pathWords(p.page)))
    .slice(0, PAGE_SHORTLIST);
  const summaries = await Promise.all(
    shortlist.map((p) => (domain ? readPage(toAbsoluteUrl(domain, p.page)) : null)),
  );
  return shortlist
    .map((p, i) => {
      const title = cleanTitle(summaries[i]?.title || summaries[i]?.h1, terms);
      return title ? { ...p, title } : p;
    })
    .filter((p) => !covered(p.title ?? pathWords(p.page)));
}

const namingSchema = z.object({
  searchTopics: z.array(
    z.object({
      name: z
        .string()
        .describe(
          'A short topic name: a category or area of 1-3 words, never a question or a sentence',
        ),
      searches: z.array(z.number().int()).describe('The numbers of the searches it covers'),
    }),
  ),
  pageTopics: z.array(
    z.object({
      name: z
        .string()
        .describe(
          'A short topic name: a category or area of 1-3 words, never a question or a sentence',
        ),
      pages: z.array(z.number().int()).describe('The numbers of the pages it covers'),
    }),
  ),
});

/** The naming call's prompt: the numbered searches and pages, and the rules. */
export function namingPrompt({ brandName, langName, queries, pages, avoid }) {
  const lines = [
    `Name AEO tracking topics for "${brandName}" from its own website data below: topics it should track in AI answers.`,
    SHORT_TOPIC_RULE,
  ];
  if (queries.length) {
    lines.push(
      '',
      `SEARCHES: what people searched on Google when its site showed up (Search Console, last ${WINDOW_DAYS} days), numbered:`,
      ...queries.map(
        (q, i) => `  ${i + 1}. ${JSON.stringify(q.query)} (${q.impressions} impressions)`,
      ),
      `In searchTopics, group them into at most ${MAX_GSC_TOPICS} topics, most impressions first, each with the numbers of the searches it covers.`,
    );
  }
  if (pages.length) {
    lines.push(
      '',
      `PAGES: pages of its site people visit (Google Analytics, last ${WINDOW_DAYS} days), numbered:`,
      ...pages.map(
        (p, i) =>
          `  ${i + 1}. ${JSON.stringify(p.page)}${p.title ? ` titled ${JSON.stringify(p.title)}` : ''} (${p.sessions} visits)`,
      ),
      `In pageTopics, name at most ${MAX_GA_TOPICS} topics for what these pages are about, busiest first, each with the numbers of the pages it covers.`,
    );
  }
  lines.push(
    '',
    `Skip searches and pages about "${brandName}" itself (its name, an account, contact, jobs) and any whose subject you can't tell: fewer topics, or none, rather than a vague one. Never use the name "${brandName}" in a topic. Each topic is a single concept: never two ideas joined with "and" or "&".`,
    formatAvoidNames(avoid),
    `Write every topic name in ${langName}.`,
  );
  return lines.join('\n');
}

/**
 * The model's topics with their evidence, best first: each keeps the items
 * (searches or pages, numbered from 1) it named that no earlier topic took,
 * and stands on the strongest of them (`weight`). A topic with none, an
 * empty name, a name of the brand's, or one the brand has or this list
 * already holds is dropped.
 */
export function pickNamed({ named, refs, items, weight, limit, terms, takenNames }) {
  const used = new Set();
  const picked = [];
  for (const topic of named ?? []) {
    const name = boundedTopicName(topic?.name);
    if (!name || namesBrand(name, terms)) continue;
    if ([...takenNames, ...picked.map((p) => p.name)].some((n) => sameTopicName(n, name))) continue;
    const mine = [...new Set(topic[refs] ?? [])]
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= items.length && !used.has(n))
      .map((n) => {
        used.add(n);
        return items[n - 1];
      });
    if (!mine.length) continue;
    const best = mine.reduce((a, b) => (b[weight] > a[weight] ? b : a));
    picked.push({ name, best });
  }
  return picked.sort((a, b) => b.best[weight] - a.best[weight]).slice(0, limit);
}

/**
 * Topics from the brand's Search Console and GA4 data, Search Console's
 * first: `{ name, source: 'gsc', query, impressions }` and
 * `{ name, source: 'ga', page, title?, sessions }`. [] for a brand without
 * either, when nothing is left uncovered, or on any failure.
 *
 * @param {string} brandId
 * @param {{ brandName: string, language?: string, domain?: string,
 *   takenNames?: string[], alsoSuggested?: string[] }} input `takenNames`:
 *   the brand's topics and decided suggestions, never suggested again;
 *   `alsoSuggested`: the refresh's other topics (the catalog's), whose
 *   searches and pages aren't named twice.
 */
export async function getDataTopicCandidates(
  brandId,
  { brandName, language, domain, takenNames = [], alsoSuggested = [] },
) {
  try {
    const since = sinceDay();
    // One source failing to read still leaves the other's topics.
    const unread = (source) => (err) => {
      logger.warn({ err, brandId }, `[topic-data-suggestions] ${source} not read`);
      return [];
    };
    const [queryRows, pageRows] = await Promise.all([
      readQueries(brandId, since).catch(unread('Search Console')),
      readPages(brandId, since).catch(unread('GA4 pages')),
    ]);
    if (!queryRows.length && !pageRows.length) return [];

    const covered = coverageOf({
      names: [...takenNames, ...alsoSuggested],
      prompts: await readPromptTexts(brandId),
    });
    const terms = brandTerms(brandName, domain);
    const queries = queryRows
      .filter((q) => !namesBrand(q.query, terms) && !covered(q.query))
      .slice(0, QUERY_SHORTLIST);
    const pages = await pageSubjects(pageRows, { domain, terms, covered });
    if (!queries.length && !pages.length) return [];

    const { object } = await withRetry(
      () =>
        generateObject({
          model: resolveModel(namingModel()),
          schema: namingSchema,
          prompt: namingPrompt({
            brandName,
            langName: getLanguageName(language),
            queries,
            pages,
            avoid: takenNames,
          }),
        }),
      { attempts: 2, baseDelayMs: 500, label: 'topic-data-naming' },
    );

    const taken = [...takenNames, ...alsoSuggested];
    const fromSearches = pickNamed({
      named: object.searchTopics,
      refs: 'searches',
      items: queries,
      weight: 'impressions',
      limit: MAX_GSC_TOPICS,
      terms,
      takenNames: taken,
    });
    const fromPages = pickNamed({
      named: object.pageTopics,
      refs: 'pages',
      items: pages,
      weight: 'sessions',
      limit: MAX_GA_TOPICS,
      terms,
      takenNames: [...taken, ...fromSearches.map((t) => t.name)],
    });
    return [
      ...fromSearches.map(({ name, best }) => ({
        name,
        source: 'gsc',
        query: best.query,
        impressions: best.impressions,
      })),
      ...fromPages.map(({ name, best }) => ({
        name,
        source: 'ga',
        page: best.page,
        ...(best.title && { title: best.title }),
        sessions: best.sessions,
      })),
    ];
  } catch (err) {
    logger.error({ err, brandId }, '[topic-data-suggestions] topics from GSC and GA not made');
    return [];
  }
}
