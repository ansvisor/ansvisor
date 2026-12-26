import * as cheerio from 'cheerio';
import { faqInHtml } from '../content-page-checks.js';
import { jsonLdText } from '../cms/webflow-items.js';
import { htmlToRichText } from '../cms/contentful-richtext.js';
import { faqHtml, faqJsonLd, itemsHtml } from './render.js';

/**
 * A FAQ put into what a page's field holds already (Content › FAQs, #3867):
 * added after its words, or to the FAQ it has. The only thing ever taken out
 * is a question Ansvisor itself put there earlier (`earlier`, by its exact
 * words). A field with anything these steps might lose (an embed, an image,
 * a component) isn't written at all: SendError 'complex_body'.
 */

/** Why a page's FAQ couldn't be put in its site's draft; the code is what a person is told by. */
export class SendError extends Error {
  /**
   * @param {'no_connection'|'no_item'|'several_items'|'no_field'|'complex_body'|'conflict'|
   *   'refused'|'unreachable'|'shopify_full'|'nothing_ready'|'failed'} code
   */
  constructor(code, message = code) {
    super(message);
    this.name = 'SendError';
    this.code = code;
  }
}

/** What a rich text field may hold to be written back: text with its plain formatting. */
const SIMPLE = new Set(
  'p h1 h2 h3 h4 h5 h6 ul ol li a strong b em i u s sup sub br blockquote hr'.split(' '),
);

const squash = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** The html with the questions in it: { html }, `asFaq` when the whole field is the FAQ. */
export function mergeHtml(html, { heading, items, earlier = [], asFaq = false }) {
  const before = String(html ?? '');
  const $ = cheerio.load(before, null, false);
  const tags = $('*').toArray();
  const odd = $.root()
    .contents()
    .toArray()
    .some((n) => n.type !== 'tag' && n.type !== 'text');
  if (odd || tags.some((el) => el.type !== 'tag' || !SIMPLE.has(el.name.toLowerCase()))) {
    throw new SendError('complex_body');
  }
  // Ansvisor's own earlier questions, each with the answer under it.
  const own = new Set(earlier.map(squash));
  let removed = false;
  for (const h3 of $('h3').toArray()) {
    if (!own.has(squash($(h3).text()))) continue;
    const answer = $(h3).next('p');
    answer.remove();
    const h2 = $(h3).prev('h2');
    const alone = h2.length && (!$(h3).next().length || $(h3).next().is('h1, h2'));
    $(h3).remove();
    // The heading goes with the last question under it.
    if (alone) h2.remove();
    removed = true;
  }
  const asked = new Set(
    $('h3')
      .toArray()
      .map((el) => squash($(el).text())),
  );
  const added = items.filter((i) => !asked.has(squash(i.question)));
  if (!added.length && !removed) return before;
  const kept = removed ? $.html() : before;
  if (!added.length) return kept;
  if (asFaq) return `${kept}${itemsHtml(added)}`;
  const faq = faqInHtml(kept);
  if (faq) {
    faq.$(faq.last).after(itemsHtml(added));
    return faq.$.html();
  }
  return `${kept}${faqHtml(heading, added)}`;
}

const nodeText = (node) =>
  node?.nodeType === 'text'
    ? String(node.value ?? '')
    : (node?.content ?? []).map(nodeText).join('');

/** The same for a Contentful rich text document: its other nodes stay as they are. */
export function mergeRichText(document, { heading, items, earlier = [], asFaq = false }) {
  const content = Array.isArray(document?.content) ? [...document.content] : [];
  const own = new Set(earlier.map(squash));
  const is = (node, type) => node?.nodeType === type;
  for (let i = content.length - 1; i >= 0; i -= 1) {
    if (!is(content[i], 'heading-3') || !own.has(squash(nodeText(content[i])))) continue;
    content.splice(i, is(content[i + 1], 'paragraph') ? 2 : 1);
    const next = content[i];
    if (is(content[i - 1], 'heading-2') && (!next || /^heading-[12]$/.test(next.nodeType))) {
      content.splice(i - 1, 1);
    }
  }
  const asked = new Set(content.filter((n) => is(n, 'heading-3')).map((n) => squash(nodeText(n))));
  const added = items.filter((i) => !asked.has(squash(i.question)));
  if (added.length) {
    const nodes = (html) => htmlToRichText(html).document.content;
    // The page's own FAQ: the last section asking two questions or more.
    let end = -1;
    for (let i = 0; i < content.length && !asFaq; i += 1) {
      if (!is(content[i], 'heading-2')) continue;
      let stop = i + 1;
      while (stop < content.length && !/^heading-[12]$/.test(content[stop].nodeType)) stop += 1;
      const questions = content
        .slice(i + 1, stop)
        .filter((n) => is(n, 'heading-3') && /[?؟？]\s*$/.test(nodeText(n)));
      if (questions.length >= 2) end = stop;
    }
    if (end >= 0) content.splice(end, 0, ...nodes(itemsHtml(added)));
    else content.push(...nodes(asFaq ? itemsHtml(added) : faqHtml(heading, added)));
  }
  return { ...document, nodeType: 'document', data: document?.data ?? {}, content };
}

/**
 * The field's structured data with the questions in its FAQPage, as text;
 * null when it can't be read, so it is left alone.
 */
export function mergeJsonLd(value, { items, earlier = [] }) {
  const text = String(value ?? '').trim();
  if (!text) return jsonLdText([faqJsonLd(items)]);
  let blocks;
  try {
    blocks = [JSON.parse(text)].flat();
  } catch {
    return null;
  }
  if (!blocks.every((b) => b && typeof b === 'object')) return null;
  const graph =
    blocks.length === 1 && Array.isArray(blocks[0]['@graph']) ? blocks[0]['@graph'] : null;
  const list = graph ?? blocks;
  const at = list.findIndex((b) => [b?.['@type']].flat().includes('FAQPage'));
  const [page] = [faqJsonLd(items)];
  const names = new Set([...earlier, ...items.map((i) => i.question)].map(squash));
  const next = [...list];
  if (at < 0) next.push(page);
  else {
    const theirs = [list[at].mainEntity ?? []]
      .flat()
      .filter((q) => q && !names.has(squash(q.name)));
    next[at] = { ...list[at], mainEntity: [...theirs, ...page.mainEntity] };
  }
  return jsonLdText(graph ? [{ ...blocks[0], '@graph': next }] : next);
}

/** A field that is the page's FAQ, by its name. */
const FAQ_FIELD = /(^|[^a-z])(faqs?|sss)([^a-z]|$)|sikca|frequently|questions?-?(and|&)-?answers?/i;

/**
 * Where a page's FAQ goes among its fields: the rich text field named for
 * one, the one Settings maps to a page's body, or the only rich text field
 * there is. With more than one and none said, nothing is guessed.
 *
 * @param {Array<{ id: string, name: string }>} rich the fields that take rich text
 */
export function faqField(rich, mapped = null) {
  const named = rich.filter((f) => FAQ_FIELD.test(`${f.id} ${f.name}`));
  if (named.length === 1) return { ...named[0], asFaq: true };
  const body = rich.find((f) => f.id === mapped) ?? (rich.length === 1 ? rich[0] : null);
  if (!body) throw new SendError('no_field');
  return { ...body, asFaq: false };
}
