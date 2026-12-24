/**
 * Structure-category signal evaluators (22 signals).
 *
 * Each evaluator is `{ key, evaluate(ctx) => { status, score, evidence } }`:
 *   - status: 'pass' | 'warn' | 'fail' | 'na'
 *   - score:  0..1 (null when 'na')
 *   - evidence: small object surfaced in the UI to explain the verdict
 *
 * Rubric copy (label/what/why/howToFix) is merged in from rubric.js at
 * response-assembly time, so evaluators stay purely about measurement.
 */

import { allNodes, jsonLd, typesOf, classifyLinks, metaContent } from './helpers.js';
import { countWords, pageProse } from './readability.js';
import { guessLanguage, langAttribute } from './language.js';
import { isQuestionHeading } from './question-headings.js';
import { factVisible, markupFacts, seenText } from './visible-facts.js';
import { NO_JS, botProtectionPage, compareNoJs } from '../no-js.js';
import { normHost } from '../host.js';

// schema.org types that signal a specific, AI-citable content intent.
const HIGH_VALUE_TYPES = new Set([
  'article',
  'newsarticle',
  'blogposting',
  'product',
  'faqpage',
  'howto',
  'recipe',
  'review',
  'qapage',
  'techarticle',
  'medicalwebpage',
  'event',
  'softwareapplication',
]);

export const structuralDepth = {
  key: 'structural-depth',
  evaluate(ctx) {
    const levels = ctx.$('h1, h2, h3, h4, h5, h6');
    const present = new Set();
    let skips = 0;
    let prev = 0;
    levels.each((_, el) => {
      const lvl = Number(el.tagName.replace(/[^1-6]/g, ''));
      present.add(lvl);
      if (prev && lvl > prev + 1) skips += 1;
      prev = lvl;
    });
    const depth = present.size;
    const hasNesting = present.has(1) && present.has(2) && present.has(3);

    let status = 'fail';
    let score = 0.2;
    if (hasNesting && skips === 0) {
      status = 'pass';
      score = 1;
    } else if (depth >= 2) {
      status = 'warn';
      score = 0.6;
    }
    return { status, score, evidence: { depth, levelSkips: skips, levels: [...present].sort() } };
  },
};

export const internalLinking = {
  key: 'internal-linking',
  evaluate(ctx) {
    const { internal } = classifyLinks(ctx);
    const count = internal.length;
    let status = 'fail';
    let score = 0;
    if (count >= 5) {
      status = 'pass';
      score = 1;
    } else if (count >= 1) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { internalLinks: count } };
  },
};

export const pageWeight = {
  key: 'page-weight',
  evaluate(ctx) {
    const kb = Math.round(ctx.htmlBytes / 1024);
    let status = 'pass';
    let score = 1;
    if (kb > 1024) {
      status = 'fail';
      score = 0;
    } else if (kb > 500) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { htmlKb: kb } };
  },
};

export const jsonLdPresence = {
  key: 'json-ld-presence',
  evaluate(ctx) {
    const { total } = jsonLd(ctx);
    return {
      status: total > 0 ? 'pass' : 'fail',
      score: total > 0 ? 1 : 0,
      evidence: { blockCount: total },
    };
  },
};

export const jsonLdValidity = {
  key: 'json-ld-validity',
  evaluate(ctx) {
    const { nodes, total, valid } = jsonLd(ctx);
    if (total === 0) {
      return { status: 'fail', score: 0, evidence: { reason: 'no JSON-LD blocks' } };
    }
    // Among parsed nodes, how many declare a schema.org @context + a @type?
    // A @graph's nodes share their wrapper's context: read each context once.
    const schemaOrg = new Map();
    const declaresSchemaOrg = (context) => {
      if (!schemaOrg.has(context)) {
        schemaOrg.set(
          context,
          JSON.stringify(context ?? '')
            .toLowerCase()
            .includes('schema.org'),
        );
      }
      return schemaOrg.get(context);
    };
    const wellFormed = nodes.filter(
      (n) => declaresSchemaOrg(n['@context']) && typesOf(n).length > 0,
    ).length;

    let status = 'fail';
    let score = 0;
    if (valid === total && wellFormed > 0) {
      status = 'pass';
      score = 1;
    } else if (valid > 0 && wellFormed > 0) {
      status = 'warn';
      score = 0.5;
    }
    return {
      status,
      score,
      evidence: { blocks: total, parsed: valid, wellFormedNodes: wellFormed },
    };
  },
};

export const jsonLdRelevance = {
  key: 'json-ld-relevance',
  evaluate(ctx) {
    const { nodes } = jsonLd(ctx);
    const allTypes = nodes.flatMap(typesOf);
    if (allTypes.length === 0) {
      return { status: 'fail', score: 0, evidence: { types: [] } };
    }
    const hasHighValue = allTypes.some((t) => HIGH_VALUE_TYPES.has(t));
    return {
      status: hasHighValue ? 'pass' : 'warn',
      score: hasHighValue ? 1 : 0.5,
      evidence: { types: [...new Set(allTypes)].slice(0, 8) },
    };
  },
};

export const faqSchema = {
  key: 'faq-schema',
  evaluate(ctx) {
    // Anywhere in the JSON-LD: at the top, in a @graph, or nested (a WebPage's mainEntity).
    const faq = allNodes(jsonLd(ctx).nodes).find((n) => typesOf(n).includes('faqpage'));
    const qa = faq && Array.isArray(faq.mainEntity) ? faq.mainEntity.length : 0;
    const ok = Boolean(faq) && qa >= 2;
    return {
      status: ok ? 'pass' : 'fail',
      score: ok ? 1 : 0,
      evidence: { faqPage: Boolean(faq), questionCount: qa },
    };
  },
};

export const h1Quality = {
  key: 'h1-quality',
  evaluate(ctx) {
    const h1s = ctx.$('h1');
    const count = h1s.length;
    const text = h1s.first().text().replace(/\s+/g, ' ').trim();
    const length = text.length;
    const exactlyOne = count === 1;
    const idealLength = length >= 20 && length <= 70;

    let status = 'fail';
    let score = 0;
    if (exactlyOne && idealLength) {
      status = 'pass';
      score = 1;
    } else if (count >= 1 && length >= 10 && length <= 90) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { count, length, text: text.slice(0, 120) } };
  },
};

export const h2Coverage = {
  key: 'h2-coverage',
  evaluate(ctx) {
    const count = ctx.$('h2').length;
    let status = 'fail';
    let score = 0;
    if (count >= 3) {
      status = 'pass';
      score = 1;
    } else if (count >= 1) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { h2Count: count } };
  },
};

/**
 * Question headings: a page passes with this many H2s and H3s phrased as a
 * question, and is n/a with fewer H2s than this. The H1 never counts.
 */
export const QUESTION_HEADINGS = { pass: 2, minH2: 3 };

/** Question headings named in the evidence, at most. */
const QUESTION_EXAMPLES = 3;

export const questionHeadings = {
  key: 'question-headings',
  evaluate(ctx) {
    const $ = ctx.$;
    const headings = $('h2, h3')
      .toArray()
      .filter((el) => !$(el).closest('nav, header, footer, aside, [role="navigation"]').length)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: $(el).text().replace(/\s+/g, ' ').trim(),
      }))
      .filter((h) => h.text);
    const h2Count = headings.filter((h) => h.tag === 'h2').length;
    if (h2Count < QUESTION_HEADINGS.minH2) {
      return {
        status: 'na',
        score: null,
        evidence: { h2Count, reason: `fewer than ${QUESTION_HEADINGS.minH2} H2 headings` },
      };
    }
    const language = langAttribute($('html').attr('lang')) ?? guessLanguage(ctx.text);
    const questions = headings.filter((h) => isQuestionHeading(h.text, language));
    const pass = questions.length >= QUESTION_HEADINGS.pass;
    return {
      status: pass ? 'pass' : 'warn',
      score: pass ? 1 : 0.5,
      evidence: {
        headings: headings.length,
        questionHeadings: questions.length,
        examples: questions.slice(0, QUESTION_EXAMPLES).map((h) => h.text.slice(0, 120)),
        language,
      },
    };
  },
};

/** What a page shows: its body's text, a space between elements, without scripts or styles. */
function shownText($) {
  const parts = [];
  const stack = [...($('body')[0]?.children ?? [])].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (node.type === 'text') parts.push(node.data);
    else if (node.type === 'tag' && !['template', 'noscript'].includes(node.name.toLowerCase())) {
      const children = node.children ?? [];
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Visible facts: the key facts set in JSON-LD that the text a reader sees
 * also states. Pass with all of them, warn with one missing, fail with two
 * or more, or with the product's price missing.
 */
export const visibleFacts = {
  key: 'visible-facts',
  evaluate(ctx) {
    const facts = markupFacts(jsonLd(ctx).nodes);
    if (facts.length === 0) {
      return { status: 'na', score: null, evidence: { reason: 'no key facts in JSON-LD' } };
    }
    const language = langAttribute(ctx.$('html').attr('lang')) ?? guessLanguage(ctx.text);
    const seen = seenText(shownText(ctx.$), language);
    const checked = facts.map((f) => ({
      fact: f.fact,
      value: f.value,
      found: factVisible(f, seen),
    }));
    const missing = checked.filter((f) => !f.found);
    const evidence = { facts: checked };
    if (missing.length === 0) return { status: 'pass', score: 1, evidence };

    const reason = missing
      .map((f) => `The ${f.fact} ${f.value} is in the markup but not on the page.`)
      .join(' ');
    const fail = missing.length >= 2 || missing.some((f) => f.fact === 'price');
    return {
      status: fail ? 'fail' : 'warn',
      score: fail ? 0 : 0.5,
      evidence: { ...evidence, reason },
    };
  },
};

/**
 * Content locked where AI crawlers can't read it: under `mainWords` words of
 * main text beside any of it fails; one without a text alternative warns.
 * An alternative has at least `altWords` words.
 */
export const EMBEDDED_CONTENT = { mainWords: 150, altWords: 5, shown: 5 };

/** Video players: their content is the video, which other signals cover. */
const VIDEO_HOST = /(?:^|\.)(?:youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com)$/i;
/** An image named as a table or a chart. */
const CHART_IMAGE =
  /(?<![a-z])(?:charts?|graphs?|tables?|diagrams?|infographics?|grafik|tablo|şema|diyagram)(?:lar[ıi]?|ler[i]?)?(?![a-z])/i;
const LOCKED = 'iframe, canvas, object, embed';

function srcHost(src, base) {
  try {
    return new URL(src, base).hostname;
  } catch {
    return '';
  }
}

/** Whether an element is hidden or a pixel: a tag manager's frame, not content. */
function invisible($el) {
  const style = String($el.attr('style') ?? '').replace(/\s/g, '');
  const size = (v) => (v === undefined ? null : Number.parseFloat(v));
  const [w, h] = [size($el.attr('width')), size($el.attr('height'))];
  return (
    $el.attr('hidden') !== undefined ||
    $el.attr('aria-hidden') === 'true' ||
    /display:none|visibility:hidden/.test(style) ||
    (w !== null && w <= 1) ||
    (h !== null && h <= 1) ||
    $el.closest('noscript').length > 0
  );
}

/** Whether an element has a text alternative: its own fallback text, a caption, a described-by text or a table beside it. */
function hasTextAlternative($, el) {
  const $el = $(el);
  const enough = (text) => countWords(String(text ?? '')) >= EMBEDDED_CONTENT.altWords;
  if (el.tagName !== 'img' && enough($el.text())) return true;
  if (el.tagName === 'img' && enough($el.attr('alt'))) return true;
  const describedBy = String($el.attr('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean);
  if (describedBy.some((id) => enough($(`[id="${id}"]`).text()))) return true;
  if (enough($el.closest('figure').find('figcaption').text())) return true;
  // The element, or the block wrapping it alone, beside a table or a details block.
  for (let node = $el; node.length && !node.is('main, article, body'); node = node.parent()) {
    const around = node.prev().add(node.next());
    if (around.is('table, details') || around.find('table').length) return true;
    if (node.parent().children().length > 1) break;
  }
  return false;
}

export const embeddedMainContent = {
  key: 'embedded-main-content',
  evaluate(ctx) {
    const $ = ctx.$;
    const main = $('main, [role="main"]').first().length
      ? $('main, [role="main"]').first()
      : $('article').first().length
        ? $('article').first()
        : $('body');
    const outside =
      'header, nav, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"]';
    const inMain = (el) => !$(el).parentsUntil(main).filter(outside).length;

    const locked = main
      .find(LOCKED)
      .toArray()
      .filter((el) => inMain(el) && !invisible($(el)))
      .filter((el) => !$(el).parents(LOCKED).length)
      .filter((el) => {
        const src = $(el).attr('src') ?? $(el).attr('data') ?? '';
        return !(el.tagName === 'iframe' && VIDEO_HOST.test(srcHost(src, ctx.url)));
      });
    const charts = main
      .find('img')
      .toArray()
      .filter((el) => inMain(el) && !invisible($(el)))
      .filter((el) =>
        CHART_IMAGE.test(
          `${$(el).attr('alt') ?? ''} ${$(el).attr('src') ?? ''} ${$(el).attr('class') ?? ''}`,
        ),
      );
    const pdfs = main
      .find('a[href]')
      .toArray()
      .filter((el) => inMain(el) && /\.pdf(?:$|[?#])/i.test($(el).attr('href') ?? ''));

    const { blocks } = pageProse(ctx);
    const mainWords = blocks.reduce((sum, b) => sum + countWords(b.text), 0);
    const describe = (el) => ({
      tag: el.tagName,
      src: String($(el).attr('src') ?? $(el).attr('data') ?? $(el).attr('href') ?? '').slice(
        0,
        200,
      ),
    });

    const thin = mainWords < EMBEDDED_CONTENT.mainWords;
    const lockedAll = [...locked, ...(thin ? pdfs : [])];
    if (thin && lockedAll.length) {
      return {
        status: 'fail',
        score: 0,
        evidence: {
          mainWords,
          elements: lockedAll.slice(0, EMBEDDED_CONTENT.shown).map(describe),
          reason: `The main text has ${mainWords} words; the rest of the content is in ${lockedAll.length === 1 ? 'an element' : 'elements'} AI crawlers can't read.`,
        },
      };
    }
    const bare = [...locked, ...charts].filter((el) => !hasTextAlternative($, el));
    if (bare.length) {
      return {
        status: 'warn',
        score: 0.5,
        evidence: {
          mainWords,
          elements: bare.slice(0, EMBEDDED_CONTENT.shown).map(describe),
          reason: `${bare.length === 1 ? 'One element' : `${bare.length} elements`} in the main content ${bare.length === 1 ? 'has' : 'have'} no text alternative.`,
        },
      };
    }
    return { status: 'pass', score: 1, evidence: { mainWords, elements: [] } };
  },
};

export const lists = {
  key: 'lists',
  evaluate(ctx) {
    let withThree = 0;
    let any = 0;
    ctx.$('ul, ol').each((_, el) => {
      any += 1;
      if (ctx.$(el).children('li').length >= 3) withThree += 1;
    });
    let status = 'fail';
    let score = 0;
    if (withThree >= 1) {
      status = 'pass';
      score = 1;
    } else if (any >= 1) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { lists: any, listsWith3PlusItems: withThree } };
  },
};

export const tables = {
  key: 'tables',
  evaluate(ctx) {
    const total = ctx.$('table').length;
    const structured = ctx.$('table').filter((_, el) => {
      const $t = ctx.$(el);
      return $t.find('thead').length > 0 && $t.find('tbody').length > 0;
    }).length;
    let status = 'fail';
    let score = 0;
    if (structured >= 1) {
      status = 'pass';
      score = 1;
    } else if (total >= 1) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { tables: total, structuredTables: structured } };
  },
};

/**
 * An image marked decorative on purpose: an explicit alt="" (as the fix
 * asks of a decorative image), role="presentation" or "none", or hidden
 * from assistive technology. It needs no description, so it's left out.
 */
function decorative($img) {
  const alt = $img.attr('alt');
  const role = ($img.attr('role') ?? '').trim().toLowerCase();
  return (
    (typeof alt === 'string' && alt.trim() === '') ||
    role === 'presentation' ||
    role === 'none' ||
    ($img.attr('aria-hidden') ?? '').trim().toLowerCase() === 'true'
  );
}

export const altText = {
  key: 'alt-text',
  evaluate(ctx) {
    const imgs = ctx.$('img');
    if (imgs.length === 0) {
      return { status: 'na', score: null, evidence: { images: 0 } };
    }
    // Of the images that need a description: those with one. A decorative
    // image (alt="") is what the fix asks for, never a miss.
    let meaningful = 0;
    let decorativeCount = 0;
    let withAlt = 0;
    imgs.each((_, el) => {
      const $img = ctx.$(el);
      const alt = $img.attr('alt');
      if (typeof alt === 'string' && alt.trim().length > 0) {
        meaningful += 1;
        withAlt += 1;
      } else if (decorative($img)) {
        decorativeCount += 1;
      } else {
        meaningful += 1;
      }
    });
    if (meaningful === 0) {
      return {
        status: 'na',
        score: null,
        evidence: { images: imgs.length, decorative: decorativeCount },
      };
    }
    const ratio = withAlt / meaningful;
    let status = 'fail';
    if (ratio >= 0.8) status = 'pass';
    else if (ratio >= 0.5) status = 'warn';
    return {
      status,
      score: Number(ratio.toFixed(2)),
      evidence: {
        images: imgs.length,
        decorative: decorativeCount,
        withAlt,
        ratio: Number(ratio.toFixed(2)),
      },
    };
  },
};

export const openGraph = {
  key: 'open-graph',
  evaluate(ctx) {
    const tags = ['og:title', 'og:description', 'og:image', 'og:type'];
    const present = tags.filter((t) => metaContent(ctx, t));
    const n = present.length;
    let status = 'fail';
    let score = 0;
    if (n === 4) {
      status = 'pass';
      score = 1;
    } else if (n >= 1) {
      status = 'warn';
      score = n / 4;
    }
    return {
      status,
      score: Number(score.toFixed(2)),
      evidence: { present, missing: tags.filter((t) => !present.includes(t)) },
    };
  },
};

/**
 * Main text without JavaScript (SA-009, audit/no-js.js): the share of the
 * page's main text that isn't in the HTML an AI bot gets before JavaScript
 * runs. Read only where the live bot test let a bot in (ctx.rawPage); a
 * draft, the demo brand's pages, a page no bot was let into, one with too
 * little main text, or one whose bot got bot protection's page instead has
 * nothing to compare (n/a).
 */
export const noJsContent = {
  key: 'no-js-content',
  evaluate(ctx) {
    if (!ctx.rawPage) return { status: 'na', score: null, evidence: { compared: false } };
    // Bot protection's page served with a 200 isn't the page: compared, nearly
    // all the main text would read as JavaScript's.
    if (botProtectionPage(ctx.rawPage.html, ctx.html)) {
      return {
        status: 'na',
        score: null,
        evidence: {
          compared: false,
          reason:
            'the AI bot got a bot-protection page instead of this page, so there is nothing to compare',
        },
      };
    }
    const { blocks } = pageProse(ctx);
    const { words, hiddenWords, hiddenShare, hidden } = compareNoJs(blocks, ctx.rawPage.html);
    if (words < NO_JS.minWords) {
      return { status: 'na', score: null, evidence: { compared: false, mainWords: words } };
    }
    let status = 'fail';
    let score = 0;
    if (hiddenShare <= NO_JS.passUpTo) {
      status = 'pass';
      score = 1;
    } else if (hiddenShare <= NO_JS.warnUpTo) {
      status = 'warn';
      score = 0.5;
    }
    return {
      status,
      score,
      evidence: {
        hiddenPercent: Math.round(hiddenShare * 100),
        hiddenWords,
        mainWords: words,
        hiddenText: hidden,
        readAs: ctx.rawPage.from,
      },
    };
  },
};

const PRODUCT_CORE_FIELDS = [
  'name',
  'image',
  'description',
  'brand',
  'identifier',
  'offers.price',
  'offers.priceCurrency',
  'offers.availability',
];

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function toFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function hasImage(value) {
  if (nonEmptyString(value)) return true;
  if (Array.isArray(value)) return value.some(hasImage);
  if (value && typeof value === 'object') {
    return nonEmptyString(value.url) || nonEmptyString(value.contentUrl);
  }
  return false;
}

function hasBrand(value) {
  if (nonEmptyString(value)) return true;
  if (Array.isArray(value)) return value.some(hasBrand);
  if (value && typeof value === 'object') return nonEmptyString(value.name);
  return false;
}

function hasIdentifier(node) {
  if (!node || typeof node !== 'object') return false;
  if (nonEmptyString(node.sku) || nonEmptyString(node.mpn)) return true;
  return Object.entries(node).some(
    ([key, val]) => /^gtin\d*$/i.test(key) && (nonEmptyString(val) || typeof val === 'number'),
  );
}

function collectOffers(node) {
  if (!node || typeof node !== 'object' || node.offers == null) return [];
  return Array.isArray(node.offers) ? node.offers.filter(Boolean) : [node.offers];
}

function checkOffer(offer) {
  if (!offer || typeof offer !== 'object') {
    return { price: false, priceCurrency: false, availability: false };
  }
  const offerTypes = typesOf(offer);
  const isAggregate = offerTypes.includes('aggregateoffer');
  const priceSpec = offer.priceSpecification;
  const priceSpecs = Array.isArray(priceSpec) ? priceSpec : priceSpec ? [priceSpec] : [];
  const price = isAggregate
    ? toFiniteNumber(offer.lowPrice) !== null || toFiniteNumber(offer.highPrice) !== null
    : toFiniteNumber(offer.price) !== null ||
      priceSpecs.some((spec) => spec && toFiniteNumber(spec.price) !== null);
  const priceCurrency =
    nonEmptyString(offer.priceCurrency) ||
    priceSpecs.some((spec) => spec && nonEmptyString(spec.priceCurrency));
  const availability = nonEmptyString(offer.availability);
  return { price, priceCurrency, availability };
}

function isValidAggregateRating(value) {
  if (!value || typeof value !== 'object') return false;
  const rating = toFiniteNumber(value.ratingValue);
  if (rating === null) return false;
  const reviewCount = toFiniteNumber(value.reviewCount);
  const ratingCount = toFiniteNumber(value.ratingCount);
  return (reviewCount !== null && reviewCount > 0) || (ratingCount !== null && ratingCount > 0);
}

function isValidReview(value) {
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0) return false;
  return list.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const hasBody = nonEmptyString(item.reviewBody);
    const hasRating =
      item.reviewRating &&
      typeof item.reviewRating === 'object' &&
      toFiniteNumber(item.reviewRating.ratingValue) !== null;
    return hasBody || hasRating;
  });
}

function evaluateProductNode(node) {
  const isGroup = typesOf(node).includes('productgroup');
  const variants =
    isGroup && Array.isArray(node.hasVariant)
      ? node.hasVariant.filter((v) => v && typeof v === 'object')
      : [];
  const allTargets = variants.length > 0 ? [node, ...variants] : [node];
  const offers = allTargets.flatMap(collectOffers);
  const offerResults = offers.map(checkOffer);

  const checks = {
    name: nonEmptyString(node.name) || variants.some((v) => nonEmptyString(v.name)),
    image: hasImage(node.image) || variants.some((v) => hasImage(v.image)),
    description:
      nonEmptyString(node.description) || variants.some((v) => nonEmptyString(v.description)),
    brand: hasBrand(node.brand) || variants.some((v) => hasBrand(v.brand)),
    identifier: hasIdentifier(node) || variants.some(hasIdentifier),
    'offers.price': offerResults.some((o) => o.price),
    'offers.priceCurrency': offerResults.some((o) => o.priceCurrency),
    'offers.availability': offerResults.some((o) => o.availability),
  };

  const invalidFields = [];
  if (node.aggregateRating !== undefined && !isValidAggregateRating(node.aggregateRating)) {
    invalidFields.push('aggregateRating');
  }
  if (node.review !== undefined && !isValidReview(node.review)) {
    invalidFields.push('review');
  }

  const present = PRODUCT_CORE_FIELDS.filter((k) => checks[k]);
  const missing = PRODUCT_CORE_FIELDS.filter((k) => !checks[k]);
  return { present, missing, invalidFields };
}

export const productStructuredData = {
  key: 'product-structured-data',
  evaluate(ctx) {
    const nodes = allNodes(jsonLd(ctx).nodes);
    const productNodes = nodes.filter((n) => {
      const types = typesOf(n);
      return types.includes('product') || types.includes('productgroup');
    });

    if (productNodes.length === 0) {
      return { status: 'na', score: null, evidence: { productCount: 0 } };
    }

    // Prefer top-level ProductGroup nodes over nested variants already checked under them.
    const nestedVariants = new Set();
    for (const node of productNodes) {
      if (typesOf(node).includes('productgroup') && Array.isArray(node.hasVariant)) {
        for (const variant of node.hasVariant) {
          nestedVariants.add(variant);
        }
      }
    }
    const primaryNodes = productNodes.filter((n) => !nestedVariants.has(n));

    let best = evaluateProductNode(primaryNodes[0]);
    for (let i = 1; i < primaryNodes.length; i += 1) {
      const candidate = evaluateProductNode(primaryNodes[i]);
      if (candidate.present.length > best.present.length) {
        best = candidate;
      }
    }

    const ratio = Number((best.present.length / PRODUCT_CORE_FIELDS.length).toFixed(2));
    let status = 'fail';
    if (best.missing.length === 0 && best.invalidFields.length === 0) {
      status = 'pass';
    } else if (best.present.length >= 4) {
      status = 'warn';
    }

    const parts = [];
    if (best.missing.length > 0) {
      parts.push(`missing ${best.missing.join(', ')}`);
    }
    if (best.invalidFields.length > 0) {
      parts.push(`invalid ${best.invalidFields.join(', ')}`);
    }
    const recommendation =
      parts.length > 0 ? `Complete Product structured data: ${parts.join('; ')}.` : null;

    return {
      status,
      score: status === 'pass' ? 1 : ratio,
      evidence: {
        productCount: primaryNodes.length,
        present: best.present,
        missing: best.missing,
        invalidFields: best.invalidFields,
        ...(recommendation ? { recommendation } : {}),
      },
    };
  },
};

/** A crumb's target: its `item`, a URL or an object whose `@id` is one. */
function crumbTarget(crumb) {
  const target = crumb.item && typeof crumb.item === 'object' ? crumb.item['@id'] : crumb.item;
  return nonEmptyString(target) ? target.trim() : null;
}

/**
 * One BreadcrumbList read as a trail. `missing` makes it unusable: fewer
 * than two ListItems, or one without its position, name or item (the last
 * may leave out its item). `issues` are what a usable trail gets wrong.
 */
function evaluateBreadcrumb(node, pageHost) {
  const list = node.itemListElement ?? [];
  const crumbs = (Array.isArray(list) ? list : [list]).filter((c) =>
    typesOf(c).includes('listitem'),
  );
  const missing = [];
  const issues = [];
  if (crumbs.length < 2) missing.push('fewer than two ListItems');

  crumbs.forEach((crumb, i) => {
    const n = i + 1;
    const position = toFiniteNumber(crumb.position);
    if (position === null) missing.push(`item ${n} has no position`);
    else if (position !== n) issues.push(`item ${n} has position ${position}`);

    // The name may sit on the page the crumb points at, as Google reads it.
    if (!nonEmptyString(crumb.name) && !nonEmptyString(crumb.item?.name)) {
      missing.push(`item ${n} has no name`);
    }

    const target = crumbTarget(crumb);
    if (!target) {
      if (n < crumbs.length) missing.push(`item ${n} has no item URL`);
    } else if (!/^https?:\/\//i.test(target) || !URL.canParse(target)) {
      issues.push(`item ${n} is not an absolute URL`);
    } else if (normHost(target) !== pageHost) {
      issues.push(`item ${n} links to another host`);
    }
  });

  let status = 'pass';
  let score = 1;
  if (missing.length > 0) {
    status = 'fail';
    score = 0;
  } else if (issues.length > 0) {
    status = 'warn';
    score = 0.5;
  }
  return { status, score, items: crumbs.length, problems: [...missing, ...issues] };
}

/**
 * The breadcrumb trail's structure. The home page has no trail, and a page
 * without the markup isn't failed for it (n/a). A page may carry several
 * trails: the best one counts. Its URLs are read, never fetched.
 */
export const breadcrumbStructuredData = {
  key: 'breadcrumb-structured-data',
  evaluate(ctx) {
    const lists = allNodes(jsonLd(ctx).nodes).filter((n) => typesOf(n).includes('breadcrumblist'));
    if (lists.length === 0 || new URL(ctx.url).pathname === '/') {
      return { status: 'na', score: null, evidence: { breadcrumbLists: lists.length } };
    }

    const pageHost = normHost(ctx.url);
    const { status, score, items, problems } = lists
      .map((node) => evaluateBreadcrumb(node, pageHost))
      .reduce((best, trail) => (trail.score > best.score ? trail : best));
    return {
      status,
      score,
      evidence: {
        breadcrumbLists: lists.length,
        items,
        ...(problems.length > 0
          ? { reason: `Breadcrumb trail: ${problems.slice(0, 5).join('; ')}.` }
          : {}),
      },
    };
  },
};

/**
 * schema.org's Organization and the subtypes sites use for themselves (a
 * LocalBusiness's own subtypes, such as Restaurant, are too many to list).
 */
const ORGANIZATION_TYPES = new Set([
  'organization',
  'corporation',
  'localbusiness',
  'onlinebusiness',
  'onlinestore',
  'store',
  'ngo',
  'educationalorganization',
  'collegeoruniversity',
  'newsmediaorganization',
  'medicalorganization',
  'governmentorganization',
  'researchorganization',
  'sportsorganization',
  'performinggroup',
  'airline',
  'professionalservice',
  'financialservice',
  'restaurant',
  'hotel',
]);

/**
 * The official profiles engines resolve a brand with, by host: named in the
 * finding when the Organization's sameAs has none of them.
 */
export const SAME_AS_PROFILES = [
  { name: 'Wikidata', hosts: ['wikidata.org'] },
  { name: 'Wikipedia', hosts: ['wikipedia.org'] },
  { name: 'LinkedIn', hosts: ['linkedin.com'] },
  { name: 'Crunchbase', hosts: ['crunchbase.com'] },
  { name: 'X', hosts: ['x.com', 'twitter.com'] },
  { name: 'Facebook', hosts: ['facebook.com'] },
  { name: 'Instagram', hosts: ['instagram.com'] },
  { name: 'YouTube', hosts: ['youtube.com'] },
];

/**
 * The page's own Organization nodes (or a subtype's): top-level ones only, in
 * a @graph too. One nested as an article's publisher or a product's brand
 * names it, not the site's own entity.
 */
export function organizationNodes(ctx) {
  return jsonLd(ctx).nodes.filter((n) => typesOf(n).some((t) => ORGANIZATION_TYPES.has(t)));
}

/** Organization sameAs: a page passes with links on this many other hosts. */
export const SAME_AS = { pass: 2, shown: 8 };

const onHost = (host, base) => host === base || host.endsWith(`.${base}`);

/** The hosts of an Organization's sameAs: https URLs off the site's own host, each once. */
function sameAsHosts(node, siteHost) {
  const links = (Array.isArray(node.sameAs) ? node.sameAs : [node.sameAs]).filter(nonEmptyString);
  const hosts = new Set();
  for (const link of links) {
    const url = link.trim();
    if (!/^https:\/\//i.test(url)) continue;
    const host = normHost(url);
    if (host && host.includes('.') && host !== siteHost) hosts.add(host);
  }
  return [...hosts];
}

/**
 * The site's Organization (or a subtype) lists the brand's official profiles
 * in sameAs, which engines use to tie the site to the brand's entity. Read
 * from the markup only; the links are never fetched. A page without an
 * Organization is n/a: whether it has JSON-LD at all is json-ld-presence's.
 * Only a top-level node (in a @graph too) counts: one nested as an article's
 * publisher or a product's brand names it, not the site's own entity.
 */
export const organizationSameAs = {
  key: 'organization-same-as',
  evaluate(ctx) {
    const orgs = organizationNodes(ctx);
    if (orgs.length === 0) {
      return { status: 'na', score: null, evidence: { organizations: 0 } };
    }
    const siteHost = normHost(ctx.url);
    const hosts = orgs
      .map((node) => sameAsHosts(node, siteHost))
      .reduce((best, list) => (list.length > best.length ? list : best));
    const status = hosts.length >= SAME_AS.pass ? 'pass' : hosts.length > 0 ? 'warn' : 'fail';
    const missing = SAME_AS_PROFILES.filter(
      (p) => !hosts.some((h) => p.hosts.some((base) => onHost(h, base))),
    ).map((p) => p.name);
    const reason =
      status === 'pass'
        ? null
        : `${hosts.length === 0 ? 'The Organization markup has no sameAs link to an https profile on another site' : `sameAs links to one other site only (${hosts[0]})`}. Add the brand's official profiles, such as ${missing.slice(0, 4).join(', ')}.`;
    return {
      status,
      score: status === 'pass' ? 1 : status === 'warn' ? 0.5 : 0,
      evidence: {
        organizations: orgs.length,
        hosts: hosts.slice(0, SAME_AS.shown),
        missingProfiles: missing,
        ...(reason ? { reason } : {}),
      },
    };
  },
};

/** Article markup types whose attribution fields are read: Article and its subtypes. */
const ARTICLE_TYPES = new Set([
  'article',
  'newsarticle',
  'blogposting',
  'techarticle',
  'scholarlyarticle',
  'liveblogposting',
  'reportagenewsarticle',
  'analysisnewsarticle',
  'opinionnewsarticle',
  'reviewnewsarticle',
  'backgroundnewsarticle',
  'socialmediaposting',
  'report',
]);

/** An article's headline: Google shows at most this many characters of it. */
export const ARTICLE_HEADLINE_MAX = 110;

/** What each found field adds to the score; the publisher's logo adds the rest. */
const ATTRIBUTION_WEIGHT = { field: 0.3, logo: 0.1 };

/**
 * The node a value names: the value itself, or the node in the page's
 * markup whose @id it gives ({ "@id": "#org" }, as Yoast writes a publisher).
 */
function resolveNode(value, byId) {
  const node = Array.isArray(value) ? value.find((v) => v && typeof v === 'object') : value;
  if (!node || typeof node !== 'object') return null;
  if (nonEmptyString(node.name) || typesOf(node).length > 0) return node;
  return nonEmptyString(node['@id']) ? (byId.get(node['@id']) ?? null) : null;
}

/** One article node's headline, image and publisher (with its logo). */
function readAttribution(node, byId) {
  const headline = nonEmptyString(node.headline) ? node.headline.replace(/\s+/g, ' ').trim() : '';
  const publisher = resolveNode(node.publisher, byId);
  const publisherTypes = publisher ? typesOf(publisher) : [];
  const isOrganization =
    publisher !== null &&
    nonEmptyString(publisher.name) &&
    (publisherTypes.length === 0 || publisherTypes.some((t) => ORGANIZATION_TYPES.has(t)));
  const checks = {
    headline: headline.length > 0 && headline.length <= ARTICLE_HEADLINE_MAX,
    image: hasImage(resolveNode(node.image, byId) ?? node.image),
    publisher: isOrganization,
  };
  const problems = [];
  if (!headline) problems.push('no headline');
  else if (!checks.headline) {
    problems.push(
      `the headline is ${headline.length} characters (at most ${ARTICLE_HEADLINE_MAX})`,
    );
  }
  if (!checks.image) problems.push('no image');
  if (!checks.publisher) {
    problems.push(
      publisher && !nonEmptyString(publisher.name)
        ? 'a publisher without a name'
        : publisher && nonEmptyString(publisher.name)
          ? 'a publisher that is not an Organization'
          : 'no publisher',
    );
  }
  const logo = isOrganization && hasImage(resolveNode(publisher.logo, byId) ?? publisher.logo);
  const found = Object.values(checks).filter(Boolean).length;
  return {
    found,
    logo,
    score: found * ATTRIBUTION_WEIGHT.field + (logo ? ATTRIBUTION_WEIGHT.logo : 0),
    present: Object.keys(checks).filter((k) => checks[k]),
    problems,
    headlineLength: headline.length,
  };
}

/**
 * The fields engines attribute and show an article with: a headline of at
 * most 110 characters, an image, and a publisher Organization with a name
 * (a logo adds to the score). Dates and the author are read by other checks.
 * Pages without article markup are n/a.
 */
export const articleAttribution = {
  key: 'article-attribution',
  evaluate(ctx) {
    const nodes = allNodes(jsonLd(ctx).nodes);
    const articles = nodes.filter((n) => typesOf(n).some((t) => ARTICLE_TYPES.has(t)));
    if (articles.length === 0) {
      return { status: 'na', score: null, evidence: { articles: 0 } };
    }
    const byId = new Map(nodes.filter((n) => nonEmptyString(n['@id'])).map((n) => [n['@id'], n]));
    const best = articles
      .map((node) => readAttribution(node, byId))
      .reduce((a, b) => (b.score > a.score ? b : a));
    const status = best.found === 3 ? 'pass' : best.found === 2 ? 'warn' : 'fail';
    const notes = [...best.problems];
    if (best.present.includes('publisher') && !best.logo) notes.push('the publisher has no logo');
    return {
      status,
      score: Number(best.score.toFixed(2)),
      evidence: {
        articles: articles.length,
        present: best.present,
        publisherLogo: best.logo,
        headlineLength: best.headlineLength,
        ...(notes.length > 0 ? { reason: `Article markup: ${notes.join('; ')}.` } : {}),
      },
    };
  },
};

/**
 * Page `<title>` tag in `<head>`: checks that there is exactly one non-empty
 * title, 15–65 characters after collapsing whitespace, and not only the
 * site/brand name. Any `<title>` inside an inline `<svg>` is ignored.
 */
export const titleTag = {
  key: 'title-tag',
  evaluate(ctx) {
    const titles = ctx.$('head title').filter((_, el) => ctx.$(el).closest('svg').length === 0);
    const count = titles.length;
    if (count === 0) {
      return {
        status: 'fail',
        score: 0,
        evidence: { count: 0, length: 0, title: '', reason: 'no <title> tag in <head>' },
      };
    }

    const text = titles.first().text().replace(/\s+/g, ' ').trim();
    const length = text.length;
    if (length === 0) {
      return {
        status: 'fail',
        score: 0,
        evidence: { count, length: 0, title: '', reason: 'empty <title> tag' },
      };
    }

    const issues = [];
    if (count > 1) {
      issues.push(`${count} <title> tags found`);
    }
    if (length < 15) {
      issues.push(`title is too short (${length} chars; aim for 15–65)`);
    } else if (length > 65) {
      issues.push(`title is too long (${length} chars; aim for 15–65)`);
    }

    const normalizedTitle = text.toLowerCase();
    const siteNames = new Set();
    const ogSiteName = metaContent(ctx, 'og:site_name');
    if (ogSiteName) {
      siteNames.add(ogSiteName.replace(/\s+/g, ' ').trim().toLowerCase());
    }
    for (const node of allNodes(jsonLd(ctx).nodes)) {
      if (typesOf(node).includes('organization') && nonEmptyString(node.name)) {
        siteNames.add(node.name.replace(/\s+/g, ' ').trim().toLowerCase());
      }
    }
    if (siteNames.has(normalizedTitle)) {
      issues.push(`title is only the site name ("${text.slice(0, 60)}")`);
    }

    const status = issues.length > 0 ? 'warn' : 'pass';
    const score = status === 'pass' ? 1 : 0.5;
    return {
      status,
      score,
      evidence: {
        count,
        length,
        title: text.slice(0, 120),
        ...(issues.length > 0 ? { reason: issues.join('; ') } : {}),
      },
    };
  },
};

export const structureSignals = [
  structuralDepth,
  internalLinking,
  pageWeight,
  noJsContent,
  embeddedMainContent,
  jsonLdPresence,
  jsonLdValidity,
  jsonLdRelevance,
  visibleFacts,
  faqSchema,
  productStructuredData,
  breadcrumbStructuredData,
  organizationSameAs,
  articleAttribution,
  titleTag,
  h1Quality,
  h2Coverage,
  questionHeadings,
  lists,
  tables,
  altText,
  openGraph,
];
