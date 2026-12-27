import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncSource } from '../../lib/catalog/sources.js';
import { ConnectError } from '../errors.js';
import { ConnectorHttpError } from '../http.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import { MAX_PAGES, PER_PAGE, PRODUCTS_PER_PAGE, RESOURCES } from './index.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

// Rows as the webservice of PrestaShop 9.2.2 answers them, with made-up
// products. Most of the fields the connector doesn't read are left out.
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/catalog.json', import.meta.url), 'utf8'),
);
const connector = connectorFor('prestashop');
const KEY = 'FIXTUREKEY0123456789ABCDEFGHIJKL';
const SIGN_IN = `Basic ${Buffer.from(`${KEY}:`).toString('base64')}`;
const input = { url: 'https://shop.example', apiKey: KEY };
/** The pages of a store that starts with PrestaShop 9 which it's asked for. */
const PAGES = {
  '/2-walnut-desk-organiser.html': { id: 2 },
  // A variant's page names its product's own address.
  '/1-12-harbour-crew-sweater.html': { id: 1, canonical: '/1-harbour-crew-sweater.html' },
};

let api;
afterEach(async () => {
  await api?.close();
  api = null;
});

/** What the webservice's own address answers: the store's name, and what the key may do. */
const entry = (name, readable) => `<?xml version="1.0" encoding="UTF-8"?>
<prestashop xmlns:xlink="http://www.w3.org/1999/xlink">
<api shopName="${name}">
${RESOURCES.map(
  (resource) =>
    `<${resource} xlink:href="https://shop.example/api/${resource}" get="${readable.includes(resource)}" put="false" post="false" patch="false" delete="false" head="false"/>`,
).join('\n')}
</api>
</prestashop>`;

/** An element's data for the page's scripts, as PrestaShop writes it. */
const dataProduct = (data) => `data-product="${JSON.stringify(data).replaceAll('"', '&quot;')}"`;

/** A product's page, as the parts of it the connector reads. */
const productPage = ({ id, canonical, takesOrders, script = '' }) => `<!doctype html><html><head>
${canonical ? `<link rel="canonical" href="https://shop.example${canonical}">` : ''}
<script>${script}</script>
</head><body>
<ul class="a-module"><li data-product="oak-shelf"></li><li ${dataProduct({ id_product: 99, allow_oosp: 1 })}></li><li ${dataProduct({ id_product: id })}></li></ul>
<form><input type="hidden" name="id_product" value="${id}"></form>
<div id="product-details" ${dataProduct({ id_product: id, allow_oosp: takesOrders })}></div>
</body></html>`;

/**
 * A fake PrestaShop store, and `request` sending shop.example's calls to it.
 * It has product pages at `pages` only, by path.
 */
async function store({ version = '9.2.2', pages = PAGES } = {}) {
  const data = globalThis.structuredClone(fixture);
  const answers = { page: { takesOrders: 0 }, readable: RESOURCES };
  const authed = (handler) => (req) =>
    req.headers.authorization === SIGN_IN
      ? handler(req)
      : { status: 401, json: { errors: [{ code: 20, message: 'Authentication key is empty' }] } };
  const list = (resource) =>
    authed(({ query }) => {
      const [from, count] = query.limit.split(',').map(Number);
      const rows = data[resource].slice(from, from + count);
      return {
        headers: { 'psws-version': version },
        json: rows.length ? { [resource]: rows } : [],
      };
    });
  const routes = {
    'GET /api/': authed(() => ({ text: entry(data.shopName, answers.readable) })),
    ...Object.fromEntries(RESOURCES.map((resource) => [`GET /api/${resource}`, list(resource)])),
    ...Object.fromEntries(
      Object.entries(pages).map(([path, page]) => [
        `GET ${path}`,
        () => ({ text: productPage({ canonical: path, ...answers.page, ...page }) }),
      ]),
    ),
  };
  api = await startFakeApi(routes);
  const request = (url, options) => {
    const { origin, pathname, search } = new URL(url);
    expect(origin).toBe('https://shop.example');
    return api.request(api.origin + pathname + search, options);
  };
  return { data, answers, routes, request };
}

async function setup({ change = () => {}, url = input.url, ...options } = {}) {
  const shop = await store(options);
  change(shop);
  const { request } = shop;
  const { credentials, ...source } = await connector.connect({ ...input, url }, { request });
  const result = await runSync(connector, source, { credentials, request });
  const row = result.fake.rows('catalog_sources')[0];
  const repeat = (how = {}) => syncSource(row, { db: result.fake.db, request, ...how });
  const live = () => result.variants.filter((v) => !v.removed_at);
  /** One field of every item, by the item's id. */
  const each = (field) => Object.fromEntries(live().map((v) => [v.external_id, v[field]]));
  return { ...shop, source, credentials, result, repeat, each };
}

/** The calls to the store's public pages, by path. */
const visits = () => api.calls.map((c) => c.path).filter((path) => !path.startsWith('/api/'));
const asked = (resource) => api.calls.filter((c) => c.path === `/api/${resource}`);

describe('connect', () => {
  it('lists the store with its fields, the key as a secret', () => {
    expect(storeConnectors().find((c) => c.kind === 'prestashop')).toMatchObject({
      label: 'PrestaShop',
      fields: [
        { name: 'url', secret: false },
        { name: 'apiKey', secret: true },
      ],
    });
  });

  it('checks the key with the store and names it as the store does', async () => {
    const { request } = await store();
    expect(await connector.connect(input, { request })).toEqual({
      account: 'shop.example',
      url: 'https://shop.example',
      label: 'Acme Interiors',
      credentials: { apiKey: KEY },
    });
    expect(api.calls.map((c) => [c.method, c.path])).toEqual([
      ['GET', '/api/'],
      ['GET', '/api/languages'],
    ]);
    expect(api.calls.every((c) => c.headers.authorization === SIGN_IN)).toBe(true);
  });

  it('reads the language its address ends with', async () => {
    const { data, request } = await store();
    const french = { url: ' https://Shop.example/FR/ ', apiKey: ` ${KEY} ` };
    await expect(connector.connect(french, { request })).rejects.toThrow(
      `The store isn't open in "fr". End its address with en, or leave the language out.`,
    );
    data.languages[1].active = '1';
    expect(await connector.connect(french, { request })).toEqual({
      account: 'shop.example/fr',
      url: 'https://shop.example',
      label: 'Acme Interiors',
      credentials: { apiKey: KEY, language: 'fr' },
    });
  });

  it('keeps the folder of a store that lives in one, even one named as a language', async () => {
    const { routes, request } = await store();
    for (const path of ['/api/', '/api/languages']) {
      routes[`GET /shops/uk${path}`] = routes[`GET ${path}`];
      delete routes[`GET ${path}`];
    }
    for (const ending of ['', '/index.php', '/api/']) {
      expect(
        await connector.connect(
          { ...input, url: `https://shop.example/shops/uk${ending}` },
          { request },
        ),
      ).toMatchObject({
        account: 'shop.example/shops/uk',
        url: 'https://shop.example/shops/uk',
        credentials: { apiKey: KEY },
      });
    }
  });

  it.each([
    ['the key is refused', { status: 401 }, /refused the key.*Advanced Parameters › Webservice/],
    ['the webservice is off', { status: 503 }, /turn on "Enable PrestaShop's webservice"/],
    ['the store opens elsewhere', { status: 302 }, /with or without "www"/],
    ['nothing is there', { status: 404 }, /didn't answer like a PrestaShop store's webservice/],
    ['another site is there', { text: '<!doctype html><title>Hi</title>' }, /Check the address/],
  ])('says what to fix when %s', async (_, answer, words) => {
    const { routes, request } = await store();
    routes['GET /api/'] = () => answer;
    // The same with a language, whose own address has no webservice.
    for (const url of ['https://shop.example', 'https://shop.example/fr']) {
      const refused = connector.connect({ ...input, url }, { request });
      await expect(refused).rejects.toBeInstanceOf(ConnectError);
      await expect(refused).rejects.toThrow(words);
      await expect(refused).rejects.not.toThrow(new RegExp(KEY));
    }
  });

  it("names what the key can't read", async () => {
    const { answers, request } = await store();
    answers.readable = RESOURCES.filter((name) => !['stock_availables', 'groups'].includes(name));
    await expect(connector.connect(input, { request })).rejects.toThrow(
      /can't read stock_availables, groups\..*tick View \(GET\)/,
    );
  });

  it('refuses an address or a key it would not call with', async () => {
    const request = vi.fn();
    for (const url of [
      'shop',
      'http://shop.example',
      'https://user:pass@shop.example',
      'https://shop.example/?id_lang=2',
    ]) {
      await expect(connector.connect({ ...input, url }, { request })).rejects.toBeInstanceOf(
        ConnectError,
      );
    }
    await expect(connector.connect({ ...input, apiKey: ' ' }, { request })).rejects.toThrow(
      'Paste the webservice key.',
    );
    expect(request).not.toHaveBeenCalled();
  });
});

describe('a sync through the harness', () => {
  it('reads the store into the catalog and changes nothing on a second run', async () => {
    const { result, repeat } = await setup();
    const { outcome, products, variants, categories, images } = result;
    expect(outcome).toMatchObject({
      status: 'ok',
      counts: {
        format: 'prestashop',
        items: 6,
        skipped: 1,
        // Its price is hidden from shoppers.
        errors: ['Item 6: price is missing.'],
        products: { added: 4 },
        variants: { added: 6 },
      },
    });

    const organiser = products.find((p) => p.external_id === '2');
    expect(organiser).toMatchObject({
      title: 'Walnut desk organiser',
      description: 'Five compartments, one drawer.',
      product_brand: 'Northway',
      url: 'https://shop.example/2-walnut-desk-organiser.html',
    });
    const item = variants.find((v) => v.external_id === '2');
    expect(item).toMatchObject({
      product_id: organiser.id,
      sku: 'DESK-02',
      gtin: '2000000000022',
      price: 39,
      sale_price: null,
      currency: 'EUR',
      condition: 'new',
      // Its own row has none left. The 50 in another row are another store's.
      availability: 'out_of_stock',
    });
    expect(images.filter((i) => i.variant_id === item.id).map((i) => i.url)).toEqual([
      'https://shop.example/img/p/3/0/30.jpg',
    ]);
    // Without the store's home, and without a category that's off and those under it.
    expect(categories.map((c) => c.name).sort()).toEqual([
      'Clothes',
      'Clothes > Knitwear',
      'Living & Office',
    ]);
    // Off, or shown nowhere in the store.
    expect(products.some((p) => ['5', '6'].includes(p.external_id))).toBe(false);

    const before = globalThis.structuredClone({ products, variants, categories, images });
    expect((await repeat()).counts).toMatchObject({
      products: { unchanged: 4, changed: 0, removed: 0 },
      variants: { unchanged: 6, changed: 0, removed: 0 },
    });
    expect({ products, variants, categories, images }).toEqual(before);
  });

  it('sends the key to the webservice only, in a header', async () => {
    const { result } = await setup();
    expect(api.calls.every((c) => c.method === 'GET')).toBe(true);
    expect(visits()).toEqual(['/2-walnut-desk-organiser.html']);
    for (const { path, headers } of api.calls) {
      expect(headers.authorization).toBe(path.startsWith('/api/') ? SIGN_IN : undefined);
    }
    expect(JSON.stringify(api.calls.map(({ path, query }) => ({ path, query })))).not.toContain(
      KEY,
    );
    for (const table of ['catalog_sources', 'catalog_source_credentials']) {
      expect(JSON.stringify(result.fake.rows(table))).not.toContain(KEY);
    }
  });

  it('keeps one item per combination, under its product', async () => {
    const { result, each } = await setup({
      change: ({ data }) => {
        data.products[0].upc = '200000000035';
        // As PrestaShop 1.6 answers a code left empty.
        data.combinations[2].ean13 = '0';
      },
    });
    const sweater = result.products.find((p) => p.external_id === '1');
    expect(sweater).toMatchObject({
      title: 'Harbour crew sweater',
      description:
        'A warm crew neck, knitted in one piece. 100% merino & organic dye Machine washable',
      url: 'https://shop.example/1-harbour-crew-sweater.html',
    });
    const items = result.variants.filter((v) => v.product_id === sweater.id);
    expect(
      Object.fromEntries(
        items.map((v) => [
          v.external_id,
          [v.price, v.sale_price, v.availability, v.attributes.size, v.attributes.color],
        ]),
      ),
    ).toEqual({
      '1-12': [60, 48, 'in_stock', 'S', 'Navy'],
      '1-11': [66, 52.8, 'in_stock', 'M', 'Sand'],
      '1-13': [60, 48, 'out_of_stock', 'M', 'Navy'],
    });
    // The product's page opens on its default combination. The others have their own.
    expect(each('url')).toMatchObject({
      '1-12': 'https://shop.example/1-harbour-crew-sweater.html',
      '1-11': 'https://shop.example/1-11-harbour-crew-sweater.html',
      '1-13': 'https://shop.example/1-13-harbour-crew-sweater.html',
    });
    // Its own code, reference and pictures, else its product's, the cover first.
    const [sand, navy] = ['1-11', '1-13'].map((id) => items.find((v) => v.external_id === id));
    expect(sand).toMatchObject({ sku: 'KNIT-M-SAND', gtin: '2000000000015', mpn: 'NW-HCS' });
    expect(navy).toMatchObject({ sku: 'KNIT', gtin: '200000000035', mpn: 'NW-HCS' });
    const pictures = (v) => result.images.filter((i) => i.variant_id === v.id).map((i) => i.url);
    expect(pictures(sand)).toEqual(['https://shop.example/img/p/2/4/24.jpg']);
    expect(pictures(navy)).toEqual([
      'https://shop.example/img/p/2/1/4/214.jpg',
      'https://shop.example/img/p/2/4/24.jpg',
    ]);
  });

  it("asks for a visitor's prices, in the store's own currency", async () => {
    const { data, repeat } = await setup();
    const prices = () => {
      const { query } = asked('products').at(-1);
      expect(asked('combinations').at(-1).query).toMatchObject(
        Object.fromEntries(Object.entries(query).filter(([name]) => name.startsWith('price'))),
      );
      return ['regular', 'current'].map((name) =>
        ['use_reduction', 'use_tax', 'group', 'currency', 'decimals'].map((option) =>
          Number(query[`price[${name}][${option}]`]),
        ),
      );
    };
    // The currency the others are converted from, and not one it no longer has.
    expect(prices()).toEqual([
      [0, 1, 1, 3, 2],
      [1, 1, 1, 3, 2],
    ]);
    // A store that shows its prices without tax, in a currency without decimals.
    data.groups[0].price_display_method = '1';
    data.currencies[2].precision = '0';
    expect((await repeat()).status).toBe('ok');
    expect(prices()).toEqual([
      [0, 0, 1, 3, 0],
      [1, 0, 1, 3, 0],
    ]);
    // PrestaShop 1.6 says so in another field.
    delete data.currencies[2].precision;
    data.currencies[2].decimals = '0';
    expect((await repeat()).status).toBe('ok');
    expect(prices()[0]).toEqual([0, 0, 1, 3, 0]);
  });

  it('takes off what visitors get off everything', async () => {
    const { data, each, repeat } = await setup({
      change: ({ data: { groups, products } }) => {
        groups[0].reduction = '10.00';
        Object.assign(products[1], { regular: '43.080000', current: '34.464000' });
      },
    });
    expect(each('price')).toMatchObject({ '1-12': 54, 2: 38.77, 3: 80.1 });
    expect(each('sale_price')).toMatchObject({ '1-12': 43.2, 2: 31.02, 3: null });
    // Rounded before that, the last one would be 31.01.
    for (const name of ['regular', 'current']) {
      expect(asked('products')[0].query[`price[${name}][decimals]`]).toBe('6');
      expect(asked('combinations')[0].query[`price[${name}][decimals]`]).toBe('6');
    }
    data.currencies[2].precision = 0;
    await repeat();
    expect(each('price')[2]).toBe(39);
  });

  it.each([
    { page: { takesOrders: 0 }, soldOut: 'out_of_stock' },
    { page: { takesOrders: 1 }, soldOut: 'backorder' },
    // The store doesn't count its stock.
    { page: { takesOrders: true }, soldOut: 'in_stock' },
    // A theme that leaves it out.
    { page: {}, soldOut: 'out_of_stock' },
    // PrestaShop 1.6 says it in the page's own script.
    {
      page: { script: 'var allowBuyWhenOutOfStock = false;\nvar stock_management = 1;' },
      soldOut: 'out_of_stock',
    },
    {
      page: { script: 'var allowBuyWhenOutOfStock = true;\nvar stock_management = 1;' },
      soldOut: 'backorder',
    },
    {
      page: { script: 'var allowBuyWhenOutOfStock = true;\nvar stock_management = 0;' },
      soldOut: 'in_stock',
    },
  ])('sells what it has none left of as a page says: $page', async ({ page, soldOut }) => {
    const { each } = await setup({ change: ({ answers }) => (answers.page = page) });
    expect(each('availability')).toEqual({
      '1-11': 'in_stock',
      '1-12': 'in_stock',
      '1-13': soldOut,
      2: soldOut,
      // Its own setting is to take orders.
      3: soldOut === 'in_stock' ? 'in_stock' : 'backorder',
      7: soldOut,
    });
  });

  it("doesn't take a product's own setting for the store's", async () => {
    const { each } = await setup({
      pages: { ...PAGES, '/3-linen-throw.html': { id: 3, takesOrders: 1 } },
      change: ({ data: { stock_availables: stock } }) => {
        // The others don't take orders. The store does.
        for (const n of [0, 1, 3, 6]) stock[n].out_of_stock = 0;
        stock[2].out_of_stock = 2;
      },
    });
    expect(visits()).toEqual(['/2-walnut-desk-organiser.html', '/3-linen-throw.html']);
    expect(each('availability')).toMatchObject({
      '1-13': 'out_of_stock',
      2: 'out_of_stock',
      3: 'backorder',
      7: 'out_of_stock',
    });
  });

  it("has everything in stock when the store doesn't count it, whatever its products say", async () => {
    const { each } = await setup({
      change: ({ data, answers }) => {
        for (const row of data.stock_availables) row.out_of_stock = 0;
        answers.page = { takesOrders: true };
      },
    });
    expect(new Set(Object.values(each('availability')))).toEqual(new Set(['in_stock']));
  });

  const inFrenchToo = ({ data }) => (data.languages[1].active = '1');
  it.each([
    {
      how: 'with the category and the EAN, as on PrestaShop 8',
      pages: { '/living-office/2-walnut-desk-organiser-2000000000022.html': { id: 2 } },
      expected: {
        '1-12': '/knitwear/1-harbour-crew-sweater.html',
        '1-11': '/knitwear/1-11-harbour-crew-sweater.html',
        2: '/living-office/2-walnut-desk-organiser-2000000000022.html',
      },
    },
    {
      how: 'with the category only, and with accents',
      change: ({ data }) => (data.products[1].link_rewrite = 'étagère-noyer'),
      pages: { '/living-office/2-%C3%A9tag%C3%A8re-noyer.html': { id: 2 } },
      expected: {
        '1-12': '/knitwear/1-harbour-crew-sweater.html',
        '1-11': '/knitwear/1-11-harbour-crew-sweater.html',
        2: '/living-office/2-%C3%A9tag%C3%A8re-noyer.html',
      },
    },
    {
      how: 'under the language',
      change: inFrenchToo,
      url: 'https://shop.example/fr',
      pages: { '/fr/2-walnut-desk-organiser.html': { id: 2 } },
      expected: {
        '1-12': '/fr/1-harbour-crew-sweater.html',
        '1-11': '/fr/1-11-harbour-crew-sweater.html',
      },
    },
    {
      how: 'without its main language, as PrestaShop 9 can',
      change: (shop) => {
        inFrenchToo(shop);
        // One without its part of an address.
        shop.data.products[2].link_rewrite = '';
      },
      expected: {
        '1-12': '/1-harbour-crew-sweater.html',
        '1-11': '/1-11-harbour-crew-sweater.html',
        3: '/index.php?controller=product&id_product=3&id_lang=1',
      },
    },
    {
      how: 'with one page for all variants, as on PrestaShop 1.6',
      version: '1.6.1.24',
      pages: {
        '/living-office/2-walnut-desk-organiser-2000000000022.html': { id: 2, canonical: null },
      },
      expected: {
        '1-12': '/knitwear/1-harbour-crew-sweater.html',
        '1-11': '/knitwear/1-harbour-crew-sweater.html',
      },
    },
    {
      how: 'by a rule of its own',
      pages: {},
      expected: {
        '1-12': '/index.php?controller=product&id_product=1',
        '1-11': '/index.php?controller=product&id_product=1&id_product_attribute=11',
        2: '/index.php?controller=product&id_product=2',
      },
    },
  ])('links to products as the store does: $how', async ({ expected, ...options }) => {
    const { each } = await setup(options);
    expect(each('url')).toMatchObject(
      Object.fromEntries(
        Object.entries(expected).map(([id, path]) => [id, `https://shop.example${path}`]),
      ),
    );
  });

  it("doesn't take an address that isn't the page's own", async () => {
    // A store that answers any address with the page, and names the right one in it.
    const right = '/living-office/2-walnut-desk-organiser.html';
    const { each } = await setup({
      pages: { [right]: { id: 2 } },
      change: ({ routes }) =>
        (routes['GET /2-walnut-desk-organiser.html'] = routes[`GET ${right}`]),
    });
    expect(each('url')[2]).toBe(`https://shop.example${right}`);
  });

  it("asks about another product when one's page is kept from visitors", async () => {
    const { result, each } = await setup({
      change: ({ routes }) =>
        (routes['GET /2-walnut-desk-organiser.html'] = () => ({ status: 403 })),
    });
    // That isn't the key being refused.
    expect(result.outcome.status).toBe('ok');
    expect(visits().at(-1)).toBe('/1-12-harbour-crew-sweater.html');
    expect(each('url')[3]).toBe('https://shop.example/3-linen-throw.html');
  });

  it("asks about another that leaves it to the store when one's page is kept from visitors", async () => {
    const { each } = await setup({
      pages: { '/3-linen-throw.html': { id: 3, takesOrders: 1 } },
      change: ({ data: { stock_availables: stock } }) => {
        for (const n of [0, 3, 6]) stock[n].out_of_stock = 0;
        stock[2].out_of_stock = 2;
      },
    });
    expect(visits().at(-1)).toBe('/3-linen-throw.html');
    expect(each('availability')).toMatchObject({ 2: 'backorder', 3: 'backorder' });
  });

  it('links to products as the store does when none leaves its sold-out ones to it', async () => {
    const { each } = await setup({
      pages: { '/7-desk-set.html': { id: 7 } },
      change: ({ data }) => {
        for (const row of data.stock_availables) row.out_of_stock = 0;
      },
    });
    expect(each('url')[3]).toBe('https://shop.example/3-linen-throw.html');
  });

  it('keeps the catalog while the store is down or closed for maintenance', async () => {
    const { result, routes, repeat, request } = await setup();
    const before = globalThis.structuredClone(result.variants);
    const down = async (url, options) => {
      if (url.includes('/api/')) return request(url, options);
      throw new ConnectorHttpError('timeout', 'GET shop.example took too long to answer');
    };
    expect((await repeat({ request: down })).status).toBe('failed');
    for (const path of Object.keys(PAGES)) {
      routes[`GET ${path}`] = () => ({ status: 503, headers: { 'retry-after': '3600' } });
    }
    expect(await repeat()).toMatchObject({
      status: 'failed',
      error: 'The store asked to wait. The next daily run tries again.',
    });
    expect(result.variants).toEqual(before);
  });

  it('reads a list a page at a time, until one that is not full', async () => {
    const { result } = await setup({
      change: ({ data }) => {
        for (let id = 101; id <= 100 + PRODUCTS_PER_PAGE; id += 1) {
          data.products.push({ ...data.products[2], id, link_rewrite: `linen-throw-${id}` });
        }
      },
    });
    expect(result.outcome.counts).toMatchObject({ items: 106, products: { added: 104 } });
    expect(asked('products').map((c) => c.query.limit)).toEqual(['0,100', '100,100']);
    expect(asked('combinations').map((c) => c.query.limit)).toEqual([`0,${PER_PAGE}`]);
  });

  it('waits as the store asks on a 429, and finishes', async () => {
    const { result } = await setup({
      change: ({ routes }) => {
        const products = routes['GET /api/products'];
        routes['GET /api/products'] = () => {
          routes['GET /api/products'] = products;
          return { status: 429, headers: { 'retry-after': '2' } };
        };
      },
    });
    expect(api.waits).toHaveLength(1);
    expect(api.waits[0]).toBeGreaterThanOrEqual(2000);
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: 6 } });
  });

  it("reports a product that can't be kept and keeps the others", async () => {
    const { data, repeat } = await setup();
    data.products[1].name = '';
    data.products[2].regular = '';
    expect(await repeat()).toMatchObject({
      status: 'ok',
      counts: {
        items: 4,
        skipped: 3,
        errors: [
          'Item 4: title is missing.',
          'Item 5: price is missing.',
          'Item 6: price is missing.',
        ],
      },
    });
  });

  it.each(['products', 'combinations', 'stock_availables', 'currencies'])(
    "keeps the catalog when the %s can't be read",
    async (resource) => {
      const { result, routes, repeat } = await setup();
      const before = globalThis.structuredClone(result.variants);
      routes[`GET /api/${resource}`] = () => ({ json: { errors: [{ code: 1, message: 'No' }] } });
      expect((await repeat()).status).toBe('format_error');
      expect(result.variants).toEqual(before);
    },
  );

  it('stops at a store that pages forever', async () => {
    const languages = Array.from({ length: PER_PAGE }, () => ({
      id: 1,
      iso_code: 'en',
      active: 1,
    }));
    const request = vi.fn().mockResolvedValue({ headers: {}, data: { languages } });
    await expect(
      connector.readCatalog(
        { url: 'https://shop.example' },
        { request, credentials: { apiKey: KEY } },
      ),
    ).rejects.toThrow('This PrestaShop catalog has more pages than one sync reads.');
    expect(request).toHaveBeenCalledTimes(MAX_PAGES);
  });

  it('says so when the store closes the language it was connected with', async () => {
    const { data, repeat, result } = await setup({
      change: inFrenchToo,
      url: 'https://shop.example/fr',
      pages: { '/fr/2-walnut-desk-organiser.html': { id: 2 } },
    });
    expect(asked('products')[0].query.language).toBe('2');
    data.languages[1].active = '0';
    expect(await repeat()).toMatchObject({
      status: 'format_error',
      error: expect.stringMatching(/no longer opens in the language it was connected with/),
    });
    expect(result.variants.every((v) => !v.removed_at)).toBe(true);
  });

  it('records a key the store no longer takes as a sign-in to update', async () => {
    const { request } = await store();
    const { outcome } = await runSync(
      connector,
      { url: 'https://shop.example', account: 'shop.example' },
      { credentials: { apiKey: 'REVOKEDKEY0123456789ABCDEFGHIJKL' }, request },
    );
    expect(outcome).toMatchObject({ status: 'auth_failed' });
  });
});
