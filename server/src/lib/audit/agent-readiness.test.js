import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { auditContextOf } from './html-context.js';
import { runSignals } from './engine.js';
import { evaluateGoogleEligibility } from './google-eligibility.js';
import { READINESS_BOTS, READINESS_LEVELS, evaluateAgentReadiness } from './agent-readiness.js';
import {
  isProductPage,
  productLink,
  readProductPage,
  sellsProducts,
} from './agent-readiness-product.js';

/**
 * The agent readiness level (#3832): every rule that passes, warns, fails or
 * says nothing, and the level they add up to.
 */

const catalog = createRequire(import.meta.url)('./agent-readiness.json');

const PROSE = Array.from(
  { length: 12 },
  (_, i) =>
    `<p>Our roastery number ${i} buys green beans from small farms and roasts them every Tuesday morning for the city.</p>`,
).join('');
const NAV = `<nav><a href="/">Home</a><a href="/products">Products</a><a href="/about">About us</a>
  <a href="/blog">Blog</a><a href="/faq">Questions</a><a href="/contact">Contact</a></nav>`;
const OFFER = {
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: 'Ethiopia 250 g',
  offers: {
    '@type': 'Offer',
    price: '420.00',
    priceCurrency: 'TRY',
    availability: 'https://schema.org/InStock',
  },
};
const ld = (node) => `<script type="application/ld+json">${JSON.stringify(node)}</script>`;
const pageOf = ({ head = '', main = '', foot = '', nav = NAV, prose = PROSE } = {}) =>
  `<html lang="en"><head><title>Kuzey</title>${head}</head><body>${nav}<main><h1>Coffee</h1>${prose}${main}</main><footer>${foot}</footer></body></html>`;

const letIn = (over = {}) => ({
  tested: true,
  control: 200,
  bots: ['oai-searchbot', 'chatgpt-user', 'perplexitybot', 'gptbot'].map((key) => ({
    key,
    live: over[key] ?? 'ok',
  })),
});

/** A page as the audit reads it, everything in order unless said otherwise. */
function ctxOf(html, over = {}) {
  const base = auditContextOf({
    url: over.url ?? 'https://kuzey.example/features',
    statusCode: 200,
    html,
    robotsTxt: over.robotsTxt === undefined ? 'User-agent: *\nAllow: /' : over.robotsTxt,
    llmsTxt: null,
  });
  return {
    ...base,
    botAccess: letIn(),
    rawPage: { html, from: 'chatgpt-user' },
    sitemapEntry: { listed: true, lastmod: null },
    sitemapState: 'read',
    ...over,
  };
}
const SIGN_UP = '<a href="/signup">Sign up</a>';
const goodPage = (over = {}) => ctxOf(pageOf({ main: SIGN_UP }), over);
const levelOf = (group, key) => group.levels.find((l) => l.key === key);
const checkOf = (group, key) => group.levels.flatMap((l) => l.checks).find((c) => c.key === key);
/** One check's result on a page. */
const run = (key, ctx, opts) => checkOf(evaluateAgentReadiness(ctx, opts), key);

const STORE = {
  head: ld(OFFER),
  main: '<p>420,00 ₺</p><p>In stock. Free delivery, 14 day returns.</p><button>Add to cart</button>',
};
const store = (parts = {}, over = {}) =>
  ctxOf(pageOf({ ...STORE, ...parts }), {
    url: 'https://kuzey.example/products/ethiopia',
    ...over,
  });

describe('the level', () => {
  it('is every level that applies when nothing fails, a site with nothing to buy out of four', () => {
    const group = evaluateAgentReadiness(goodPage());
    expect(group).toMatchObject({ version: catalog.version, level: 4, of: 4, productUrl: null });
    expect(levelOf(group, 'buyable')).toEqual({
      key: 'buyable',
      status: 'na',
      reason: 'not_sold',
      checks: [],
    });
    const failed = group.levels.flatMap((l) => l.checks).filter((c) => c.status === 'fail');
    expect(failed).toEqual([]);
  });

  it('is five on a product page that can be bought from', () => {
    expect(evaluateAgentReadiness(store())).toMatchObject({ level: 5, of: 5 });
  });

  it('stops at the first level held, though higher ones are clear', () => {
    const group = evaluateAgentReadiness(goodPage({ sitemapEntry: null, sitemapState: 'missing' }));
    expect(group).toMatchObject({ level: 1, of: 4 });
    expect(group.levels.map((l) => l.status)).toEqual(['done', 'open', 'done', 'done', 'na']);
  });

  it('is nought when the assistants are kept out', () => {
    const group = evaluateAgentReadiness(goodPage({ robotsTxt: 'User-agent: *\nDisallow: /' }));
    expect(group.level).toBe(0);
  });

  it('is not held by a warning, nor by what couldn’t be checked', () => {
    const group = evaluateAgentReadiness(
      goodPage({ botAccess: null, rawPage: null, sitemapEntry: { listed: false } }),
    );
    expect(checkOf(group, 'answers').status).toBe('na');
    expect(checkOf(group, 'sitemap').status).toBe('warn');
    expect(checkOf(group, 'main-text').status).toBe('na');
    expect(group.level).toBe(4);
  });

  it('reads the same from the audit’s own results as worked out alone', async () => {
    const ctx = store();
    const signals = await runSignals(ctx);
    const google = evaluateGoogleEligibility(ctx);
    expect(evaluateAgentReadiness(ctx, { signals, google })).toEqual(evaluateAgentReadiness(ctx));
  });

  it('keeps the levels, checks and codes in the catalog', () => {
    const group = evaluateAgentReadiness(store());
    expect(READINESS_LEVELS).toEqual(['reachable', 'findable', 'readable', 'usable', 'buyable']);
    for (const level of group.levels) {
      expect(level.checks.map((c) => c.key)).toEqual(catalog.levels[level.key]);
      for (const c of level.checks) expect(catalog.codes[c.code]).toBe(c.status);
    }
  });

  it('says a check that throws wasn’t checked, and goes on', () => {
    const ctx = goodPage();
    const signals = [{ key: 'internal-linking', status: 'pass' }];
    const broken = { ...ctx, botAccess: { tested: true, bots: null } };
    const group = evaluateAgentReadiness(broken, { signals });
    expect(checkOf(group, 'answers')).toMatchObject({ code: 'not_checked', status: 'na' });
    expect(group.level).toBe(4);
  });
});

describe('reachable', () => {
  it('robots: named bots kept out fail; training-only bots don’t count; no file lets all in', () => {
    const blocked = 'User-agent: ChatGPT-User\nUser-agent: OAI-SearchBot\nDisallow: /';
    expect(run('robots', goodPage({ robotsTxt: blocked }))).toMatchObject({
      status: 'fail',
      code: 'robots_blocked',
      params: { bots: 'ChatGPT-User, OAI-SearchBot' },
    });
    const training = 'User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /';
    expect(run('robots', goodPage({ robotsTxt: training })).code).toBe('robots_ok');
    expect(run('robots', goodPage({ robotsTxt: null })).code).toBe('robots_none');
  });

  it('robots: reads the rule for this page, not only for the whole site', () => {
    const robotsTxt = 'User-agent: *\nDisallow: /features';
    expect(run('robots', goodPage({ robotsTxt })).code).toBe('robots_blocked');
    expect(run('robots', goodPage({ robotsTxt, url: 'https://kuzey.example/a' })).code).toBe(
      'robots_ok',
    );
  });

  it('answers: a refusal or a challenge page warns, a training bot’s refusal says nothing', () => {
    expect(run('answers', goodPage()).code).toBe('answers_ok');
    expect(run('answers', goodPage({ botAccess: letIn({ perplexitybot: 'blocked' }) }))).toEqual({
      key: 'answers',
      status: 'warn',
      code: 'answers_refused',
      params: { bots: 'PerplexityBot' },
    });
    expect(run('answers', goodPage({ botAccess: letIn({ gptbot: 'blocked' }) })).code).toBe(
      'answers_ok',
    );
    const challenge = { html: '<title>Just a moment...</title>', from: 'chatgpt-user' };
    expect(run('answers', goodPage({ rawPage: challenge })).code).toBe('answers_challenge');
    expect(run('answers', goodPage({ botAccess: { tested: false, bots: [] } })).status).toBe('na');
  });

  it('knows every assistant by the verified bot list', () => {
    expect(run('robots', goodPage()).params.bots.split(', ')).toHaveLength(READINESS_BOTS.length);
    expect(run('robots', goodPage()).params.bots).toContain('Claude-User');
  });
});

describe('findable', () => {
  it('sitemap: listed, not listed, none, or not read whole', () => {
    const of = (sitemapEntry, sitemapState) =>
      run('sitemap', goodPage({ sitemapEntry, sitemapState })).code;
    expect(of({ listed: true }, 'partial')).toBe('sitemap_ok');
    expect(of({ listed: false }, 'read')).toBe('sitemap_unlisted');
    expect(of({ listed: false }, 'partial')).toBe('sitemap_unknown');
    expect(of(null, 'missing')).toBe('sitemap_none');
    expect(of(null, 'unknown')).toBe('sitemap_unknown');
  });

  it('indexable: a noindex tag fails', () => {
    expect(run('indexable', goodPage()).code).toBe('index_ok');
    const html = pageOf({ head: '<meta name="robots" content="noindex">' });
    expect(run('indexable', ctxOf(html))).toMatchObject({ status: 'fail', code: 'index_noindex' });
  });

  it('links: five or more pass, one to four warn, none fails', () => {
    const links = (n) =>
      ctxOf(
        pageOf({
          nav: Array.from({ length: n }, (_, i) => `<a href="/p${i}">Page ${i}</a>`).join(''),
        }),
      );
    expect(run('links', links(5))).toMatchObject({ code: 'links_ok', params: { count: 5 } });
    expect(run('links', links(4)).code).toBe('links_few');
    expect(run('links', links(0)).code).toBe('links_none');
  });

  it('key pages: what’s sold and who sells it, by the link’s words or its address', () => {
    const of = (nav, lang = 'en') =>
      run('key-pages', ctxOf(pageOf({ nav }).replace('lang="en"', `lang="${lang}"`))).code;
    expect(of('<a href="/x">Pricing</a><a href="/about-us">Us</a>')).toBe('key_ok');
    expect(of('<a href="/1">Ürünler</a><a href="/2">HAKKIMIZDA</a>', 'tr')).toBe('key_ok');
    expect(of('<a href="/1">商品一覧</a><a href="/2">会社概要</a>', 'ja')).toBe('key_ok');
    expect(of('<a href="/x">Pricing</a>')).toBe('key_no_about');
    expect(of('<a href="/about">About</a>')).toBe('key_no_offer');
    expect(of('<a href="/x">Workshops</a>')).toBe('key_none');
    // A language the words don't cover isn't failed for having none of them.
    expect(of('<a href="/x">Tuotteet</a>', 'fi')).toBe('not_checked');
  });
});

describe('readable', () => {
  it('main text: how much of it needs JavaScript', () => {
    const paragraphs = Array.from({ length: 12 }, (_, i) => {
      const words = Array.from({ length: 12 }, (__, j) => `word${i}x${j}`);
      return `<p>${words.join(' ')}.</p>`;
    });
    const raw = (n) => ({ html: pageOf({ prose: paragraphs.slice(0, n).join('') }), from: 'x' });
    const page = ctxOf(pageOf({ prose: paragraphs.join('') }));
    const code = (n) => run('main-text', { ...page, rawPage: raw(n) }).code;
    expect(code(12)).toBe('text_ok');
    expect(code(9)).toBe('text_some');
    expect(run('main-text', { ...page, rawPage: raw(3) })).toMatchObject({
      status: 'fail',
      code: 'text_hidden',
      params: {
        percent: expect.any(Number),
        hidden: expect.any(Number),
        words: expect.any(Number),
      },
    });
    expect(run('main-text', { ...page, rawPage: null }).code).toBe('text_unknown');
  });

  it('wall and embeds: the audit’s own signals, by their status', () => {
    const wall = (status) =>
      run('wall', goodPage(), { signals: [{ key: 'gated-content', status }] }).code;
    expect(['pass', 'warn', 'fail', 'na'].map(wall)).toEqual([
      'wall_ok',
      'wall_part',
      'wall_full',
      'not_checked',
    ]);
    const embeds = (status) =>
      run('embeds', goodPage(), { signals: [{ key: 'embedded-main-content', status }] }).code;
    expect(['pass', 'warn', 'fail'].map(embeds)).toEqual([
      'embeds_ok',
      'embeds_some',
      'embeds_locked',
    ]);
  });
});

describe('usable', () => {
  const withMain = (main) => ctxOf(pageOf({ main }));

  it('form fields: every way a field gets a name', () => {
    const form = `<form><label for="a">Name</label><input id="a"><label>City <input></label>
      <input aria-label="Phone"><span id="z">Post code</span><input aria-labelledby="z">
      <textarea placeholder="Message"></textarea><select title="Size"></select>
      <input type="hidden" name="token"><input type="submit"></form>`;
    expect(run('form-fields', withMain(form))).toMatchObject({
      code: 'fields_ok',
      params: { count: 6, missing: 0 },
    });
  });

  it('form fields: most named warns, fewer fails, none on the page says nothing', () => {
    const fields = (good, bad) =>
      withMain('<input aria-label="A">'.repeat(good) + '<input>'.repeat(bad));
    expect(run('form-fields', fields(4, 1)).code).toBe('fields_some');
    expect(run('form-fields', fields(3, 1))).toMatchObject({
      status: 'fail',
      code: 'fields_many',
      params: { count: 4, missing: 1 },
    });
    expect(run('form-fields', withMain('<div style="display: none"><input></div>')).code).toBe(
      'fields_none',
    );
  });

  it('control names: text, a picture’s alt or a label; an icon alone has none', () => {
    const good =
      '<button aria-label="Menu"><svg></svg></button><a href="/x"><img alt="Logo" src="l.png"></a>';
    expect(run('control-names', withMain(good)).code).toBe('names_ok');
    const icon = '<button><svg></svg></button>';
    // Six named links in the menu.
    expect(run('control-names', withMain(icon))).toMatchObject({
      code: 'names_some',
      params: { count: 7, missing: 1 },
    });
    expect(run('control-names', withMain(icon.repeat(4))).code).toBe('names_many');
    expect(run('control-names', ctxOf(pageOf({ nav: '' }))).code).toBe('names_none');
  });

  it('next step: a real link or button passes, one only a script works fails, none warns', () => {
    const step = (main) => run('next-step', withMain(main));
    expect(step('<a href="/start">Get started</a>')).toMatchObject({
      code: 'step_ok',
      params: { label: 'Get started' },
    });
    expect(step('<button>Book a demo</button>').code).toBe('step_ok');
    expect(step('<div role="button" tabindex="0">Sign up</div>').code).toBe('step_ok');
    expect(step('<div onclick="go()">Sign up</div>')).toMatchObject({
      status: 'fail',
      code: 'step_script',
      params: { label: 'Sign up' },
    });
    expect(step('<a href="#">Sign up</a>').code).toBe('step_script');
    expect(step('<a href="javascript:go()">Sign up</a>').code).toBe('step_script');
    // One real way is enough.
    expect(step('<div onclick="go()">Sign up</div><a href="/s">Sign up</a>').code).toBe('step_ok');
    expect(step('<p>You can sign up later.</p>').code).toBe('step_none');
  });

  it('contact: a page, an e-mail or a phone; none fails', () => {
    const nav = '<a href="/a">Home</a>';
    const contact = (foot) => run('contact', ctxOf(pageOf({ nav, foot }))).code;
    expect(contact('<a href="mailto:hi@kuzey.example">Write</a>')).toBe('contact_ok');
    expect(contact('<a href="/bize-ulasin">Bize ulaşın</a>')).toBe('contact_ok');
    expect(contact('')).toBe('contact_none');
  });
});

describe('buyable', () => {
  it('price: in the product data with its currency, or in the text; only after JavaScript fails', () => {
    expect(run('price', store())).toMatchObject({
      code: 'price_ok',
      params: { value: '420.00 TRY' },
    });
    const head = '<meta property="og:type" content="product">';
    expect(run('price', store({ head })).params.value).toBe('420,00 ₺');
    const rawPage = { html: pageOf({ head, main: '' }), from: 'chatgpt-user' };
    expect(run('price', store({ head }, { rawPage }))).toMatchObject({
      status: 'fail',
      code: 'price_script',
    });
    const none = store({ head, main: '<p>Try 14 days free</p>' });
    expect(run('price', none).code).toBe('price_none');
  });

  it('stock: in the product data or in words', () => {
    const head = '<meta property="og:type" content="product">';
    expect(run('stock', store()).code).toBe('stock_ok');
    expect(run('stock', store({ head, main: 'Sold out' })).code).toBe('stock_ok');
    expect(run('stock', store({ head, main: '' })).code).toBe('stock_none');
    const rawPage = { html: pageOf({ head }), from: 'chatgpt-user' };
    expect(run('stock', store({ head }, { rawPage })).code).toBe('stock_script');
  });

  it('delivery and returns: in the text, a link or the product data', () => {
    const bare = '<p>420 ₺</p><button>Add to cart</button>';
    const group = evaluateAgentReadiness(store({ main: bare }));
    expect(checkOf(group, 'delivery').code).toBe('delivery_none');
    expect(checkOf(group, 'returns').code).toBe('returns_none');
    expect(group).toMatchObject({ level: 4, of: 5 });
    const foot = '<a href="/pages/shipping">Info</a><a href="/iade-kosullari">İade koşulları</a>';
    const linked = evaluateAgentReadiness(store({ main: bare, foot }));
    expect(checkOf(linked, 'delivery').code).toBe('delivery_ok');
    expect(checkOf(linked, 'returns').code).toBe('returns_ok');
    const offers = { ...OFFER.offers, shippingDetails: {}, hasMerchantReturnPolicy: {} };
    const marked = evaluateAgentReadiness(store({ main: bare, head: ld({ ...OFFER, offers }) }));
    expect(checkOf(marked, 'delivery').code).toBe('delivery_ok');
    expect(checkOf(marked, 'returns').code).toBe('returns_ok');
  });

  it('buy button: real, script-only, behind an account, missing or sold out', () => {
    const buy = (main, head = STORE.head) => run('buy-button', store({ main, head })).code;
    expect(buy('<button>Add to cart</button>')).toBe('buy_ok');
    expect(buy('<div class="btn" onclick="add()">Add to cart</div>')).toBe('buy_script');
    expect(buy('<a href="/account/login?next=1">Buy now</a>')).toBe('buy_account');
    expect(buy('')).toBe('buy_none');
    const offers = { ...OFFER.offers, availability: 'https://schema.org/OutOfStock' };
    expect(buy('', ld({ ...OFFER, offers }))).toBe('buy_unknown');
  });
});

describe('a store’s other pages', () => {
  const home = (over = {}) =>
    ctxOf(
      pageOf({
        nav: `${NAV}<a href="/cart">Cart</a><a href="/products/ethiopia#reviews">Ethiopia</a>`,
        foot: '<a href="/delivery">Delivery</a><a href="/returns">Returns</a>',
      }),
      { url: 'https://kuzey.example/', ...over },
    );
  const productHtml = pageOf({ head: ld(OFFER), main: '' });

  it('tells a store, its product page, and an article about someone else’s product apart', () => {
    expect(sellsProducts(home())).toBe(true);
    expect(isProductPage(home())).toBe(false);
    expect(isProductPage(store())).toBe(true);
    expect(sellsProducts(goodPage())).toBe(false);
    const review = ctxOf(
      pageOf({ head: ld(OFFER) + ld({ '@type': 'BlogPosting', headline: 'Best beans' }) }),
    );
    expect(sellsProducts(review)).toBe(false);
    // A service bought with "Buy now", without a cart, isn't a store either.
    expect(sellsProducts(ctxOf(pageOf({ main: '<button>Buy now</button>' })))).toBe(false);
  });

  it('reads one product page, on the page’s own site, and levels the store by it', async () => {
    const ctx = home();
    const fetchImpl = vi.fn(async (url) => ({ url, status: 200, html: productHtml }));
    const product = await readProductPage(ctx, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, opts] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://kuzey.example/products/ethiopia');
    expect(opts.allowUrl(new URL('https://www.kuzey.example/x'))).toBe(true);
    expect(opts.allowUrl(new URL('https://elsewhere.example/x'))).toBe(false);

    const group = evaluateAgentReadiness(ctx, { product });
    expect(group).toMatchObject({ of: 5, productUrl: 'https://kuzey.example/products/ethiopia' });
    // The footer's delivery and returns links are on the audited page; a
    // button isn't missed on a page read without JavaScript.
    expect(levelOf(group, 'buyable').checks.map((c) => c.code)).toEqual([
      'price_ok',
      'stock_ok',
      'delivery_ok',
      'returns_ok',
      'buy_unknown',
    ]);
  });

  it('leaves the level out when no product page could be read', async () => {
    const failing = vi.fn(async () => {
      throw new Error('timeout');
    });
    expect(await readProductPage(home(), { fetchImpl: failing })).toBeNull();
    const notAProduct = vi.fn(async (url) => ({ url, status: 200, html: pageOf({ nav: '' }) }));
    expect(await readProductPage(home(), { fetchImpl: notAProduct })).toBeNull();
    const group = evaluateAgentReadiness(home());
    expect(group.of).toBe(4);
    expect(levelOf(group, 'buyable')).toMatchObject({ status: 'na', reason: 'no_product_page' });
  });

  it('asks for nothing when there is no need, or robots.txt says no', async () => {
    const fetchImpl = vi.fn();
    await readProductPage(store(), { fetchImpl });
    await readProductPage(goodPage(), { fetchImpl });
    const robotsTxt = 'User-agent: *\nDisallow: /products/';
    expect(productLink(home({ robotsTxt }))).toBeNull();
    await readProductPage(home({ robotsTxt }), { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
