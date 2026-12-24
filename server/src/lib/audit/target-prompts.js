/**
 * A page's Target prompts (Action Center plan, PR 6): the tracked prompts
 * aimed at the page, whether the page answers each and where, and the
 * suggested prompts not tracked yet that fit it. Pure: the route reads the
 * rows (routes/audits.js, GET /:id/target-prompts) and this decides what
 * they add up to.
 *
 * Nothing waits for AI answers: which prompts are aimed at the page and
 * whether it answers them come from words (page-matching.js tokens), so the
 * list shows on day 1; visibility counts whatever answers there are.
 *
 * - Aimed at the page: a prompt linked to it in prompt_target_urls, or one
 *   with no target URL whose closest site page is this one, by the rule the
 *   Opportunities inbox routes prompts with (opportunities.js
 *   promptPageUrls). The page open is matched on its title, first heading,
 *   address, description and its other headings.
 * - Does it answer: read from the outline its audit kept (page-outline.js).
 *   Yes when one section holds two thirds of the prompt's words, named by
 *   its heading; partly when the main content holds half of them, or two
 *   thirds only with the menus and footer; no otherwise. No outline (an
 *   audit from before 00604): no verdict.
 * - Suggested: the brand's open prompt_suggestions that fit the page: its
 *   Analytics landing page is this page, a heading or the title shares two
 *   of its words, a label (its topic; on a store also its catalog category
 *   or product) is in the title or headings, or the text holds two thirds
 *   of its words. Each comes with that reason and its monthly demand.
 */

import { fold, tokens } from '../page-matching.js';
import { pageKey } from './history.js';
import { opportunityKey, promptPageUrls, targetUrlsByPrompt } from './opportunities.js';

/** The kinds of site a brand can be (brands.site_type; app as the playbooks know it). */
export const SITE_TYPE_KEYS = ['ecommerce', 'b2b', 'b2c', 'app'];

/** A brand's site type as this reads it; null (neutral wording) for none or another value. */
export function siteTypeOf(value) {
  return SITE_TYPE_KEYS.includes(value) ? value : null;
}

/** Aimed prompts listed; the rest are counted. */
export const MAX_AIMED = 30;
/** Suggested prompts listed; the rest are counted. */
export const MAX_SUGGESTED = 10;
/** Other tracked prompts offered to aim at the page. */
export const MAX_OTHERS = 500;
/** Words named as missing under a partly or a no. */
const MAX_MISSING = 3;

/** Two thirds of a prompt's words, at least one. */
const twoThirds = (k) => Math.max(1, Math.ceil((k * 2) / 3));
/** Half of a prompt's words, at least one. */
const half = (k) => Math.max(1, Math.ceil(k / 2));
/** Shared words that tie a page part to a prompt: two, or all of a shorter prompt's. */
const tie = (k) => Math.min(2, k);

/**
 * A prompt's words worth matching, each once, as written and as its stem
 * (page-matching.js tokens): "Koşu ayakkabısı numarası" → koşu/kosu,
 * ayakkabısı/ayakkab, numarası/numaras.
 */
export function promptWords(text) {
  const words = [];
  const seen = new Set();
  for (const raw of String(text ?? '').match(/[\p{L}\p{N}]+/gu) || []) {
    const [stem] = tokens(raw);
    if (!stem || seen.has(stem)) continue;
    seen.add(stem);
    words.push({ word: raw, stem });
  }
  return words;
}

const countIn = (stems, set) => stems.filter((s) => set.has(s)).length;

const spotOf = (section) =>
  section.heading
    ? { kind: 'heading', level: section.level, heading: section.heading }
    : { kind: 'intro' };

/**
 * Whether the page answers a prompt, and where.
 *
 * @param {string} promptText
 * @param {ReturnType<import('./page-outline.js').readOutline>} outline
 * @returns {{ answer: 'yes'|'partly'|'no'|null, spot: { kind: 'heading', level: number, heading: string } | { kind: 'intro' } | { kind: 'rest' } | null, missing: string[] }}
 */
export function pageAnswer(promptText, outline) {
  const words = promptWords(promptText);
  if (!outline || words.length === 0) return { answer: null, spot: null, missing: [] };
  const stems = words.map((w) => w.stem);
  const k = stems.length;

  let best = null;
  let bestCount = 0;
  let bestInHeading = 0;
  for (const section of outline.sections) {
    const count = countIn(stems, section.terms);
    const inHeading = section.heading ? countIn(stems, new Set(tokens(section.heading))) : 0;
    if (count > bestCount || (count === bestCount && count > 0 && inHeading > bestInHeading)) {
      best = section;
      bestCount = count;
      bestInHeading = inHeading;
    }
  }

  const main = new Set(outline.sections.flatMap((s) => [...s.terms]));
  const missing = words
    .filter((w) => !main.has(w.stem))
    .map((w) => w.word)
    .slice(0, MAX_MISSING);
  if (best && bestCount >= twoThirds(k)) {
    return { answer: 'yes', spot: spotOf(best), missing: [] };
  }
  if (countIn(stems, main) >= half(k)) {
    return { answer: 'partly', spot: best ? spotOf(best) : null, missing };
  }
  const anywhere = stems.filter((s) => main.has(s) || outline.rest.has(s)).length;
  if (anywhere >= twoThirds(k)) return { answer: 'partly', spot: { kind: 'rest' }, missing };
  return { answer: 'no', spot: null, missing };
}

const subheadings = (outline) =>
  (outline?.sections ?? []).filter((s) => s.heading && s.level > 1).map((s) => s.heading);

const firstH1 = (outline) =>
  (outline?.sections ?? []).find((s) => s.heading && s.level === 1)?.heading ?? null;

/**
 * The site's pages as the routing reads them, the page open among them: its
 * site_pages row (or its outline's title and first heading when the site's
 * pages don't list it), its other headings read with its description.
 */
export function routingPages(sitePages, pageUrl, outline) {
  const key = opportunityKey(pageUrl);
  const own = sitePages.find((p) => opportunityKey(p.url) === key);
  const page = {
    url: own?.url ?? pageUrl,
    title: own?.title ?? outline?.title ?? null,
    h1: own?.h1 ?? firstH1(outline),
    description: [own?.description, ...subheadings(outline)].filter(Boolean).join(' ') || null,
  };
  return { page, pages: [...sitePages.filter((p) => p !== own), page] };
}

/** A page's address as words, as written and decoded ("/ko%C5%9Fu" and "/koşu"). */
function pathWords(url) {
  const path = pageKey(url)?.path ?? '';
  try {
    return `${path} ${decodeURIComponent(path)}`;
  } catch {
    return path;
  }
}

/** A page's words as the routing reads them: title, first heading, address and description. */
const routingTerms = (page) =>
  new Set(
    tokens(`${page.title ?? ''} ${page.h1 ?? ''} ${pathWords(page.url)} ${page.description ?? ''}`),
  );

const ANSWER_ORDER = { no: 0, partly: 1, yes: 2 };

/**
 * The tracked prompts aimed at the page, linked ones first, then those the
 * page answers least: what needs work first.
 *
 * @param {object} input
 * @param {string} input.pageUrl  the audited page (its final URL)
 * @param {Array<{ id: string, text: string }>} input.prompts  the brand's tracked prompts
 * @param {Array<{ prompt_id: string, url: string }>} input.targetUrls  their prompt_target_urls
 * @param {Array<{ url: string, title?: string|null, h1?: string|null, description?: string|null }>} input.sitePages
 * @param {ReturnType<import('./page-outline.js').readOutline>} input.outline
 * @param {Map<string, { mentioned: number, answers: number }>} [input.visibility]
 */
export function aimedPrompts({
  pageUrl,
  prompts = [],
  targetUrls = [],
  sitePages = [],
  outline = null,
  visibility = new Map(),
}) {
  const key = opportunityKey(pageUrl);
  if (!key) return { rows: [], total: 0, ids: [] };
  const targets = targetUrlsByPrompt(targetUrls);
  const { page, pages } = routingPages(sitePages, pageUrl, outline);
  const terms = routingTerms(page);

  const rows = [];
  for (const prompt of prompts) {
    let source = null;
    if (targets.has(prompt.id)) {
      if (targets.get(prompt.id).some((url) => opportunityKey(url) === key)) source = 'linked';
    } else if (countIn(tokens(prompt.text), terms) >= 2) {
      // Two shared words: candidatePages' own floor, so no other prompt can route here.
      const urls = promptPageUrls(
        { prompt_id: prompt.id, prompt_text: prompt.text },
        targets,
        pages,
      );
      if (urls.some((url) => opportunityKey(url) === key)) source = 'matched';
    }
    if (!source) continue;
    rows.push({
      promptId: prompt.id,
      text: prompt.text,
      source,
      ...pageAnswer(prompt.text, outline),
      visibility: visibility.get(prompt.id) ?? { mentioned: 0, answers: 0 },
    });
  }

  rows.sort(
    (a, b) =>
      (a.source === 'linked' ? 0 : 1) - (b.source === 'linked' ? 0 : 1) ||
      (ANSWER_ORDER[a.answer] ?? 3) - (ANSWER_ORDER[b.answer] ?? 3) ||
      a.text.localeCompare(b.text),
  );
  return {
    rows: rows.slice(0, MAX_AIMED),
    total: rows.length,
    ids: rows.map((r) => r.promptId),
  };
}

/** The brand's other tracked prompts, to aim one at the page, by text. */
export function otherPrompts(prompts = [], aimedIds = new Set()) {
  return prompts
    .filter((p) => !aimedIds.has(p.id))
    .map((p) => ({ id: p.id, text: p.text }))
    .sort((a, b) => a.text.localeCompare(b.text))
    .slice(0, MAX_OTHERS);
}

/**
 * Answers and those naming the brand, per prompt: prompt_results rows
 * ({ prompt_id, mention_count }) of the window.
 */
export function visibilityByPrompt(rows = []) {
  const byPrompt = new Map();
  for (const row of rows) {
    const v = byPrompt.get(row.prompt_id) ?? { mentioned: 0, answers: 0 };
    v.answers += 1;
    if (Number(row.mention_count) > 0) v.mentioned += 1;
    byPrompt.set(row.prompt_id, v);
  }
  return byPrompt;
}

/** A prompt's text as compared with the tracked ones: folded, spaces collapsed. */
export const textKey = (text) => fold(text).replace(/\s+/g, ' ').trim();

/**
 * A suggestion's labels a page can be matched on: its topic and, on a store,
 * its catalog category and product (ECOM-003, P-8). Other sites have no
 * catalog: their suggestions are matched on their words and topic alone.
 */
export function suggestionLabels(suggestion, siteType) {
  const labels = [];
  if (suggestion.topic_name) labels.push({ kind: 'topic', label: suggestion.topic_name });
  const data = suggestion.source_data ?? {};
  if (siteType === 'ecommerce') {
    if (typeof data.category === 'string' && data.category) {
      labels.push({ kind: 'category', label: data.category });
    }
    if (typeof data.product === 'string' && data.product) {
      labels.push({ kind: 'product', label: data.product });
    }
  }
  return labels;
}

/** Whether an Analytics suggestion's landing page (a path on the primary host) is this page. */
function isLandingPage(suggestion, pageUrl, primaryHost) {
  const landing = suggestion.source_data?.landingPage;
  if (typeof landing !== 'string' || !landing.startsWith('/')) return false;
  if (primaryHost)
    return opportunityKey(`https://${primaryHost}${landing}`) === opportunityKey(pageUrl);
  const path = (pageKey(pageUrl)?.path ?? '').toLowerCase();
  return path === (landing.replace(/\/+$/, '') || '/').toLowerCase();
}

/**
 * Why a suggestion fits the page, with a score to rank by, or null when it
 * doesn't. The strongest reason is kept.
 */
export function suggestionFit(suggestion, { pageUrl, primaryHost, page, outline, siteType }) {
  if (isLandingPage(suggestion, pageUrl, primaryHost))
    return { reason: { kind: 'analytics' }, score: 100 };
  const stems = promptWords(suggestion.suggested_text).map((w) => w.stem);
  const k = stems.length;
  if (k === 0) return null;

  const headed = (outline?.sections ?? []).filter((s) => s.heading);
  const titleTerms = new Set(tokens(`${page.title ?? ''} ${page.h1 ?? ''} ${pathWords(page.url)}`));
  const strong = new Set([...titleTerms, ...headed.flatMap((s) => tokens(s.heading))]);

  for (const { kind, label } of suggestionLabels(suggestion, siteType)) {
    if (kind === 'topic') continue;
    const labelTerms = tokens(label);
    if (labelTerms.length && labelTerms.every((t) => strong.has(t))) {
      return { reason: { kind, label }, score: 50 };
    }
  }

  const fits = [];
  for (const section of headed) {
    const shared = countIn(stems, new Set(tokens(section.heading)));
    if (shared >= tie(k)) {
      fits.push({
        reason: { kind: 'heading', level: section.level, heading: section.heading },
        score: 10 + shared * 3,
      });
    }
  }
  const inTitle = countIn(stems, titleTerms);
  if (inTitle >= tie(k)) fits.push({ reason: { kind: 'title' }, score: 9 + inTitle * 3 });
  const topic = suggestion.topic_name;
  const topicTerms = topic ? tokens(topic) : [];
  if (topicTerms.length && topicTerms.every((t) => strong.has(t)) && countIn(stems, strong) >= 1) {
    fits.push({ reason: { kind: 'topic', label: topic }, score: 6 });
  }
  if (outline) {
    const main = new Set(outline.sections.flatMap((s) => [...s.terms]));
    const inText = countIn(stems, main);
    if (inText >= Math.max(2, twoThirds(k))) fits.push({ reason: { kind: 'text' }, score: inText });
  }
  if (fits.length === 0) return null;
  return fits.reduce((a, b) => (b.score > a.score ? b : a));
}

/**
 * The brand's open suggestions that fit the page and aren't tracked yet,
 * best fit first, then most monthly demand.
 *
 * @param {object} input
 * @param {string} input.pageUrl
 * @param {string|null} [input.primaryHost]  the brand's primary host, for Analytics landing pages
 * @param {Array<{ id: string, suggested_text: string, topic_name?: string|null, est_volume?: number|null, source_data?: object|null }>} input.suggestions
 * @param {Set<string>} [input.trackedTexts]  textKey of the brand's prompts
 * @param {Array<{ url: string, title?: string|null, h1?: string|null, description?: string|null }>} [input.sitePages]
 * @param {ReturnType<import('./page-outline.js').readOutline>} [input.outline]
 * @param {'ecommerce'|'b2b'|'b2c'|'app'|null} [input.siteType]
 */
export function suggestedPrompts({
  pageUrl,
  primaryHost = null,
  suggestions = [],
  trackedTexts = new Set(),
  sitePages = [],
  outline = null,
  siteType = null,
}) {
  if (!opportunityKey(pageUrl)) return { rows: [], total: 0 };
  const { page } = routingPages(sitePages, pageUrl, outline);
  const seen = new Set();
  const rows = [];
  for (const suggestion of suggestions) {
    const key = textKey(suggestion.suggested_text);
    if (!key || trackedTexts.has(key) || seen.has(key)) continue;
    const fit = suggestionFit(suggestion, { pageUrl, primaryHost, page, outline, siteType });
    if (!fit) continue;
    seen.add(key);
    rows.push({
      suggestionId: suggestion.id,
      text: suggestion.suggested_text,
      reason: fit.reason,
      estVolume: suggestion.est_volume ?? null,
      score: fit.score,
    });
  }
  rows.sort(
    (a, b) =>
      b.score - a.score ||
      (b.estVolume ?? -1) - (a.estVolume ?? -1) ||
      a.text.localeCompare(b.text),
  );
  return {
    rows: rows.slice(0, MAX_SUGGESTED).map(({ score: _score, ...row }) => row),
    total: rows.length,
  };
}
