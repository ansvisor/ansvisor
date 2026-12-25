/**
 * Agent readiness (#3832): how far an AI agent acting for a person can get
 * from this page, in five levels, each needing every level below it.
 *
 *  1. reachable: robots.txt lets in the assistants that open pages for
 *     people (READINESS_BOTS), and the page answers them. Keeping out
 *     training-only bots (GPTBot, ClaudeBot) costs nothing here.
 *  2. findable: the page is in the sitemap, open to search, and links to
 *     other pages and to the site's key ones.
 *  3. readable: the main text is there without JavaScript, not behind a
 *     wall and not locked in images, PDFs or embeds.
 *  4. usable: form fields and controls have names, the next step is a real
 *     button or link, and there is a way to get in touch.
 *  5. buyable, only for a site that sells products: price, availability,
 *     delivery, returns and a real buy button. Read from the audited page
 *     when it is a product's, else from one product page it links to
 *     (agent-readiness-product.js). Nothing is ordered.
 *
 * Rules only, no AI model, over what the audit already read. A failed check
 * holds its level; a warning is shown and doesn't, nor does one that
 * couldn't be checked. A refusal seen only in the live bot test warns: a
 * firewall may let the real crawler in (bot-access.js). The level is never
 * part of the audit's score.
 *
 * Pure: no database, no fetching, so any page read into an audit context can
 * be levelled. Each check is a code and its values; the words are the
 * interface's (messages, auditReadiness), and agent-readiness.json lists
 * every level, check and code.
 */

import { createRequire } from 'node:module';
import { AI_BOTS } from '../ai-bots.js';
import { auditContextOf } from './html-context.js';
import { evaluateGoogleEligibility, googleCheckOf, robotsAllows } from './google-eligibility.js';
import { botProtectionPage } from './no-js.js';
import { hasWords, pathWords, READINESS_LANGUAGES } from './agent-readiness-words.js';
import { isProductPage, sellsProducts } from './agent-readiness-product.js';
import { allNodes, classifyLinks, jsonLd } from './signals/helpers.js';
import { guessLanguage, langAttribute } from './signals/language.js';
import { contactInfo } from './signals/eeat.js';
import { embeddedMainContent, internalLinking, noJsContent } from './signals/structure.js';
import { gatedContent } from './signals/trust.js';
import { markupFacts } from './signals/visible-facts.js';

const catalog = createRequire(import.meta.url)('./agent-readiness.json');

export const READINESS_VERSION = catalog.version;
export const READINESS_LEVELS = Object.freeze(Object.keys(catalog.levels));

/** The assistants that open or index pages to answer people, by their keys in ai-bots.json. */
export const READINESS_BOTS = ['chatgpt-user', 'oai-searchbot', 'perplexitybot', 'claude-user'];

export const READINESS = Object.freeze({
  /** Share of form fields, or of buttons and links, with a name: all pass, from this warns. */
  namedWarnFrom: 0.8,
  /** The longest label a button is read by, in characters. */
  labelMax: 60,
});

const nameOfBot = (key) => AI_BOTS.find((b) => b.key === key)?.name ?? key;
const found = (code, params) => ({ code, ...(params ? { params } : {}) });

// ─── What the page's elements say ────────────────────────────────────────────

/** Whether an element, or something around it, is hidden from everyone. */
function hidden($, el) {
  return $(el)
    .parents()
    .addBack()
    .toArray()
    .some((node) => {
      const $node = $(node);
      return (
        $node.is('[hidden], [aria-hidden="true"], template, noscript, dialog:not([open])') ||
        /display:none|visibility:hidden/.test(String($node.attr('style') ?? '').replace(/\s/g, ''))
      );
    });
}

const attr = ($el, name) => String($el.attr(name) ?? '').trim();

/** The name an element gives itself: aria-labelledby's text, aria-label, or title. */
function ariaName($, $el) {
  const by = attr($el, 'aria-labelledby')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) =>
      $('[id]')
        .filter((_, node) => $(node).attr('id') === id)
        .text(),
    )
    .join(' ')
    .trim();
  return by || attr($el, 'aria-label') || attr($el, 'title');
}

/** The text in an element, scripts and styles left out. */
const textIn = ($, $el) => {
  const copy = $el.clone();
  copy.find('script, style, template').remove();
  return copy.text().replace(/\s+/g, ' ').trim();
};

/** A button's or link's name: its own, its text, or its picture's. */
function controlName($, el) {
  const $el = $(el);
  if (el.tagName === 'input') {
    const type = attr($el, 'type').toLowerCase();
    // Submit and reset have a name of their own in every browser.
    const own = attr($el, 'value') || attr($el, 'alt') || ariaName($, $el);
    return own || (type === 'submit' || type === 'reset' ? type : '');
  }
  const picture = $el
    .find('img[alt], [aria-label], svg title')
    .toArray()
    .map((node) => attr($(node), 'alt') || attr($(node), 'aria-label') || $(node).text().trim())
    .find(Boolean);
  return ariaName($, $el) || textIn($, $el) || picture || '';
}

/** A form field's name: its label's text, its own, or its placeholder. */
function fieldName($, el) {
  const $el = $(el);
  const id = attr($el, 'id');
  const label = id
    ? $('label[for]')
        .filter((_, node) => $(node).attr('for') === id)
        .text()
        .trim()
    : '';
  if (label) return label;
  const around = $el.closest('label');
  if (around.length) {
    const copy = around.clone();
    copy.find('input, select, textarea, script, style').remove();
    if (copy.text().trim()) return copy.text().trim();
  }
  return ariaName($, $el) || attr($el, 'placeholder');
}

const NOT_FIELDS = ['hidden', 'submit', 'button', 'image', 'reset'];
const REAL_CONTROL = 'button, a, input, [role="button"], [role="link"]';

/** Whether a control works as one: a button, or a link with an address. */
function isReal($, el) {
  const $el = $(el);
  if (el.tagName === 'button' || el.tagName === 'input') return true;
  const href = attr($el, 'href');
  if (el.tagName === 'a' && href && href !== '#' && !/^javascript:/i.test(href)) return true;
  // Built from another element but announced and focusable as a button.
  return $el.is('[role="button"][tabindex], [role="link"][tabindex]');
}

/**
 * The page's controls labelled with one of a kind's words: the ones that are
 * real, and the ones only a script makes work (a <div onclick>, a link to "#").
 */
function controlsFor($, kind) {
  const real = [];
  const scripted = [];
  const seen = $(`${REAL_CONTROL}, [onclick], [class*="btn" i], [class*="button" i]`)
    .toArray()
    // The wrapper or the inside of a real control is that control.
    .filter((el) => $(el).is(REAL_CONTROL) || !$(el).find(REAL_CONTROL).length)
    .filter((el) => $(el).is(REAL_CONTROL) || !$(el).parents(REAL_CONTROL).length);
  for (const el of seen) {
    const label = controlName($, el).replace(/\s+/g, ' ');
    if (!label || label.length > READINESS.labelMax || !hasWords(kind, label)) continue;
    if (hidden($, el)) continue;
    (isReal($, el) ? real : scripted).push({ el, label });
  }
  return { real, scripted };
}

/** Whether the page is in a language the words cover: one that isn't says nothing by having none. */
function wordsCover(ctx) {
  const language = langAttribute(ctx.$('html').attr('lang')) ?? guessLanguage(ctx.text);
  return !language || READINESS_LANGUAGES.has(String(language).slice(0, 2).toLowerCase());
}

const nothingFound = (ctx, code) => found(wordsCover(ctx) ? code : 'not_checked');

const NO_TEXT = new Set(['script', 'style', 'noscript', 'template', 'svg']);
const spacedTexts = new WeakMap();

/** The page's text with a space between its elements: `ctx.text` runs "420 ₺" into the "In stock" below it. */
function spacedText(ctx) {
  if (!spacedTexts.has(ctx)) {
    const parts = [];
    const stack = ctx.$('body').toArray();
    while (stack.length) {
      const node = stack.pop();
      if (node.type === 'text') parts.push(node.data);
      else if (!NO_TEXT.has(node.name)) stack.push(...[...(node.children ?? [])].reverse());
    }
    spacedTexts.set(ctx, parts.join(' ').replace(/\s+/g, ' ').trim());
  }
  return spacedTexts.get(ctx);
}

/** Whether one of a kind's words is in the page's text or in a link's address. */
const mentions = (ctx, kind) =>
  hasWords(kind, spacedText(ctx)) ||
  classifyLinks(ctx).internal.some((url) => hasWords(kind, pathWords(url)));

// ─── The checks ──────────────────────────────────────────────────────────────

/** A signal's result: the audit's own when given, else worked out here. */
const signalOf = (page, signal) => page.signals.get(signal.key) ?? signal.evaluate(page.ctx);

const bySignal = (result, codes) => codes[result.status] ?? 'not_checked';

const CHECKS = {
  robots({ ctx }) {
    if (!ctx.robotsTxt) return found('robots_none');
    const url = new URL(ctx.url);
    const out = READINESS_BOTS.filter(
      (key) => !robotsAllows(ctx.robotsTxt, key, `${url.pathname}${url.search}`).allowed,
    );
    if (out.length) return found('robots_blocked', { bots: out.map(nameOfBot).join(', ') });
    return found('robots_ok', { bots: READINESS_BOTS.map(nameOfBot).join(', ') });
  },

  answers({ ctx }) {
    const live = ctx.botAccess;
    if (!live?.tested) return found('answers_unknown');
    const asked = live.bots.filter((b) => READINESS_BOTS.includes(b.key));
    const refused = asked.filter((b) => b.live === 'blocked');
    if (refused.length) {
      return found('answers_refused', { bots: refused.map((b) => nameOfBot(b.key)).join(', ') });
    }
    if (ctx.rawPage?.html && botProtectionPage(ctx.rawPage.html, ctx.html)) {
      return found('answers_challenge');
    }
    return found(asked.some((b) => b.live === 'ok') ? 'answers_ok' : 'answers_unknown');
  },

  sitemap({ ctx }) {
    if (ctx.sitemapEntry?.listed) return found('sitemap_ok');
    if (ctx.sitemapState === 'missing') return found('sitemap_none');
    if (ctx.sitemapState === 'read') return found('sitemap_unlisted');
    return found('sitemap_unknown');
  },

  indexable({ google }) {
    const check = googleCheckOf(google, 'google-indexable');
    if (!check) return found('not_checked');
    const noindex = check.findings.some((f) => /^(?:meta|header)_noindex$/.test(f.code));
    return found(noindex ? 'index_noindex' : 'index_ok');
  },

  links(page) {
    const result = signalOf(page, internalLinking);
    const count = result.evidence?.internalLinks ?? 0;
    return found(bySignal(result, { pass: 'links_ok', warn: 'links_few', fail: 'links_none' }), {
      count,
    });
  },

  'key-pages'({ ctx }) {
    const links = ctx
      .$('a[href]')
      .toArray()
      .map((el) => {
        try {
          const url = new URL(ctx.$(el).attr('href'), ctx.url);
          return /^https?:$/.test(url.protocol)
            ? `${pathWords(url)} | ${controlName(ctx.$, el).slice(0, READINESS.labelMax)}`
            : '';
        } catch {
          return '';
        }
      });
    const about = links.some((words) => hasWords('about', words));
    const offer = links.some((words) => hasWords('offer', words));
    if (about && offer) return found('key_ok');
    if (!about && !offer) return nothingFound(ctx, 'key_none');
    return nothingFound(ctx, about ? 'key_no_offer' : 'key_no_about');
  },

  'main-text'(page) {
    const result = signalOf(page, noJsContent);
    const { hiddenPercent, hiddenWords, mainWords } = result.evidence ?? {};
    if (result.status === 'na') return found('text_unknown');
    return found(bySignal(result, { pass: 'text_ok', warn: 'text_some', fail: 'text_hidden' }), {
      percent: hiddenPercent ?? 0,
      hidden: hiddenWords ?? 0,
      words: mainWords ?? 0,
    });
  },

  wall(page) {
    return found(
      bySignal(signalOf(page, gatedContent), {
        pass: 'wall_ok',
        warn: 'wall_part',
        fail: 'wall_full',
      }),
    );
  },

  embeds(page) {
    return found(
      bySignal(signalOf(page, embeddedMainContent), {
        pass: 'embeds_ok',
        warn: 'embeds_some',
        fail: 'embeds_locked',
      }),
    );
  },

  'form-fields'({ ctx: { $ } }) {
    const fields = $('input, select, textarea')
      .toArray()
      .filter((el) => !NOT_FIELDS.includes(attr($(el), 'type').toLowerCase()))
      .filter((el) => !hidden($, el));
    if (!fields.length) return found('fields_none');
    return named('fields', fields.length, fields.filter((el) => !fieldName($, el)).length);
  },

  'control-names'({ ctx: { $ } }) {
    const controls = $(
      'button, a[href], [role="button"], input[type="submit" i], input[type="button" i], input[type="image" i]',
    )
      .toArray()
      .filter((el) => !hidden($, el));
    if (!controls.length) return found('names_none');
    return named('names', controls.length, controls.filter((el) => !controlName($, el)).length);
  },

  'next-step'({ ctx }) {
    const kinds = ['step', 'buy'].map((kind) => controlsFor(ctx.$, kind));
    const real = kinds.flatMap((k) => k.real)[0];
    if (real) return found('step_ok', { label: real.label });
    const scripted = kinds.flatMap((k) => k.scripted)[0];
    if (scripted) return found('step_script', { label: scripted.label });
    return nothingFound(ctx, 'step_none');
  },

  contact(page) {
    if (signalOf(page, contactInfo).status === 'pass') return found('contact_ok');
    const { ctx } = page;
    const link = ctx
      .$('a[href]')
      .toArray()
      .some((el) => hasWords('contact', controlName(ctx.$, el)));
    return link ? found('contact_ok') : nothingFound(ctx, 'contact_none');
  },

  price({ shop }) {
    const value = priceOf(shop.read);
    if (value) return found('price_ok', { value });
    return found(shop.rendered && priceOf(shop.rendered) ? 'price_script' : 'price_none');
  },

  stock({ shop }) {
    if (stockShown(shop.read)) return found('stock_ok');
    if (shop.rendered && stockShown(shop.rendered)) return found('stock_script');
    return nothingFound(shop.read, 'stock_none');
  },

  delivery({ shop }) {
    const shown = shop.all.some(
      (ctx) => mentions(ctx, 'delivery') || marksUp(ctx, 'shippingDetails'),
    );
    return shown ? found('delivery_ok') : nothingFound(shop.read, 'delivery_none');
  },

  returns({ shop }) {
    const shown = shop.all.some(
      (ctx) => mentions(ctx, 'returns') || marksUp(ctx, 'hasMerchantReturnPolicy'),
    );
    return shown ? found('returns_ok') : nothingFound(shop.read, 'returns_none');
  },

  'buy-button'({ shop }) {
    // The page as a browser has it, when there is one: a button is a browser's to press.
    const ctx = shop.rendered ?? shop.read;
    const { real, scripted } = controlsFor(ctx.$, 'buy');
    const open = real.find(({ el }) => !needsAccount(ctx, el));
    if (open) return found('buy_ok', { label: open.label });
    if (real.length) return found('buy_account', { label: real[0].label });
    if (scripted.length) return found('buy_script', { label: scripted[0].label });
    // Out of stock, or read without JavaScript, a missing button says nothing.
    if (!shop.rendered || soldOut(ctx)) return found('buy_unknown');
    return nothingFound(ctx, 'buy_none');
  },
};

/** Fields or controls with a name: all, most (READINESS.namedWarnFrom) or fewer. */
function named(prefix, count, missing) {
  const params = { count, missing };
  if (!missing) return found(`${prefix}_ok`, params);
  const most = (count - missing) / count >= READINESS.namedWarnFrom;
  return found(`${prefix}_${most ? 'some' : 'many'}`, params);
}

// ─── The store's page ────────────────────────────────────────────────────────

/** An amount beside its currency's sign, or its code in capitals ("try 14 days" is no price). */
const PRICE_SIGNS = [
  String.raw`(?:[$€£¥₺₩₹₽]|zł|R\$|円|元|원|ر\.س|د\.إ)`,
  String.raw`(?:USD|EUR|GBP|TRY|TL|JPY|CNY|KRW|PLN|BRL|AED|SAR)`,
].join('|');
const PRICE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${PRICE_SIGNS})\s?\d[\d.,]{0,15}|\d[\d.,\s]{0,15}(?:${PRICE_SIGNS})(?![\p{L}\p{N}])`,
  'u',
);

/** The page's price as written: in its product data with a currency, else in its text. */
function priceOf(ctx) {
  const { nodes } = jsonLd(ctx);
  const fact = markupFacts(nodes).find((f) => f.fact === 'price');
  const currency = allNodes(nodes)
    .flatMap((n) => [n.priceCurrency, n.priceSpecification?.priceCurrency])
    .find((c) => typeof c === 'string' && c.trim());
  if (fact && currency) return `${fact.value} ${currency.trim()}`;
  return spacedText(ctx).match(PRICE)?.[0].trim().slice(0, 40) ?? null;
}

const availabilityFact = (ctx) =>
  markupFacts(jsonLd(ctx).nodes).find((f) => f.fact === 'availability');
const stockShown = (ctx) => Boolean(availabilityFact(ctx)) || hasWords('stock', spacedText(ctx));
const soldOut = (ctx) =>
  /outofstock|soldout|discontinued/i.test(availabilityFact(ctx)?.value ?? '');
const marksUp = (ctx, field) => allNodes(jsonLd(ctx).nodes).some((n) => n[field]);

const ACCOUNT_PATH =
  /\/(?:log-?in|sign-?in|sign-?up|register|account|giris|uye-girisi|uyelik|anmelden|connexion)(?:[/.]|$)/i;
function needsAccount(ctx, el) {
  if (el.tagName !== 'a') return false;
  try {
    return ACCOUNT_PATH.test(new URL(ctx.$(el).attr('href'), ctx.url).pathname);
  } catch {
    return false;
  }
}

/**
 * The page the store's level is read from, as an AI bot gets it (`read`)
 * and as a browser has it (`rendered`, null for the extra page, read
 * without one); `all` also has the audited page, whose footer links count.
 */
function shopOf(ctx, product) {
  if (!isProductPage(ctx))
    return product ? { read: product, rendered: null, all: [product, ctx] } : null;
  const raw = ctx.rawPage?.html;
  if (!raw || botProtectionPage(raw, ctx.html)) return { read: ctx, rendered: ctx, all: [ctx] };
  const read = auditContextOf({ ...ctx, html: raw });
  return { read, rendered: ctx, all: [read, ctx] };
}

// ─── The level ───────────────────────────────────────────────────────────────

function check(key, page) {
  let result;
  try {
    result = CHECKS[key](page);
  } catch {
    // One check that can't be worked out never sinks the level.
    result = found('not_checked');
  }
  return { key, status: catalog.codes[result.code], ...result };
}

/**
 * The page's agent readiness.
 *
 * @param {import('./context.js').AuditContext} ctx
 * @param {{ signals?: { key: string, status: string, evidence?: object }[], google?: object|null,
 *   product?: import('./context.js').AuditContext|null }} [opts]
 *   `signals` and `google`: the audit's own results, reused instead of worked
 *   out again; `product`: the product page read for a store's other pages
 *   (agent-readiness-product.js readProductPage)
 * @returns {{ version: number, level: number, of: number, productUrl: string|null,
 *   levels: { key: string, status: 'done'|'open'|'na', reason?: 'not_sold'|'no_product_page',
 *     checks: { key: string, status: string, code: string, params?: object }[] }[] }}
 *   `level`: how many levels are reached, of the `of` that apply; a level
 *   that doesn't apply has no checks and a reason
 */
export function evaluateAgentReadiness(ctx, { signals = [], google, product = null } = {}) {
  const shop = shopOf(ctx, product);
  const page = {
    ctx,
    shop,
    signals: new Map(signals.map((s) => [s.key, s])),
    google: google ?? evaluateGoogleEligibility(ctx),
  };
  let level = 0;
  let of = 0;
  const levels = READINESS_LEVELS.map((key) => {
    if (key === 'buyable' && !shop) {
      const reason = sellsProducts(ctx) ? 'no_product_page' : 'not_sold';
      return { key, status: 'na', reason, checks: [] };
    }
    const checks = catalog.levels[key].map((name) => check(name, page));
    const clear = !checks.some((c) => c.status === 'fail');
    // Reached only with every level below it: the first one held ends the count.
    if (clear && level === of) level += 1;
    of += 1;
    return { key, status: clear ? 'done' : 'open', checks };
  });
  return {
    version: READINESS_VERSION,
    level,
    of,
    productUrl: shop && shop.read === product ? product.url : null,
    levels,
  };
}
