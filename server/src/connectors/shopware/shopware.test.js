import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { syncSource } from '../../lib/catalog/sources.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import { MAX_PAGES } from './index.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

// Answers shaped as Shopware 6.7's Admin API gave them to these same calls
// (its demo shop, in Docker), with made-up products on a shop.example address
// and page totals set for the test.
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/catalog.json', import.meta.url), 'utf8'),
);
const connector = connectorFor('shopware');
const KEYS = { clientId: 'SWIAFIXTUREKEY', clientSecret: 'fixturesecret0123456789' };
const TOKEN = 'fixture.token.0123456789';
const input = { url: 'https://shop.example', ...KEYS };
const NOW = Date.parse('2026-12-27T12:00:00Z');

const [{ id: CHANNEL, navigationCategoryId: MENU }, { id: OTHER_CHANNEL }] =
  fixture.salesChannels.data;
const STORE_API = `/api/_proxy/store-api/${CHANNEL}`;
const CONTEXT = `${STORE_API}/context`;
const [OTHER_RULE, RULE] = fixture.context.context.ruleIds;
const EURO = fixture.context.currency.id;
const GERMAN = 'de000000000000000000000000000000';
const DOLLAR = 'd0000000000000000000000000000000';

let api;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(async () => {
  vi.useRealTimers();
  await api?.close();
  api = null;
});

const refusal = (status, code, title) => ({
  status,
  json: { errors: [{ status: String(status), code, title }] },
});

/** `request`, sending shop.example's calls to the fake API. */
const request = (url, opts) => {
  expect(new URL(url).origin).toMatch(/^https:\/\/(www\.)?shop\.example$/);
  return api.request(api.origin + new URL(url).pathname, opts);
};

/**
 * A fake Shopware holding the fixture, installed in `folder` of a host whose
 * own root answers `root`. `answers` are given, in order, in place of the
 * second product page; the integration's role can't read `refused`.
 */
async function store({ answers = [], folder = '', root, refused } = {}) {
  const data = globalThis.structuredClone(fixture);
  const authed = (handler) => (req) =>
    req.headers.authorization === `Bearer ${TOKEN}`
      ? handler(req)
      : refusal(401, '9', 'The resource owner or authorization server denied the request.');
  const search = (entity, handler) =>
    authed((req) =>
      entity === refused
        ? refusal(403, 'FRAMEWORK__MISSING_PRIVILEGE_ERROR', 'Forbidden')
        : { json: globalThis.structuredClone(handler(req)) },
    );
  await api?.close();
  api = await startFakeApi({
    'POST /api/oauth/token': () => root,
    [`POST ${folder}/api/oauth/token`]: ({ body }) =>
      body.client_id === KEYS.clientId && body.client_secret === KEYS.clientSecret
        ? { json: { token_type: 'Bearer', expires_in: 600, access_token: TOKEN } }
        : refusal(401, '4', 'Client authentication failed'),
    [`GET ${folder}${CONTEXT}`]: authed(() => ({ json: data.context })),
    // A product with this tax, if any.
    [`POST ${folder}${STORE_API}/product`]: authed(({ body }) => ({
      json: { elements: data.priced[body.filter[0].value] ?? [] },
    })),
    [`POST ${folder}/api/search/sales-channel`]: search('sales-channel', () => data.salesChannels),
    [`POST ${folder}/api/search/system-config`]: search('system-config', () => data.settings),
    [`POST ${folder}/api/search/category`]: search('category', () => data.categories),
    [`POST ${folder}/api/search/product`]: (req) => {
      const { page, limit } = req.body;
      if (page === 2 && answers.length) return answers.shift();
      const { total, data: rows } = data.pages[page - 1];
      return search('product', () => ({ total, data: rows.slice(0, limit) }))(req);
    },
  });
  return data;
}

async function setup({ url = input.url, change, ...options } = {}) {
  const data = await store(options);
  change?.(data);
  const { credentials, ...source } = await connector.connect({ ...input, url }, { request });
  const result = await runSync(connector, source, { credentials, request });
  const row = result.fake.rows('catalog_sources')[0];
  const repeat = (send = request) => syncSource(row, { db: result.fake.db, request: send });
  const bySku = (sku) => result.variants.find((variant) => variant.sku === sku);
  return { data, result, repeat, bySku };
}

const bagIn = (data) => data.pages[0].data[0];
const price = (gross, more) => ({ currencyId: EURO, gross, net: gross / 1.19, ...more });

describe('connect', () => {
  it('lists the store with its fields, the secret key as a secret', () => {
    expect(storeConnectors().find((c) => c.kind === 'shopware')).toMatchObject({
      label: 'Shopware',
      fields: [
        { name: 'url', secret: false },
        { name: 'clientId', secret: false },
        { name: 'clientSecret', secret: true },
      ],
    });
  });

  it('signs in, checks what it will read and names the store by its address', async () => {
    await store();
    expect(await connector.connect(input, { request })).toEqual({
      account: 'shop.example',
      url: 'https://shop.example',
      credentials: { ...KEYS, apiUrl: 'https://shop.example' },
    });
    expect(api.calls.map((c) => [c.method, c.path])).toEqual([
      ['POST', '/api/oauth/token'],
      ['POST', '/api/search/sales-channel'],
      ['GET', CONTEXT],
      ['POST', '/api/search/product'],
    ]);
    expect(api.calls[0].body).toEqual({
      grant_type: 'client_credentials',
      client_id: KEYS.clientId,
      client_secret: KEYS.clientSecret,
    });
    // The keys go to the sign-in only: the other calls carry its token, in a header.
    expect(JSON.stringify(api.calls.slice(1))).not.toContain(KEYS.clientSecret);
    expect(api.calls.slice(1).every((c) => c.headers.authorization === `Bearer ${TOKEN}`)).toBe(
      true,
    );
    expect(api.calls[1].body.filter).toEqual([{ type: 'equals', field: 'active', value: true }]);
    expect(api.calls[3].body).toMatchObject({ page: 1, limit: 1 });
  });

  it.each([
    ['https://shop.example/', 'https://shop.example'],
    ['https://shop.example/admin#/sw/dashboard/index', 'https://shop.example'],
    ['https://shop.example/de/Reisetasche/TDB-1?ref=1', 'https://shop.example/de'],
    // Not /de: a folder is matched whole.
    ['https://shop.example/deals', 'https://shop.example'],
    [' https://shop.example/us ', 'https://shop.example/us'],
    ['https://www.shop.example/de', 'https://shop.example/de'],
  ])('takes %s for the shop at %s', async (url, shop) => {
    await store();
    expect(await connector.connect({ ...input, url }, { request })).toMatchObject({
      url: shop,
      account: shop.replace('https://', ''),
      credentials: { apiUrl: new URL(url).origin },
    });
  });

  it('takes the address as typed when the shop has it with "www." and without', async () => {
    const data = await store();
    const { domains } = data.salesChannels.data[0];
    domains.push({ ...domains[1], url: 'https://www.shop.example' });
    expect(
      await connector.connect({ ...input, url: 'https://www.shop.example' }, { request }),
    ).toMatchObject({ url: 'https://www.shop.example' });
  });

  it.each([
    ['answers 404', { status: 404 }],
    ['is another site', { text: '<html>Welcome</html>' }],
  ])('finds the API of a store in a folder of a host whose root %s', async (_what, root) => {
    const data = await store({ folder: '/shop', root });
    for (const domain of data.salesChannels.data[0].domains) {
      domain.url = domain.url.replace('shop.example', 'shop.example/shop');
    }
    expect(
      await connector.connect({ ...input, url: 'https://shop.example/shop/de' }, { request }),
    ).toMatchObject({
      url: 'https://shop.example/shop/de',
      credentials: { apiUrl: 'https://shop.example/shop' },
    });
    expect(api.calls.slice(0, 2).map((c) => c.path)).toEqual([
      '/api/oauth/token',
      '/shop/api/oauth/token',
    ]);
  });

  it('looks for the API three folders down at most, and in none on a host that is down', async () => {
    await store({ folder: '/a/b/c/d', root: { status: 404 } });
    const deep = { ...input, url: 'https://shop.example/a/b/c/d' };
    await expect(connector.connect(deep, { request })).rejects.toThrow(
      /didn't answer like a Shopware 6 store/,
    );
    expect(api.calls).toHaveLength(4);

    const down = vi.fn(async () => {
      throw new ConnectorHttpError('unreachable', "shop.example couldn't be reached");
    });
    await expect(connector.connect(deep, { request: down })).rejects.toThrow("couldn't be reached");
    expect(down).toHaveBeenCalledTimes(1);
  });

  it('asks which address to read when the typed one is none of the shop addresses', async () => {
    const data = await store();
    const { domains } = data.salesChannels.data[0];
    domains[0].url = 'http://shop.example/de';
    domains[1].url = 'http://shop.example/ch';
    domains.push({ ...domains[2], url: 'https://outlet.example' });
    await expect(connector.connect(input, { request })).rejects.toThrow(
      'This Shopware has more than one shop address. Paste the one to read: https://shop.example/de, https://shop.example/us, https://shop.example/ch.',
    );
    // As that says, also for one Shopware has with http only.
    expect(
      await connector.connect({ ...input, url: 'https://shop.example/ch' }, { request }),
    ).toMatchObject({ url: 'http://shop.example/ch', account: 'shop.example/ch' });
  });

  it('takes the only shop address there is for its admin on another host', async () => {
    const data = await store();
    const [channel] = data.salesChannels.data;
    channel.domains.splice(2);
    channel.domains[0].url = 'http://brand.example';
    channel.domains[1].url = 'https://brand.example';
    expect(await connector.connect(input, { request })).toMatchObject({
      url: 'https://brand.example',
      credentials: { apiUrl: 'https://shop.example' },
    });
  });

  it.each(['', '/shop'])(
    'says what to fix for keys refused at the root%s, without repeating them',
    async (folder) => {
      await store({ folder, root: { status: 404 } });
      const refused = connector.connect(
        { ...input, url: `${input.url}${folder}`, clientSecret: 'wrong-secret-key' },
        { request },
      );
      await expect(refused).rejects.toBeInstanceOf(ConnectError);
      await expect(refused).rejects.toThrow(/refused the access key/);
      await expect(refused).rejects.not.toThrow(/wrong-secret-key/);
    },
  );

  it.each([
    ['sales-channel', /can't read sales channels.*tick View for Products and Sales Channels/],
    ['product', /can't read products.*tick View for Products and Sales Channels/],
  ])("says what to tick when the integration's role can't read %s", async (refused, words) => {
    await store({ refused });
    await expect(connector.connect(input, { request })).rejects.toThrow(words);
  });

  it("says so when the address isn't a Shopware 6 store, or sends visitors on", async () => {
    const answers = [
      [{ text: '<html>Welcome</html>' }, /didn't answer like a Shopware 6 store/],
      [{ json: { ok: true } }, /didn't answer like a Shopware 6 store/],
      [{ status: 404 }, /didn't answer like a Shopware 6 store/],
      [
        { status: 301, headers: { location: 'https://www.shop.example/api/oauth/token' } },
        /sends visitors on to another one/,
      ],
    ];
    for (const [answer, words] of answers) {
      api = await startFakeApi({ 'POST /api/oauth/token': () => answer });
      await expect(connector.connect(input, { request })).rejects.toThrow(words);
      await api.close();
    }
    api = null;
  });

  it("tries the sign-in again on a 503, and says it's the store that fails", async () => {
    const answers = [{ status: 503 }, { status: 503 }, { status: 500 }];
    api = await startFakeApi({ 'POST /api/oauth/token': () => answers.shift() });
    await expect(connector.connect(input, { request })).rejects.toThrow(/answered 500/);
    expect(answers).toEqual([]);
  });

  it('says so for a shop in maintenance, and for one with no web address', async () => {
    const data = await store();
    data.salesChannels.data[0].maintenance = true;
    await expect(connector.connect(input, { request })).rejects.toThrow(/in maintenance mode/);
    data.salesChannels.data.shift();
    await expect(connector.connect(input, { request })).rejects.toThrow(/has a web address/);
  });

  it('refuses an address or keys it would not call with', async () => {
    const unused = vi.fn();
    for (const url of ['shop', 'http://shop.example', 'https://user:pass@shop.example']) {
      await expect(
        connector.connect({ ...input, url }, { request: unused }),
      ).rejects.toBeInstanceOf(ConnectError);
    }
    for (const missing of [{ clientId: ' ' }, { clientSecret: '' }]) {
      await expect(
        connector.connect({ ...input, ...missing }, { request: unused }),
      ).rejects.toThrow("Paste the integration's Access key ID and Secret access key.");
    }
    // A sales channel has an access key too.
    await expect(
      connector.connect({ ...input, clientId: 'SWSCFIXTUREKEY' }, { request: unused }),
    ).rejects.toThrow(/isn't an integration's Access key ID, which starts with SWIA/);
    expect(unused).not.toHaveBeenCalled();
  });
});

describe('a sync through the harness', () => {
  it('reads the catalog into products and variants and changes nothing on a second run', async () => {
    const { data, result, repeat, bySku } = await setup();
    const { outcome, products, variants, categories, images } = result;
    expect(outcome).toMatchObject({
      status: 'ok',
      counts: {
        format: 'shopware',
        items: 5,
        skipped: 0,
        products: { added: 3 },
        variants: { added: 5 },
      },
    });

    const searches = api.calls.filter((c) => c.path === '/api/search/product').slice(1);
    expect(searches.map((c) => [c.body.page, c.body.limit])).toEqual([
      [1, 100],
      [2, 100],
    ]);
    // The products live in this sales channel only, with what a variant takes from its product.
    expect(searches[0].body.filter).toEqual([
      { type: 'equals', field: 'active', value: true },
      { type: 'equals', field: 'visibilities.salesChannelId', value: CHANNEL },
    ]);
    expect(searches[0].headers['sw-inheritance']).toBe('1');
    // The active categories under this shop's menu.
    expect(api.calls.find((c) => c.path === '/api/search/category').body.filter).toEqual([
      { type: 'equals', field: 'active', value: true },
      { type: 'contains', field: 'path', value: `|${MENU}|` },
    ]);
    // Every call signs in, searches or reads the shop's settings: nothing is changed.
    expect(
      api.calls.every(({ method, path }) =>
        method === 'POST' ? /^\/api\/(oauth\/token|search\/[a-z-]+)$/.test(path) : path === CONTEXT,
      ),
    ).toBe(true);
    for (const table of ['catalog_sources', 'catalog_source_credentials']) {
      expect(JSON.stringify(result.fake.rows(table))).not.toContain(KEYS.clientSecret);
    }

    const bag = bySku('TDB-1');
    expect(products.find((p) => p.id === bag.product_id)).toMatchObject({
      title: 'Trail Duffle Bag',
      product_brand: 'Acme',
      description: 'A roomy duffle for the trail & the gym.',
      url: 'https://shop.example/Trail-Duffle-Bag/TDB-1',
    });
    expect(bag).toMatchObject({
      gtin: '4006381333931',
      mpn: 'ACM-TDB',
      price: 125,
      sale_price: 100,
      currency: 'EUR',
      availability: 'in_stock',
      attributes: { color: 'Green', material: 'Nylon, Polyester' },
    });
    // The cover first, then the others in their order, without the video.
    expect(images.filter((i) => i.variant_id === bag.id).map((i) => i.url)).toEqual([
      'https://shop.example/media/duffle-front.jpg?ts=1798329600',
      'https://shop.example/media/duffle-back.jpg?ts=1798329600',
      'https://shop.example/media/duffle-side.jpg?ts=1798329600',
    ]);

    const categoriesOf = ({ product_id }) =>
      result.fake
        .rows('catalog_product_categories')
        .filter((link) => link.product_id === product_id)
        .map((link) => categories.find((category) => category.id === link.category_id).name)
        .sort();
    // Winter Picks shows a dynamic product group: the bag put in it isn't in that group.
    expect(categoriesOf(bag)).toEqual(['Gear > Bags']);
    expect(categoriesOf(bySku('RH-1.1'))).toEqual([
      'Men > Tops > Hoodies & Sweatshirts',
      'Winter Picks',
    ]);

    // Without an SEO address, the plain one. Its categories are under a hidden one, and in another shop's menu.
    const wrap = bySku('GW-1');
    expect(products.find((p) => p.id === wrap.product_id)).toMatchObject({
      title: 'Gift Wrap',
      url: `https://shop.example/detail/${wrap.external_id}`,
    });
    expect(wrap).toMatchObject({ price: 3.5, availability: 'backorder' });
    expect(categoriesOf(wrap)).toEqual([]);

    const before = globalThis.structuredClone({ products, variants, categories, images });
    // Shopware's order of a product's properties depends on the other products on the page.
    bagIn(data).properties.reverse();
    expect((await repeat()).counts).toMatchObject({
      products: { unchanged: 3, changed: 0, removed: 0 },
      variants: { unchanged: 5, changed: 0, removed: 0 },
    });
    expect({ products, variants, categories, images }).toEqual(before);
  });

  it('keeps one item per variant, under the product and its name', async () => {
    const { result, bySku } = await setup();
    const hoodie = result.products.find((p) => p.title === 'Ridge Hoodie');
    expect(
      result.variants
        .filter((v) => v.product_id === hoodie.id)
        .map((v) => [
          v.sku,
          v.price,
          v.sale_price,
          v.availability,
          v.attributes.color,
          v.attributes.size,
        ]),
    ).toEqual([
      ['RH-1.1', 80, null, 'in_stock', 'Black', 'S'],
      ['RH-1.2', 80, null, 'out_of_stock', 'Blue', 'S'],
      ['RH-1.3', 85, 72, 'in_stock', 'Black', 'M'],
    ]);
    expect(bySku('RH-1.3').title).toBe('Ridge Hoodie');
    // What they're made of is a property of the product.
    expect(bySku('RH-1.1').attributes.material).toBe('Cotton');
    // The product itself isn't sold, also while Shopware's count of its variants is late.
    expect(bySku('RH-1')).toBeUndefined();
    const late = await setup({ change: (data) => (data.pages[0].data[1].childCount = 0) });
    expect(late.bySku('RH-1')).toBeUndefined();
  });

  it('links the variants to the one the shop shows for them all, while it has a page', async () => {
    const urlWith = async (sku, settings) => {
      const { result } = await setup({
        change: ({ pages, ...data }) => {
          const variants = [...pages[0].data.slice(2), pages[1].data[0]];
          const main = variants.find((row) => row.productNumber === sku);
          for (const row of variants) row.canonicalProductId = main.id;
          Object.assign(data.settings, { total: settings.length, data: settings });
        },
      });
      return result.products.find((p) => p.title === 'Ridge Hoodie').url;
    };
    const hides = [{ salesChannelId: null, configurationValue: true }];
    expect(await urlWith('RH-1.3', hides)).toBe('https://shop.example/Ridge-Hoodie/RH-1.3');
    // Sold out on clearance.
    expect(await urlWith('RH-1.2', [])).toBe('https://shop.example/Ridge-Hoodie/RH-1.2');
    expect(await urlWith('RH-1.2', hides)).toBe('https://shop.example/Ridge-Hoodie/RH-1.1');
  });

  it("reads a language's own address in that language", async () => {
    const { result, bySku } = await setup({
      url: 'https://shop.example/de',
      change: ({ pages }) => {
        const [hoodie] = pages[1].data;
        hoodie.options[0].group.translated.name = 'Farbe';
        hoodie.options[1].group.translated.name = 'Größe';
      },
    });
    const languages = api.calls
      .filter((c) => /context|category|product/.test(c.path))
      .map((c) => c.headers['sw-language-id']);
    expect(new Set(languages)).toEqual(new Set([GERMAN]));
    expect(api.calls.at(-1).body.associations.seoUrls.filter).toEqual([
      { type: 'equals', field: 'languageId', value: GERMAN },
      { type: 'equals', field: 'isCanonical', value: true },
      { type: 'equals', field: 'isDeleted', value: false },
    ]);
    expect(bySku('RH-1.3').attributes).toMatchObject({ color: 'Black', size: 'M' });
    expect(result.products.find((p) => p.title === 'Trail Duffle Bag').url).toBe(
      'https://shop.example/de/Trail-Duffle-Bag/TDB-1',
    );
  });

  it("takes the price typed in the shop's currency, else converts it as the shop does", async () => {
    const { bySku } = await setup({
      url: 'https://shop.example/us',
      change: (data) => bagIn(data).price.push(price(119, { currencyId: DOLLAR })),
    });
    expect(bySku('TDB-1')).toMatchObject({ currency: 'USD', price: 119, sale_price: null });
    expect(bySku('RH-1.3')).toMatchObject({ currency: 'USD', price: 99.45, sale_price: 84.24 });
    // 3.5 at 1.17 is 4.095, which binary numbers put just below.
    expect(bySku('GW-1')).toMatchObject({ currency: 'USD', price: 4.1 });
    expect(api.calls.find((c) => c.path === CONTEXT).headers['sw-currency-id']).toBe(DOLLAR);
  });

  it.each([
    ['gross', { decimals: 2, interval: 0.05, roundForNet: true }, 100.05],
    ['net', { decimals: 2, interval: 0.05, roundForNet: true }, 84.05],
    ['net', { decimals: 2, interval: 0.05, roundForNet: false }, 84.03],
    // A step is for two decimals at most.
    ['gross', { decimals: 3, interval: 0.05, roundForNet: true }, 100.03],
  ])('rounds a %s price as the shop does with %j', async (tax, rounding, amount) => {
    const { bySku } = await setup({
      change: (data) => {
        data.context.context.taxState = tax;
        data.context.itemRounding = rounding;
        bagIn(data).price = [price(100.03, { net: 84.034 })];
      },
    });
    expect(bySku('TDB-1')).toMatchObject({ price: amount, sale_price: null });
  });

  it('shows no sale for a list price below the price, as the shop does', async () => {
    const { bySku } = await setup({
      change: (data) => (bagIn(data).price = [price(100, { listPrice: price(90) })]),
    });
    expect(bySku('TDB-1')).toMatchObject({ price: 100, sale_price: null });
  });

  it("rounds as the shopper's country does, once the shop says so for this currency", async () => {
    const { data, bySku, repeat } = await setup({
      change: (data) => {
        bagIn(data).price = [price(99.95)];
        data.context.itemRounding = { decimals: 2, interval: 0.5, roundForNet: true };
      },
    });
    expect(bySku('TDB-1').price).toBe(100);
    // What a shop before 6.7 answers for an address in dollars, say.
    data.context.currency.id = DOLLAR;
    await repeat();
    expect(bySku('TDB-1').price).toBe(99.95);
  });

  it.each([
    // From 100 and 84 without tax, with the 7% of the shopper's country.
    [true, 'gross', 'net', { price: 107, sale_price: 89.88 }],
    // From 119 and 100 with it.
    [false, 'net', 'gross', { price: 111.21, sale_price: 93.46 }],
    // Never for a country without tax.
    [true, 'tax-free', 'net', { price: 100, sale_price: 84 }],
  ])(
    'works out the other price where the shop does (gross shown: %s, %s, from %s)',
    async (displayGross, taxState, priceBasis, amounts) => {
      const { bySku } = await setup({
        change: (data) => {
          bagIn(data).price = [price(100, { net: 84, listPrice: { gross: 119, net: 100 } })];
          data.context.context.taxState = taxState;
          data.context.currentCustomerGroup = { displayGross, priceBasis };
        },
      });
      expect(bySku('TDB-1')).toMatchObject(amounts);
    },
  );

  it('takes the price of the first rule that holds, at the smallest amount sold', async () => {
    const row = (ruleId, quantityStart, quantityEnd, gross) => ({
      ruleId,
      quantityStart,
      quantityEnd,
      price: [price(gross)],
    });
    const { data, bySku, repeat } = await setup({
      change: (data) => {
        bagIn(data).prices = [
          row('f9000000000000000000000000000000', 1, null, 10),
          row(RULE, 5, null, 80),
          row(RULE, 1, 4, 90),
        ];
      },
    });
    expect(bySku('TDB-1')).toMatchObject({ price: 90, sale_price: null });
    bagIn(data).minPurchase = 5;
    await repeat();
    expect(bySku('TDB-1').price).toBe(80);
    bagIn(data).prices.push(row(OTHER_RULE, 1, null, 95));
    await repeat();
    expect(bySku('TDB-1').price).toBe(95);
  });

  it.each([
    ['in_stock', { availableStock: 0 }],
    ['in_stock', { availableStock: 2, restockTime: 3 }],
    ['backorder', { availableStock: 2, minPurchase: 3, restockTime: 3 }],
    ['out_of_stock', { availableStock: 0, available: false, restockTime: 3 }],
    ['preorder', { releaseDate: '2027-01-15T08:00:00.000+00:00' }],
    ['in_stock', { releaseDate: '2026-12-01T08:00:00.000+00:00' }],
  ])('says %s for %o', async (availability, fields) => {
    const { bySku } = await setup({ change: (data) => Object.assign(bagIn(data), fields) });
    expect(bySku('TDB-1').availability).toBe(availability);
  });

  it.each([
    ['leaves out', [{ salesChannelId: null, configurationValue: true }]],
    [
      'keeps',
      [
        { salesChannelId: null, configurationValue: true },
        { salesChannelId: CHANNEL, configurationValue: false },
      ],
    ],
    ['keeps', [{ salesChannelId: OTHER_CHANNEL, configurationValue: true }]],
  ])('%s what has run out on clearance, as the shop does (%j)', async (does, settings) => {
    const { result, bySku } = await setup({
      change: (data) => (data.settings = { total: settings.length, data: settings }),
    });
    const kept = does === 'keeps';
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: kept ? 5 : 4 } });
    expect(Boolean(bySku('RH-1.2'))).toBe(kept);
  });

  it("reads the catalog without the right to that setting, which early 6.4 doesn't give", async () => {
    const { result } = await setup({ refused: 'system-config' });
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: 5 } });
  });

  it('waits as the store asks on a 429, tries a search again on a 503, and finishes', async () => {
    const { result } = await setup({
      answers: [{ status: 429, headers: { 'retry-after': '2' } }, { status: 503 }],
    });
    expect(api.waits).toHaveLength(2);
    expect(api.waits[0]).toBeGreaterThanOrEqual(2000);
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: 5, skipped: 0 } });
  });

  it('signs in again when the token runs out during a long sync', async () => {
    const { repeat } = await setup();
    const signIns = () => api.calls.filter((c) => c.path === '/api/oauth/token').length;
    const before = signIns();
    const later = async (url, opts) => {
      const answer = await request(url, opts);
      if (url.endsWith('/search/product')) vi.setSystemTime(Date.now() + 9 * 60 * 1000);
      return answer;
    };
    expect((await repeat(later)).status).toBe('ok');
    expect(signIns() - before).toBe(2);
  });

  it("reports a product that can't be kept and keeps the others", async () => {
    const { data, repeat } = await setup();
    bagIn(data).price = [];
    const { status, counts } = await repeat();
    expect(status).toBe('ok');
    expect(counts).toMatchObject({ items: 4, skipped: 1, errors: ['Item 1: price is missing.'] });
  });

  it.each([
    ['its rows', { json: { total: 101 } }],
    ['its total', { json: { data: [] } }],
    ['any of the rows left', { json: { total: 201, data: [] } }],
  ])('keeps the catalog when a page comes back without %s', async (_missing, answer) => {
    const answers = [];
    const { result, repeat } = await setup({ answers });
    answers.push(answer);
    expect((await repeat()).status).toBe('format_error');
    expect(result.products.every((p) => !p.removed_at)).toBe(true);
    expect(result.variants.every((v) => !v.removed_at)).toBe(true);
  });

  it('stops at a last page that is full', async () => {
    const { result } = await setup({ change: ({ pages }) => (pages[0].total = 100) });
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: 3 } });
  });

  it('gives up on a list that never ends', async () => {
    const endless = vi.fn(async (url) => ({
      data: url.endsWith('/oauth/token') ? { access_token: TOKEN } : { total: 1e9, data: [{}] },
    }));
    await expect(
      connector.readCatalog(input, { request: endless, credentials: { ...KEYS, apiUrl: '' } }),
    ).rejects.toThrow('more pages than one sync reads');
    expect(endless).toHaveBeenCalledTimes(MAX_PAGES + 1);
  });

  it.each([
    [
      'has left its address',
      (channel) => channel.domains.splice(0, 2),
      'has the address https://shop.example any more',
    ],
    ['is in maintenance', (channel) => (channel.maintenance = true), 'The next sync tries again.'],
  ])('keeps the catalog, and says why, when the shop %s', async (_what, change, words) => {
    const { data, result, repeat } = await setup();
    change(data.salesChannels.data[0]);
    expect(await repeat()).toMatchObject({
      status: 'format_error',
      error: expect.stringContaining(words),
    });
    expect(result.products.every((p) => !p.removed_at)).toBe(true);
  });

  it('records keys the store no longer takes as a sign-in to update', async () => {
    await store();
    const { outcome } = await runSync(
      connector,
      { url: 'https://shop.example', account: 'shop.example' },
      {
        credentials: { ...KEYS, clientSecret: 'revoked', apiUrl: 'https://shop.example' },
        request,
      },
    );
    expect(outcome).toMatchObject({ status: 'auth_failed' });
  });
});
