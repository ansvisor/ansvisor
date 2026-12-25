import * as cheerio from 'cheerio';
import { factText } from '../brand-facts.js';
import { fetchPage } from '../safe-fetch.js';
import { parseHead } from '../site-pages.js';
import { clip, questionText, sameQuestion } from './text.js';

/**
 * A live page as Content › FAQs reads it (#3867): its words, and the
 * questions it answers already. Read only through safe-fetch, on the
 * brand's own site (the caller checks the address).
 */

/** Words of the page given to the model at most. */
export const PAGE_TEXT_CHARS = 14_000;
/** A page with fewer words than this says nothing to answer from (a shell filled by script). */
export const MIN_TEXT_CHARS = 200;
/** Questions read from a page at most. */
const MAX_READ = 60;
/** Where a page asks its questions, when it has no FAQPage data. */
const ASKED_IN = 'summary, dt, h2, h3, h4, h5, h6, button';
/** The parts of a page that aren't its own. */
const FRAME = 'nav, header, footer, script, style, noscript, template';

/** Every node of a page's JSON-LD, the nested ones too. */
function* nodesOf(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return;
  if (Array.isArray(value)) {
    for (const item of value) yield* nodesOf(item, depth + 1);
    return;
  }
  yield value;
  for (const key of Object.keys(value)) yield* nodesOf(value[key], depth + 1);
}

const isType = (node, type) => [node['@type']].flat().includes(type);

/** The questions of the page's FAQPage data. */
function structuredQuestions($) {
  const found = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    let data;
    try {
      data = JSON.parse($(el).text());
    } catch {
      return;
    }
    for (const node of nodesOf(data)) {
      if (!isType(node, 'FAQPage')) continue;
      for (const q of [node.mainEntity].flat()) if (q?.name) found.push(String(q.name));
    }
  });
  return found;
}

/**
 * The questions a page answers already: its FAQPage data's, and the ones its
 * headings, details and buttons ask outside its header, menu and footer. One
 * such heading alone ("Need help?") is no FAQ.
 */
export function questionsOnPage(html) {
  const $ = cheerio.load(String(html ?? ''));
  const structured = structuredQuestions($);
  $(FRAME).remove();
  const asked = $(ASKED_IN)
    .toArray()
    .map((el) => questionText($(el).text()))
    .filter((q) => q && q.length >= 12);
  const kept = [];
  for (const raw of [...structured, ...(structured.length || asked.length > 1 ? asked : [])]) {
    const text = clip(raw, 300);
    if (!text || kept.some((k) => k === text || sameQuestion(k, text))) continue;
    kept.push(text);
    if (kept.length >= MAX_READ) break;
  }
  return kept;
}

/**
 * The page read: its title, words and questions. Throws safe-fetch's error,
 * or one with code 'http_error' for a page that isn't there.
 */
export async function readPage(url, { fetcher = fetchPage, allowUrl } = {}) {
  const res = await fetcher(url, { truncate: true, ...(allowUrl ? { allowUrl } : {}) });
  if (res.status < 200 || res.status >= 300) {
    const err = new Error(`The page answered ${res.status}`);
    err.code = 'http_error';
    throw err;
  }
  const head = parseHead(res.html);
  return {
    url: res.url,
    title: head.h1 || head.title || '',
    text: factText(res.html).slice(0, PAGE_TEXT_CHARS),
    questions: questionsOnPage(res.html),
    html: res.html,
  };
}
