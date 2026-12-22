/**
 * The key facts a page states in its JSON-LD (its date, author, publisher,
 * and on a product its price, availability and rating), and whether each is
 * also in the text a reader sees. AI engines read the visible text, not the
 * markup, so a fact only in the markup is one they never get.
 */

import { allNodes, typesOf } from './helpers.js';
import { dateText, findDates, markupDay } from './dates.js';

const ARTICLE_TYPES = [
  'article',
  'blogposting',
  'newsarticle',
  'techarticle',
  'scholarlyarticle',
  'liveblogposting',
  'report',
];
const PAGE_TYPES = ['webpage', 'aboutpage', 'faqpage', 'qapage', 'collectionpage', 'itempage'];
const ORGANIZATION_TYPES = [
  'organization',
  'corporation',
  'localbusiness',
  'onlinestore',
  'onlinebusiness',
  'store',
  'newsmediaorganization',
];

/**
 * The words a reader sees for each availability, by its schema.org name,
 * in English and Turkish. A buy button says a product is in stock.
 */
export const AVAILABILITY_WORDS = {
  instock: [
    'in stock',
    'available',
    'add to cart',
    'add to bag',
    'add to basket',
    'buy now',
    'stokta',
    'mevcut',
    'sepete ekle',
    'hemen al',
  ],
  outofstock: [
    'out of stock',
    'sold out',
    'unavailable',
    'not available',
    'stokta yok',
    'tükendi',
    'temin edilemiyor',
  ],
  soldout: ['sold out', 'out of stock', 'tükendi', 'stokta yok'],
  preorder: ['pre-order', 'preorder', 'pre order', 'ön sipariş', 'ön siparis'],
  presale: ['pre-sale', 'presale', 'ön satış'],
  backorder: ['backorder', 'back order', 'back-order', 'ön sipariş'],
  limitedavailability: ['limited', 'only a few left', 'left in stock', 'sınırlı', 'son ürün'],
  discontinued: ['discontinued', 'no longer available', 'üretimi durdu', 'satıştan kalktı'],
  instoreonly: ['in store only', 'in-store only', 'mağazada', 'only in store'],
  onlineonly: ['online only', 'online exclusive', 'sadece online', 'yalnızca online'],
};

const nonEmpty = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const nameOf = (v) =>
  nonEmpty(v) ?? (v && typeof v === 'object' && !Array.isArray(v) ? nonEmpty(v.name) : null);
const listOf = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const numberOf = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
  return Number.isFinite(n) && String(v).trim() !== '' ? n : null;
};
const ofType = (node, types) => typesOf(node).some((t) => types.includes(t));

/** A product's offers, its variants' too, and each one's prices. */
function productPrices(product) {
  const targets = [product, ...listOf(product.hasVariant)].filter(
    (n) => n && typeof n === 'object',
  );
  const prices = [];
  for (const offer of targets.flatMap((n) => listOf(n.offers))) {
    if (!offer || typeof offer !== 'object') continue;
    for (const value of [
      offer.price,
      offer.lowPrice,
      offer.highPrice,
      ...listOf(offer.priceSpecification).map((spec) => spec?.price),
    ]) {
      const n = numberOf(value);
      if (n !== null && n > 0) prices.push({ n, raw: String(value).trim() });
    }
  }
  return prices;
}

function productAvailability(product) {
  const targets = [product, ...listOf(product.hasVariant)].filter(
    (n) => n && typeof n === 'object',
  );
  for (const offer of targets.flatMap((n) => listOf(n.offers))) {
    const value = nonEmpty(offer?.availability);
    if (!value) continue;
    const key = value.replace(/^.*[/#:]/, '').toLowerCase();
    if (AVAILABILITY_WORDS[key]) return { key, raw: value.replace(/^.*[/#:]/, '') };
  }
  return null;
}

/**
 * The facts set in a page's JSON-LD, each as the finding names it: its
 * value as written, and what counts as seeing it.
 * @param {object[]} nodes the page's JSON-LD nodes (helpers.js jsonLd)
 * @returns {{ fact: string, value: string, days?: string[], names?: string[], numbers?: number[], words?: string[], tolerance?: number }[]}
 */
export function markupFacts(nodes) {
  const all = allNodes(nodes);
  const facts = [];

  const dated = all.filter((n) => markupDay(n.datePublished) || markupDay(n.dateModified));
  const page =
    dated.find((n) => ofType(n, ARTICLE_TYPES)) ??
    dated.find((n) => ofType(n, PAGE_TYPES)) ??
    dated[0];
  if (page) {
    const days = [markupDay(page.datePublished), markupDay(page.dateModified)].filter(Boolean);
    const value = [page.datePublished, page.dateModified].map(nonEmpty).filter(Boolean)[0];
    facts.push({ fact: 'date', value: value.slice(0, 10), days });
  }

  const article = all.find((n) => ofType(n, ARTICLE_TYPES)) ?? page;
  const authors = listOf(article?.author).map(nameOf).filter(Boolean);
  if (authors.length) facts.push({ fact: 'author', value: authors[0], names: authors });

  const product = all.find((n) => ofType(n, ['product', 'productgroup']));
  if (product) {
    const prices = productPrices(product);
    if (prices.length) {
      facts.push({ fact: 'price', value: prices[0].raw, numbers: prices.map((p) => p.n) });
    }
    const availability = productAvailability(product);
    if (availability) {
      facts.push({
        fact: 'availability',
        value: availability.raw,
        words: AVAILABILITY_WORDS[availability.key],
      });
    }
    const rating = numberOf(product.aggregateRating?.ratingValue);
    if (rating !== null) {
      facts.push({ fact: 'rating', value: String(rating), numbers: [rating], tolerance: 0.05 });
    }
  }

  const organization =
    nameOf(article?.publisher) ?? nameOf(all.find((n) => ofType(n, ORGANIZATION_TYPES)));
  if (organization)
    facts.push({ fact: 'organization', value: organization, names: [organization] });

  return facts;
}

/** Legal forms a page often leaves out of a company's name. */
const LEGAL_FORM =
  /[\s,]+(?:inc|llc|ltd|limited|gmbh|ag|sa|sas|srl|bv|plc|corp|co|a\.?ş|ltd\.?\s?şti|san\.?\s?ve\s?tic\.?(?:\s?a\.?ş)?)\.?$/u;

/** Text as names and words are matched in: lower case, one space between words. */
const plain = (text) => dateText(String(text ?? '').normalize('NFKC')).replace(/\s+/g, ' ');

/** Whether a phrase is in a text as whole words. */
function hasPhrase(text, phrase) {
  const escaped = plain(phrase)
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (
    escaped !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(text)
  );
}

/**
 * The numbers written in a text, each read every way it could be meant:
 * "1.299" is 1299 or 1.299, "49,90" is 49.9; "1 299,00" and "1,299.00" are 1299.
 */
export function numbersIn(text) {
  const out = [];
  const tokens = String(text ?? '').match(/\d[\d.,\s\u00a0\u202f']*\d|\d/g) ?? [];
  for (const raw of tokens) {
    for (const token of raw.split(/\s{2,}/)) {
      const t = token.replace(/[\s\u00a0\u202f']/g, (c, i) =>
        /\d{3}(?!\d)/.test(token.slice(i + 1, i + 5)) ? '' : ' ',
      );
      for (const part of t.split(' ')) {
        if (!part) continue;
        const dots = (part.match(/\./g) ?? []).length;
        const commas = (part.match(/,/g) ?? []).length;
        const reads = new Set();
        if (dots && commas) {
          const decimal = part.lastIndexOf('.') > part.lastIndexOf(',') ? '.' : ',';
          const thousands = decimal === '.' ? ',' : '.';
          reads.add(part.split(thousands).join('').replace(decimal, '.'));
        } else if (dots + commas === 0) {
          reads.add(part);
        } else {
          const sep = dots ? '.' : ',';
          const pieces = part.split(sep);
          if (pieces.slice(1).every((p) => p.length === 3)) reads.add(pieces.join(''));
          if (pieces.length === 2) reads.add(`${pieces[0]}.${pieces[1]}`);
        }
        for (const r of reads) {
          const n = Number(r);
          if (Number.isFinite(n)) out.push(n);
        }
      }
    }
  }
  return out;
}

/**
 * Whether a fact is in the visible text: a date on its day or the next or
 * the one before (a time zone), a name with or without its legal form, a
 * number however it's written, an availability in words.
 * @param {ReturnType<typeof markupFacts>[number]} fact
 * @param {{ text: string, plain: string, days: Set<string>, numbers: number[] }} seen
 */
export function factVisible(fact, seen) {
  if (fact.days) {
    return fact.days.some((day) =>
      [-1, 0, 1].some((shift) => {
        const d = new Date(Date.parse(`${day}T00:00:00Z`) + shift * 86_400_000);
        return seen.days.has(d.toISOString().slice(0, 10));
      }),
    );
  }
  if (fact.names) {
    return fact.names.some(
      (name) =>
        hasPhrase(seen.plain, name) ||
        hasPhrase(seen.plain, plain(name).trim().replace(LEGAL_FORM, '')),
    );
  }
  if (fact.numbers) {
    const tolerance = fact.tolerance ?? 0.005;
    return fact.numbers.some((n) => seen.numbers.some((m) => Math.abs(m - n) <= tolerance));
  }
  if (fact.words) return fact.words.some((word) => hasPhrase(seen.plain, word));
  return false;
}

/** The visible text, read once for every fact. */
export function seenText(text, language) {
  return {
    text,
    plain: plain(text),
    days: new Set(findDates(text, language).map((d) => d.day)),
    numbers: numbersIn(text),
  };
}
