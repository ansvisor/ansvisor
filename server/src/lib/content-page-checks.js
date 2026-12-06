import * as cheerio from 'cheerio';
import { z } from 'zod';

/**
 * Two deterministic checks over a page the Content Agent wrote (owner
 * request 2026-12-02, after a live test): body headings are natural and
 * short, never a long prompt or fan-out pasted in as it was (a natural
 * question is fine: it helps AI match answers), and no sentence tells the
 * reader to go and check the sources. The prompt asks for both; this checks.
 */

/* ---------- Headings ---------- */

const QUESTION_END = /[?？]\s*$/u;
const FAQ_NAME = /\b(?:faq|frequently asked|sık sorulan|questions?|sorular)\b/iu;

/** Whether a heading is written as a question. */
export const isQuestionHeading = (text) => QUESTION_END.test(String(text ?? '').trim());

/** A heading longer than this that copies a question is too long to be natural. */
export const HEADING_COPY_MIN = 70;

const words = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Whether a heading is a prompt or fan-out pasted in: longer than
 * HEADING_COPY_MIN and, in words, the question itself, or holding it ("Step 2:
 * the question"), or most of it.
 */
export function copiesQuestion(heading, questions = []) {
  const h = words(heading);
  if (String(heading ?? '').trim().length <= HEADING_COPY_MIN || !h) return false;
  const hw = new Set(h.split(' '));
  return questions.some((q) => {
    const w = words(q);
    if (w.length < 20) return false;
    if (h.includes(w) || w.includes(h)) return true;
    const qw = w.split(' ');
    return qw.filter((x) => hw.has(x)).length / qw.length >= 0.85;
  });
}

/** How many body H2s may be questions: at most a third (round down), 1 with two or more. */
export const maxQuestionH2s = (count) => (count >= 2 ? Math.max(1, Math.floor(count / 3)) : 0);

/** Positions (in `texts`, the body H2s) of the questions beyond the cap: the last ones. */
export function excessQuestionIndexes(texts) {
  const asked = texts
    .map((t, i) => (/\?\s*$/.test(String(t ?? '')) ? i : -1))
    .filter((i) => i >= 0);
  return new Set(asked.slice(maxQuestionH2s(texts.length)));
}

/** The body headings of a page object to rewrite (a pasted prompt, or a question beyond the cap): [{ index, text }]. */
export function copiedSectionHeadings(page, questions = []) {
  const all = (page.sections ?? []).map((s, index) => ({
    index,
    text: String(s.heading ?? '').trim(),
  }));
  const extra = excessQuestionIndexes(all.map((h) => h.text));
  const found = all.filter((h) => copiesQuestion(h.text, questions) || extra.has(h.index));
  // The title (index -1) is never a question.
  const title = String(page.title ?? '').trim();
  return /\?\s*$/.test(title) ? [{ index: -1, text: title }, ...found] : found;
}

/**
 * The page's FAQ in its HTML: the last H2 whose H3s are mostly questions (or
 * that is named like a FAQ), and its items. Null with none. `last` is the
 * section's last element: where more questions go.
 */
export function faqInHtml(html, loaded = null) {
  const $ = loaded ?? cheerio.load(String(html ?? ''), null, false);
  for (const h2 of $.root().children('h2').toArray().reverse()) {
    const items = [];
    const section = [];
    let current = null;
    for (let next = $(h2).next(); next.length && !next.is('h2'); next = next.next()) {
      section.push(next[0]);
      if (next.is('h3')) {
        current = { question: next.text().trim(), answer: [] };
        items.push(current);
      } else if (current && next.is('p')) current.answer.push(next.text().trim());
    }
    const asked = items.filter((i) => isQuestionHeading(i.question)).length;
    if (items.length >= 2 ? asked * 2 >= items.length : FAQ_NAME.test($(h2).text())) {
      return {
        $,
        h2,
        section,
        last: section.length ? section[section.length - 1] : h2,
        heading: $(h2).text().trim(),
        items: items.map((i) => ({ question: i.question, answer: i.answer.join(' ') })),
      };
    }
  }
  return null;
}

/** The body headings (H2 and H3 outside the FAQ) of a loaded page that copy a prompt or fan-out: [{ index, text, el }]. */
function copiedIn($, questions) {
  const faq = faqInHtml('', $);
  const inFaq = new Set(faq ? [faq.h2, ...faq.section] : []);
  const body = $('h1, h2, h3')
    .toArray()
    .filter((el) => !inFaq.has(el));
  // H2 and H3 together share the cap; an H1 is never a question.
  const subs = body.filter((el) => el.tagName !== 'h1');
  const extra = excessQuestionIndexes(subs.map((el) => $(el).text().trim()));
  return body
    .filter(
      (el) =>
        copiesQuestion($(el).text(), questions) ||
        (el.tagName === 'h1' ? /\?\s*$/.test($(el).text()) : extra.has(subs.indexOf(el))),
    )
    .map((el, index) => ({ index, text: $(el).text().trim(), el }));
}

/** The body headings of a page's HTML that copy a prompt or fan-out: [{ index, text }]. */
export function copiedHtmlHeadings(html, questions = []) {
  return copiedIn(cheerio.load(String(html ?? ''), null, false), questions).map(
    ({ index, text }) => ({
      index,
      text,
    }),
  );
}

export const headingsSchema = z.object({
  headings: z.array(z.object({ index: z.number(), heading: z.string() })),
});

/** What asks the model to rewrite only these headings, as statements. */
export function headingsPrompt({ headings, context = '', language = '' }) {
  return `These headings of a web page are a search or prompt pasted in as it was, or questions where the page has too many. Rewrite each one as a short statement heading (at most 70 characters, not a question, no question mark) in the brand's voice, as a person would title that section: "Pique knit's standout features". Keep the topic and any product or brand names exactly as they are. Never paste the original text, and no "Step N:" before it.\n\n${headings.map((h) => `${h.index}: ${h.text}`).join('\n')}\n${context ? `\nThe page, for context:\n${context}\n` : ''}\nReturn every heading by its number.\n\nWrite in ${language || "the page's language"}.`;
}

/** The answer's headings that are usable: a known number, a statement, one line. */
function usable(answer, valid, questions, max = 90) {
  const out = new Map();
  for (const item of answer?.headings ?? []) {
    const text = String(item?.heading ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      valid.has(item?.index) &&
      text &&
      text.length <= max &&
      !/\?\s*$/.test(text) &&
      !copiesQuestion(text, questions)
    ) {
      out.set(item.index, text);
    }
  }
  return out;
}

/** A page object with the answer's headings in the sections it named. */
export function applyPageHeadings(page, answer, questions = []) {
  const found = copiedSectionHeadings(page, questions);
  const next = usable(answer, new Set(found.map((h) => h.index)), questions);
  if (!next.size) return page;
  return {
    ...page,
    ...(next.has(-1) ? { title: next.get(-1) } : {}),
    sections: page.sections.map((s, i) => (next.has(i) ? { ...s, heading: next.get(i) } : s)),
  };
}

/** HTML with the answer's headings in the headings it named. */
export function applyHtmlHeadings(html, answer, questions = []) {
  const $ = cheerio.load(String(html ?? ''), null, false);
  const found = copiedIn($, questions);
  const next = usable(answer, new Set(found.map((h) => h.index)), questions);
  if (!next.size) return html;
  for (const h of found) if (next.has(h.index)) $(h.el).text(next.get(h.index));
  return $.html();
}

/* ---------- Lines that talk to the writer, not the reader ---------- */

/**
 * Sentences that send the reader off to check the sources (Turkish and
 * English). Kept short on purpose: add a pattern only for a line seen in a
 * real page, with a test.
 */
export const META_PATTERNS = [
  // "kaynaklarına bakın", "kaynaklarından doğrulayın", "kaynağı kontrol edin"
  /kaynak[\p{L}]*\s+(?:bak[ıi]n[ıi]?z?|başvurun|danışın|doğrulay[ıi]n[ıi]?z?|kontrol edin|teyit edin)/iu,
  // "üreticiden/markadan teyit edin", "marka ile doğrulayın"
  /(?:üretici|marka)[\p{L}]*\s+(?:ile\s+)?(?:doğrulay[ıi]n|teyit edin|kontrol edin)/iu,
  // "check the brand's own sources", "consult the manufacturer's website"
  /\b(?:check|consult|see|refer to|verify (?:with|against|on|using|from))\s+(?:the\s+)?(?:brand|manufacturer|company|official|retailer)(?:['’]s)?\s+(?:own\s+)?(?:sources?|websites?|sites?|materials|pages?)\b/i,
  // "verify with the manufacturer", "confirm directly with the brand"
  /\b(?:verify|confirm)\b[^.!?]{0,40}\b(?:with|via|through)\s+(?:the\s+)?(?:brand|manufacturer|retailer|seller)\b/i,
  // "only from the brand's own sources"
  /\b(?:verify|confirm|check)\b[^.!?]{0,60}\b(?:own|official)\s+sources\b/i,
];

/** Whether a sentence is one of those lines. */
export const isMetaSentence = (sentence) => META_PATTERNS.some((re) => re.test(sentence));

/** A text without those sentences ('' when nothing is left). */
export function withoutMetaSentences(text) {
  const value = String(text ?? '');
  if (!META_PATTERNS.some((re) => re.test(value))) return value;
  return value
    .split(/(?<=[.!?…])\s+/u)
    .filter((s) => !isMetaSentence(s))
    .join(' ')
    .trim();
}

/** A page object without those sentences: an emptied paragraph, bullet or FAQ item goes. */
export function dropMetaLines(page) {
  const fix = (list) => (list ?? []).map(withoutMetaSentences).filter((t) => t.trim());
  return {
    ...page,
    intro: fix(page.intro),
    sections: (page.sections ?? []).map((s) => ({
      ...s,
      paragraphs: fix(s.paragraphs),
      bullets: fix(s.bullets),
    })),
    faq: (page.faq ?? [])
      .map((item) => ({ ...item, answer: withoutMetaSentences(item.answer) }))
      .filter((item) => item.answer.trim()),
  };
}

/** HTML without those sentences, in paragraphs and items that are plain text; a link-carrying one goes only whole. */
export function dropMetaLinesHtml(html) {
  const source = String(html ?? '');
  if (!META_PATTERNS.some((re) => re.test(source))) return source;
  const $ = cheerio.load(source, null, false);
  $('p, li').each((_, el) => {
    const $el = $(el);
    if ($el.find('p, ul, ol, table').length) return;
    const text = $el.text();
    if (!META_PATTERNS.some((re) => re.test(text))) return;
    if ($el.children().length) {
      if (isMetaSentence(text.trim()) || !withoutMetaSentences(text).trim()) $el.remove();
      return;
    }
    const left = withoutMetaSentences(text);
    if (left.trim()) $el.text(left);
    else $el.remove();
  });
  return $.html();
}
