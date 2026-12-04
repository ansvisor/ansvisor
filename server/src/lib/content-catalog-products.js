import * as cheerio from 'cheerio';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { categoryPages, leafName } from './catalog/category-pages.js';
import { siteTypeOf } from './content-page-types.js';
import { foldLetters } from './letters.js';
import { logger } from './logger.js';
import { htmlBlockElement, productBlockHtml, productHref } from './shopping-blocks.js';
import {
  DETAILED_PRODUCTS,
  candidateProducts,
  offerOf,
  pickCategories,
  productScore,
  topicWords,
  withDetails,
} from './shopping-path.js';

/**
 * The brand's own catalog products in a page an online shop's writer
 * writes (owner request 2026-12-02: a store's article used none of its
 * products).
 *
 * Which products: the page's topic (shopping-path.js topicWords: its title
 * counts 3, the brief's keywords and the page's questions 2, its goal and
 * headings 1) scored against each live product of THIS brand's catalog:
 * the title twice, the product type once, the opening of the description
 * once (productScore), and one more for a product of a category the topic
 * names. A product that scores 0 is never taken, so a page that isn't about
 * what the shop sells gets none. Best first, ties by title then id, so the
 * same catalog gives the same list; the products that sell (a link, a
 * variant in stock, not refused by Merchant Center, offerOf) up to
 * MAX_CATALOG_PRODUCTS, at most MAX_PER_PRODUCT_TYPE of one product type
 * (diversify). A help, FAQ or policy page, or a topic that names no product
 * type of the catalog, gets none. The ones a shopping path's person kept come first
 * when they are in the list.
 *
 * The writer is told them by keys (P1, P2…), never by id: it picks keys,
 * and a key that isn't in the list is dropped. That is the guard for
 * rule 3 (a model's id never reaches the admin client): the list is read by
 * brand_id, and nothing the model writes is used to read anything.
 *
 * The cards are the editor's product block (shopping-blocks.js), a picture
 * and a name, the whole card a link, with NO price: prices change.
 */

export const MAX_CATALOG_PRODUCTS = 8;

/** Most cards of one product type (owner request 2026-12-02: 5 polos in every article). */
export const MAX_PER_PRODUCT_TYPE = 2;

/** Page types that answer a question or state a rule: no product cards. */
export const NO_CARDS_PAGE_TYPES = new Set(['docs_faq', 'help_faq', 'policy', 'definition']);

/**
 * Scored products (best first) with at most `cap` of each product type,
 * the best of every type first, then the second best of every type: by
 * rank in the type, then by the incoming order (score), so it stays
 * deterministic.
 */
export function diversify(scored, cap = MAX_PER_PRODUCT_TYPE) {
  const seen = new Map();
  return scored
    .map((s, i) => {
      const type = foldLetters(s.product.product_type ?? '').trim();
      const rank = seen.get(type) ?? 0;
      seen.set(type, rank + 1);
      return { s, i, rank };
    })
    .filter((x) => x.rank < cap)
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.s);
}

/** Whether the brand is an online shop (the site type the writer's other shop logic reads). */
export function isStore(brand) {
  return (
    siteTypeOf({
      siteType: brand?.site_type,
      industry: brand?.industry,
      shoppingModeEnabled: brand?.shopping_mode_enabled,
    }) === 'ecommerce'
  );
}

/** Whether the topic names the product type of any scored product. */
export function namesProductType(scored, topic) {
  return scored.some(
    (x) => productScore(topic, { title: '', product_type: x.product.product_type }) > 0,
  );
}

/** A candidate's score for the topic, as the shopping path scores it. */
export function scoreCandidates(candidates, topic, categoryCount = 0) {
  return candidates
    .map((product) => ({
      product,
      score: productScore(topic, product) + (product.inCategory && categoryCount ? 1 : 0),
    }))
    .filter((s) => s.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        String(a.product.title).localeCompare(String(b.product.title)) ||
        String(a.product.id).localeCompare(String(b.product.id)),
    );
}

/** The cards of products that sell, keyed P1…, `max` at most, `prefer`red ids first. */
export function catalogCards(detailed, { prefer = [], max = MAX_CATALOG_PRODUCTS } = {}) {
  const first = new Set(prefer);
  const ranked = [
    ...detailed.filter((d) => first.has(d.product.id)),
    ...detailed.filter((d) => !first.has(d.product.id)),
  ];
  const cards = [];
  for (const { product } of ranked) {
    const { offer } = offerOf(product);
    const url = offer ? productHref(offer.url) : null;
    if (!url || !offer.title) continue;
    cards.push({
      key: `P${cards.length + 1}`,
      id: product.id,
      title: offer.title,
      url,
      image: offer.image,
      type: product.product_type ?? null,
    });
    if (cards.length >= max) break;
  }
  return cards;
}

/**
 * The tile that fills a grid one card short: the brand's own mapped page
 * (categoryPages, never a model's) of the cards' most common product type,
 * or null with none. `name` is the category's, for the writer to word the
 * tile in the page's language ("All hiking boots"); `title` is the tile as
 * it reads without that ("Boots →").
 */
export function categoryTile(cards, categories) {
  const count = new Map();
  for (const c of cards) {
    const t = foldLetters(c.type ?? '').trim();
    if (t) count.set(t, (count.get(t) ?? 0) + 1);
  }
  const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!main) return null;
  const hit = categories.find(
    (c) =>
      c.page?.url && [c.name, leafName(c.name)].some((n) => foldLetters(n ?? '').trim() === main),
  );
  if (!hit) return null;
  const name = leafName(hit.name) || hit.name;
  return { title: `${name} →`, name, url: hit.page.url };
}

/**
 * The page's catalog products, or [] for a brand that isn't a shop, a
 * topic no product matches or a catalog read that failed (the page is
 * written without them).
 */
export async function pickCatalogProducts({
  db = supabaseAdmin,
  brand,
  brandId,
  title,
  brief,
  questions = [],
  prefer = [],
  max = MAX_CATALOG_PRODUCTS,
  pageType = null,
}) {
  if (!isStore(brand) || NO_CARDS_PAGE_TYPES.has(pageType)) return [];
  try {
    const topic = topicWords({
      title,
      brief: { ...brief, keywords: [...(brief?.keywords ?? []), ...questions] },
    });
    if (!topic.size) return [];
    const allCategories = await categoryPages(brandId, { db }).catch(() => []);
    const categories = pickCategories(allCategories, topic);
    const candidates = await candidateProducts(db, brandId, categories);
    const scored = scoreCandidates(candidates, topic, categories.length);
    // A topic that names no product type of the catalog (a trust or
    // how-to article) gets no cards: its products only match by chance.
    if (!namesProductType(scored, topic)) return [];
    const wanted = new Set(prefer);
    const top = [
      ...candidates.filter((p) => wanted.has(p.id)).map((product) => ({ product })),
      ...diversify(scored.filter((s) => !wanted.has(s.product.id))),
    ].slice(0, DETAILED_PRODUCTS);
    if (!top.length) return [];
    const detailed = await withDetails(
      db,
      brandId,
      top.map((s) => s.product),
    );
    const byId = new Map(detailed.map((p) => [p.id, p]));
    const cards = catalogCards(
      top.map((s) => ({ product: byId.get(s.product.id) })).filter((d) => d.product),
      { prefer, max },
    );
    const more = categoryTile(cards, allCategories);
    if (more) for (const c of cards) c.more = more;
    return cards;
  } catch (err) {
    logger.warn({ err, brandId }, '[content-catalog] products not read; the page has none');
    return [];
  }
}

/** The writer's lines about the products, or '' with none. */
export function catalogPrompt(products) {
  if (!products.length) return '';
  return [
    "The brand's own products that fit this page (its catalog). Show them as picture cards in catalogProducts:",
    ...products.map((p) => `- ${p.key}: ${p.title}`),
    'catalogProducts.picks: the keys (P1…) of 3 to 8 of these that this page is about, the best first; never a product that is not listed. catalogProducts.after: the number of the section (1 is the first) the cards follow, or 0 for a section of their own just before the FAQ, then catalogProducts.heading is its H2 in the page language (a short one, like "Products").',
    ...(products[0]?.more?.name
      ? [
          `The cards end with a link to the brand's page of all its "${products[0].more.name}". catalogProducts.more is that link's text in the page language, a few words with no arrow, like "All hiking boots" or "Tüm yürüyüş botları".`,
        ]
      : []),
    'Write a product only by exactly its name. NEVER write a price, a discount or a sale for these products, in the text, a list or a table: prices change.',
  ].join('\n');
}

/** The product block's part of the writer's schema. */
export const catalogProductsSchema = z
  .object({
    heading: z.string(),
    after: z.number(),
    picks: z.array(z.string()).max(MAX_CATALOG_PRODUCTS),
    more: z.string().describe('The category link\'s text, when one is named; else "".'),
  })
  .describe(
    'The brand\'s product cards, when a product list is given; else { "heading": "", "after": 0, "picks": [], "more": "" }.',
  );

/** The writer's words for the category tile: a short line, no arrow, or null. */
function tileText(text) {
  const words = String(text ?? '')
    .replace(/[→›»>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return words && words.length <= 60 ? words : null;
}

/**
 * The block the page gets: the writer's picks, each checked against the
 * list (a key not in it is dropped, one product once). Null with none.
 */
export function resolveCatalogBlock(chosen, products) {
  const byKey = new Map(products.map((p) => [p.key, p]));
  const cards = [];
  for (const key of chosen?.picks ?? []) {
    const card = byKey.get(String(key).trim().toUpperCase());
    if (card && !cards.includes(card)) cards.push(card);
  }
  if (!cards.length) return null;
  const after = Math.round(Number(chosen?.after));
  return {
    cards,
    after: Number.isFinite(after) && after > 0 ? after : 0,
    heading: String(chosen?.heading ?? '').trim(),
    more: tileText(chosen?.more),
  };
}

/**
 * The block as the editor stores it (an HTML block), no price on a card.
 * `moreText` is the writer's words for the category tile in the page's
 * language; without them the tile reads as the category's name.
 */
export function productBlockElement(cards, moreText = null) {
  const more = cards.find((c) => c.more)?.more ?? null;
  const code = productBlockHtml(
    cards.map((c) => ({ title: c.title, url: c.url, image: c.image, price: null })),
    MAX_CATALOG_PRODUCTS,
    more && moreText ? { ...more, title: `${moreText} →` } : more,
  );
  return code ? htmlBlockElement(code) : '';
}

/** Whether a page's HTML holds a product block (the editor's, or its cards written out). */
export function hasProductBlock(html) {
  const $ = cheerio.load(String(html ?? ''), null, false);
  if ($('a.ansvisor-product').length) return true;
  return $('[data-html-block]')
    .toArray()
    .some((el) => {
      try {
        const code = Buffer.from($(el).attr('data-html-block') ?? '', 'base64').toString('utf8');
        return code.includes('ansvisor-product');
      } catch {
        return false;
      }
    });
}

/**
 * The quality check: an online shop's page on a topic its catalog has
 * products for (`products` not empty) with no product block. True flags it.
 */
export function missingProductBlock(html, products) {
  return products.length > 0 && !hasProductBlock(html);
}

/**
 * A page's product blocks swapped for one made from today's catalog: the
 * first block's place gets the new cards, any other block goes. A page
 * without a block, or no products, comes back as it is. A rewrite starts
 * from this, so it never carries yesterday's cards (sold out, renamed or
 * gone from the catalog) word for word.
 */
export function withFreshProductBlock(html, products) {
  const block = products.length ? productBlockElement(products.slice(0, 6)) : '';
  if (!block || !hasProductBlock(html)) return html;
  const $ = cheerio.load(String(html), null, false);
  const old = $.root()
    .children()
    .toArray()
    .filter((el) => hasProductBlock($.html(el)));
  if (!old.length) return html;
  $(old[0]).replaceWith(block);
  for (const el of old.slice(1)) $(el).remove();
  return $.html();
}

/**
 * A page without a block, given one: the best products, before the FAQ
 * (the H2 named `faqHeading`) or, with none, at the end.
 */
export function withProductBlock(html, products, faqHeading = '') {
  const block = productBlockElement(products.slice(0, 6));
  if (!block) return html;
  const $ = cheerio.load(html, null, false);
  const want = foldLetters(faqHeading).trim();
  const faq = want
    ? $('h2')
        .toArray()
        .reverse()
        .find((h) => foldLetters($(h).text()).trim() === want)
    : null;
  if (faq) $(faq).before(block);
  else $.root().append(block);
  return $.html();
}

const AMOUNT = '\\d{1,3}(?:[.,\\s]\\d{3})*(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?';
const CODE = '(?:USD|EUR|GBP|TRY|TL|CAD|AUD|CHF|JPY)\\b';
const WORD = '(?:dollars?|euros?|pounds?|lira)\\b';
const PRICE = `(?:[$€£₺¥]\\s?(?:${AMOUNT})(?:\\s?${CODE})?|(?:${AMOUNT})\\s?(?:[$€£₺¥]|${CODE}|${WORD}))`;
const LEAD = '(?:(?:priced at|starting at|starts at|costs?|costing|for|at|from|only|just)\\s+)?';
const PRICE_RE = new RegExp(
  `(?:\\s*[–—-]\\s*|\\s*\\(\\s*)?${LEAD}${PRICE}(?:\\s*\\))?(?:\\s*(?:each|and up))?`,
  'giu',
);

/** A text without its prices ("Name ($89)" is "Name"; "costs $89 at the shop" keeps the rest). */
export function withoutPrices(text) {
  const open = (m) => (m.includes('(') && !m.includes(')') ? ' (' : '');
  return String(text ?? '')
    .replace(PRICE_RE, (m) => open(m) || ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
}

/**
 * A page with the prices it wrote about the catalog's products taken out:
 * in any text or table row that names one of them (a price of anything
 * else, a shipping threshold, stays).
 */
export function withoutProductPrices(page, products) {
  if (!products.length) return page;
  const names = products.map((p) => foldLetters(p.title).trim()).filter(Boolean);
  const mentions = (text) => {
    const folded = foldLetters(text);
    return names.some((name) => folded.includes(name));
  };
  const fix = (text) => (mentions(text) ? withoutPrices(text) : text);
  const table = (t) =>
    t
      ? {
          ...t,
          rows: t.rows.map((row) =>
            row.some((cell) => mentions(cell)) ? row.map((cell) => withoutPrices(cell)) : row,
          ),
        }
      : t;
  return {
    ...page,
    intro: page.intro.map(fix),
    sections: page.sections.map((s) => ({
      ...s,
      paragraphs: s.paragraphs.map(fix),
      bullets: s.bullets.map(fix),
      table: table(s.table),
    })),
    faq: page.faq.map((item) => ({
      ...item,
      answer: mentions(`${item.question} ${item.answer}`)
        ? withoutPrices(item.answer)
        : item.answer,
    })),
  };
}
