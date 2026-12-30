import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { syncSource } from '../../lib/catalog/sources.js';
import { ConnectError } from '../errors.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import { MAX_ASKED } from './index.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

// Answers shaped as Magento 2.4's REST API documents them (GET
// /V1/store/storeConfigs, /V1/categories, /V1/products with searchCriteria,
// /V1/products/attributes/{code}/options), with made-up products on a
// shop.example address and page totals set for the test. The websites and the
// stock lists are as a Magento 2.4.7 test store answers them, and its product
// list has no `stock_item`, whatever the integration may open.
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/catalog.json', import.meta.url), 'utf8'),
);
const connector = connectorFor('magento');
const TOKEN = 'fixturetoken0123456789abcdefghij';
const input = { url: 'https://shop.example', accessToken: TOKEN, urlSuffix: '' };
const NOW = Date.parse('2026-12-25T12:00:00Z');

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

/**
 * A fake Magento store, and `request` sending shop.example's calls to it.
 * `inventory`: it has multi-source inventory. `mayReadStock`: the integration
 * was given access to it, or, without it, to the catalog's own stock.
 */
async function store({ rateLimitOnce = false, inventory = true, mayReadStock = true } = {}) {
  const data = globalThis.structuredClone(fixture);
  const refused = {
    status: 401,
    json: { message: "The consumer isn't authorized to access %resources." },
  };
  const authed = (handler) => (req) =>
    req.headers.authorization === `Bearer ${TOKEN}` ? handler(req) : refused;
  const options = (code) => authed(() => ({ json: data.options[code] }));
  const stock = (handler) => authed((req) => (mayReadStock ? handler(req) : refused));
  api = await startFakeApi({
    'GET /rest/V1/store/websites': authed(() => ({ json: data.websites })),
    // A store without multi-source inventory has neither route, and answers 404.
    ...(inventory && {
      'GET /rest/V1/inventory/stocks': stock(() => ({ json: data.stocks })),
      'GET /rest/V1/inventory/dump-stock-index-data/website/base': stock(() => ({
        json: data.websiteStock,
      })),
    }),
    'GET /rest/V1/stockItems/lowStock/': stock(({ query }) => {
      const size = Number(query.pageSize);
      const start = (Number(query.currentPage) - 1) * size;
      const items = data.stockItems.slice(start, start + size);
      // Magento answers null, not an empty list, past the last row.
      return {
        json: {
          items: items.length ? items : null,
          total_count: data.stockTotal ?? data.stockItems.length,
        },
      };
    }),
    'GET /rest/V1/stockItems/GIFT%2FWRAP': stock(() => data.unlisted),
    'GET /rest/V1/store/storeConfigs': authed(() => ({ json: data.storeConfigs })),
    'GET /rest/V1/categories': authed(() => ({ json: data.categories })),
    'GET /rest/V1/products': authed(({ query }) => {
      const page = Number(query['searchCriteria[currentPage]']);
      if (rateLimitOnce && page === 2) {
        rateLimitOnce = false;
        return { status: 429, headers: { 'retry-after': '2' } };
      }
      if (query['searchCriteria[pageSize]'] === '1') {
        return { json: { ...data.pages[0], items: data.pages[0].items.slice(0, 1) } };
      }
      // Magento answers a page past the last one with the last page again.
      return { json: data.pages[Math.min(page, data.pages.length) - 1] };
    }),
    'GET /rest/V1/products/attributes/color/options': options('color'),
    'GET /rest/V1/products/attributes/size/options': options('size'),
    'GET /rest/V1/products/attributes/material/options': options('material'),
    // No manufacturer route: the store has no such attribute, and answers 404.
  });
  const request = (url, opts) => {
    expect(new URL(url).origin).toBe('https://shop.example');
    return api.request(api.origin + new URL(url).pathname, opts);
  };
  return { data, request };
}

async function setup(options) {
  const { data, request } = await store(options);
  const { credentials, ...source } = await connector.connect(input, { request });
  const result = await runSync(connector, source, { credentials, request });
  const row = result.fake.rows('catalog_sources')[0];
  const repeat = () => syncSource(row, { db: result.fake.db, request });
  return { data, result, repeat, source, credentials };
}

describe('connect', () => {
  it('lists the store with its fields, the token as a secret', () => {
    expect(storeConnectors().find((c) => c.kind === 'magento')).toMatchObject({
      label: 'Magento',
      fields: [
        { name: 'url', secret: false },
        { name: 'accessToken', secret: true },
        { name: 'urlSuffix', secret: false },
      ],
    });
  });

  it('checks the token with the store and names it by its address', async () => {
    const { request } = await store();
    expect(await connector.connect(input, { request })).toEqual({
      account: 'shop.example',
      url: 'https://shop.example',
      credentials: { accessToken: TOKEN, urlSuffix: '.html' },
    });
    // The store views, one product, one stock: the token in a header, GETs only.
    expect(api.calls.map((c) => [c.method, c.path])).toEqual([
      ['GET', '/rest/V1/store/storeConfigs'],
      ['GET', '/rest/V1/products'],
      ['GET', '/rest/V1/inventory/stocks'],
    ]);
    expect(api.calls[1].query).toMatchObject({
      'searchCriteria[pageSize]': '1',
      'searchCriteria[currentPage]': '1',
    });
    expect(api.calls.every((c) => c.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
  });

  it('keeps the folder of a store that lives in one, and the suffix it is given', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ data: fixture.storeConfigs })
      .mockResolvedValueOnce({ data: fixture.pages[0] })
      .mockResolvedValueOnce({ data: fixture.stocks });
    const out = await connector.connect(
      {
        url: ' https://Example.com/shop/index.php/ ',
        accessToken: ` ${TOKEN} `,
        urlSuffix: 'none',
      },
      { request },
    );
    expect(out).toMatchObject({
      account: 'example.com/shop',
      url: 'https://example.com/shop',
      credentials: { accessToken: TOKEN, urlSuffix: '' },
    });
    expect(request.mock.calls[0][0]).toBe('https://example.com/shop/rest/V1/store/storeConfigs');
  });

  it('says what to fix for a refused token, without repeating it', async () => {
    const { request } = await store();
    const refused = connector.connect({ ...input, accessToken: 'wrong-token-value' }, { request });
    await expect(refused).rejects.toBeInstanceOf(ConnectError);
    await expect(refused).rejects.toThrow(/refused the token/);
    await expect(refused).rejects.toThrow(/standalone Bearer tokens/);
    await expect(refused).rejects.not.toThrow(/wrong-token-value/);
  });

  it('names the permission to give when the token opens everything but stock', async () => {
    for (const [inventory, permission] of [
      [true, 'Stores › Inventory › Stocks'],
      [false, 'Stores › Settings › Configuration › Inventory Section'],
    ]) {
      const { request } = await store({ inventory, mayReadStock: false });
      const refused = connector.connect(input, { request });
      await expect(refused).rejects.toBeInstanceOf(ConnectError);
      await expect(refused).rejects.toThrow(
        `can't read stock. In the Magento admin, open it, tick ${permission} under API`,
      );
      await api.close();
    }
  });

  it('checks the catalog’s own stock on a store without multi-source inventory', async () => {
    const { request } = await store({ inventory: false });
    expect(await connector.connect(input, { request })).toMatchObject({ account: 'shop.example' });
    expect(api.calls.slice(2).map((c) => c.path)).toEqual([
      '/rest/V1/inventory/stocks',
      '/rest/V1/stockItems/lowStock/',
    ]);
    expect(api.calls[3].query).toMatchObject({ scopeId: '0', pageSize: '1', currentPage: '1' });
  });

  it("says so when the address isn't a Magento store", async () => {
    api = await startFakeApi({
      'GET /rest/V1/store/storeConfigs': () => ({ text: '<html>Welcome</html>' }),
      'GET /json/rest/V1/store/storeConfigs': () => ({ json: { stores: 'none' } }),
    });
    const request = (url, opts) => api.request(api.origin + new URL(url).pathname, opts);
    for (const url of [
      'https://shop.example',
      'https://shop.example/json',
      'https://shop.example/missing',
    ]) {
      await expect(connector.connect({ ...input, url }, { request })).rejects.toThrow(
        /didn't answer like a Magento 2 store/,
      );
    }
  });

  it('refuses an address, a token or a suffix it would not call with', async () => {
    const request = vi.fn();
    for (const url of ['shop', 'http://shop.example', 'https://user:pass@shop.example']) {
      await expect(connector.connect({ ...input, url }, { request })).rejects.toBeInstanceOf(
        ConnectError,
      );
    }
    await expect(connector.connect({ ...input, accessToken: ' ' }, { request })).rejects.toThrow(
      "Paste the integration's access token.",
    );
    await expect(
      connector.connect({ ...input, urlSuffix: '/../x' }, { request }),
    ).rejects.toBeInstanceOf(ConnectError);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('a sync through the harness', () => {
  it('reads the catalog into products and variants and changes nothing on a second run', async () => {
    const { result, repeat } = await setup();
    const { outcome, products, variants, categories, images } = result;
    expect(outcome).toMatchObject({
      status: 'ok',
      counts: {
        format: 'magento',
        items: 5,
        skipped: 0,
        products: { added: 3 },
        variants: { added: 5 },
      },
    });
    const pages = api.calls
      .filter(
        (c) => c.path === '/rest/V1/products' && c.query['searchCriteria[pageSize]'] === '100',
      )
      .map((c) => c.query['searchCriteria[currentPage]']);
    expect(pages).toEqual(['1', '2']);
    // Only enabled products are asked for.
    expect(api.calls.find((c) => c.path === '/rest/V1/products').query).toMatchObject({
      'searchCriteria[filterGroups][0][filters][0][field]': 'status',
      'searchCriteria[filterGroups][0][filters][0][value]': '1',
    });
    // Every call is a GET with the token in its header, never in the address.
    expect(api.calls.every((c) => c.method === 'GET')).toBe(true);
    expect(JSON.stringify(api.calls.map(({ path, query }) => ({ path, query })))).not.toContain(
      TOKEN,
    );
    for (const table of ['catalog_sources', 'catalog_source_credentials']) {
      expect(JSON.stringify(result.fake.rows(table))).not.toContain(TOKEN);
    }

    const bag = products.find((p) => p.external_id === '1');
    expect(bag).toMatchObject({
      title: 'Trail Duffle Bag',
      description: 'A roomy duffle for the trail & the gym.',
      url: 'https://shop.example/trail-duffle-bag.html',
    });
    const item = variants.find((v) => v.external_id === '1');
    expect(item).toMatchObject({
      product_id: bag.id,
      sku: 'TB01',
      gtin: '4006381333931',
      mpn: 'ACM-TB01',
      price: 45,
      sale_price: 38,
      currency: 'USD',
      availability: 'in_stock',
    });
    expect(item.attributes).toMatchObject({ material: 'Nylon, Polyester' });
    // The main image first, the disabled one left out.
    expect(images.filter((i) => i.variant_id === item.id).map((i) => i.url)).toEqual([
      'https://shop.example/media/catalog/product/t/b/tb01-front.jpg',
      'https://shop.example/media/catalog/product/t/b/tb01-back.jpg',
    ]);
    // The store's roots and an inactive category (with its children) are left out.
    expect(categories.map((c) => c.name).sort()).toEqual([
      'Gear',
      'Gear > Bags',
      'Men > Tops > Hoodies & Sweatshirts',
    ]);

    // A product with no URL key links to Magento's own product page.
    expect(products.find((p) => p.external_id === '30')).toMatchObject({
      title: 'Gift Wrap',
      url: 'https://shop.example/catalog/product/view/id/30',
    });
    // A child not visible on its own and with no parent isn't sold: left out.
    expect(variants.some((v) => v.external_id === '20')).toBe(false);

    const before = globalThis.structuredClone({ products, variants, categories, images });
    expect((await repeat()).counts).toMatchObject({
      products: { unchanged: 3, changed: 0, removed: 0 },
      variants: { unchanged: 5, changed: 0, removed: 0 },
    });
    expect({ products, variants, categories, images }).toEqual(before);
  });

  it('keeps one item per child of a configurable product, under the parent', async () => {
    const { result } = await setup();
    const hoodie = result.products.find((p) => p.external_id === '10');
    expect(hoodie).toMatchObject({
      title: 'Ridge Hoodie',
      url: 'https://shop.example/ridge-hoodie.html',
    });
    const items = result.variants.filter((v) => v.product_id === hoodie.id);
    expect(
      Object.fromEntries(
        items.map((v) => [
          v.external_id,
          [v.sku, v.price, v.sale_price, v.availability, v.attributes.color, v.attributes.size],
        ]),
      ),
    ).toEqual({
      11: ['RH01-S-Black', 52, null, 'in_stock', 'Black', 'S'],
      12: ['RH01-S-Blue', 52, null, 'out_of_stock', 'Blue', 'S'],
      13: ['RH01-M-Black', 54, 45, 'in_stock', 'Black', 'M'],
    });
    // A child without images of its own shows the parent's.
    const blue = items.find((v) => v.external_id === '12');
    expect(result.images.filter((i) => i.variant_id === blue.id).map((i) => i.url)).toEqual([
      'https://shop.example/media/catalog/product/r/h/rh01-main.jpg',
    ]);
    expect(result.products.some((p) => ['11', '12', '13'].includes(p.external_id))).toBe(false);
  });

  it('drops a special price outside its dates', async () => {
    const { data, result, repeat } = await setup();
    const bag = data.pages[0].items[0];
    bag.custom_attributes.find((a) => a.attribute_code === 'special_to_date').value =
      '2026-12-24 00:00:00';
    expect((await repeat()).status).toBe('ok');
    expect(result.variants.find((v) => v.external_id === '1').sale_price).toBeNull();
  });

  it('waits as the store asks on a 429, and finishes both pages', async () => {
    const { result } = await setup({ rateLimitOnce: true });
    expect(api.waits).toHaveLength(1);
    expect(api.waits[0]).toBeGreaterThanOrEqual(2000);
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: 5, skipped: 0 } });
  });

  it("reports a product that can't be kept and keeps the others", async () => {
    const { data, repeat } = await setup();
    data.pages[0].items[0].price = 0;
    data.pages[1].items[4].name = '';
    const { status, counts } = await repeat();
    expect(status).toBe('ok');
    expect(counts).toMatchObject({ items: 3, skipped: 2 });
    expect(counts.errors).toEqual(['Item 1: price is missing.', 'Item 5: title is missing.']);
  });

  it.each(['total_count', 'items', 'rows'])(
    'keeps the catalog when a page comes back without its %s',
    async (missing) => {
      const { data, result, repeat } = await setup();
      if (missing === 'total_count') delete data.pages[1].total_count;
      else if (missing === 'items') data.pages[1].items = null;
      else data.pages[0].items = [];
      expect((await repeat()).status).toBe('format_error');
      expect(result.products.every((p) => !p.removed_at)).toBe(true);
      expect(result.variants.every((v) => !v.removed_at)).toBe(true);
    },
  );

  it('records a token the store no longer takes as a sign-in to update', async () => {
    const { request } = await store();
    const { outcome } = await runSync(
      connector,
      { url: 'https://shop.example', account: 'shop.example' },
      { credentials: { accessToken: 'revoked-token-value', urlSuffix: '.html' }, request },
    );
    expect(outcome).toMatchObject({ status: 'auth_failed' });
  });
});

describe('bundles and grouped products', () => {
  it('keeps each as one product, at the price it starts from', async () => {
    const { data, result, repeat } = await setup();
    data.pages[1].items.push(...data.kits.products);
    data.websiteStock.push(...data.kits.websiteStock);
    expect((await repeat()).counts).toMatchObject({ items: 9, skipped: 0 });
    const kit = result.products.find((p) => p.external_id === '43');
    expect(kit).toMatchObject({
      title: 'Trail Stretch Kit',
      url: 'https://shop.example/trail-stretch-kit.html',
    });
    const variants = result.variants.filter((v) => Number(v.external_id) >= 40);
    expect(variants.map((v) => [v.sku, v.price, v.sale_price, v.availability])).toEqual([
      // Its straps are sold on their own too, the ball only in the kit.
      ['TS-6', 14, null, 'in_stock'],
      ['TS-8', 17, null, 'in_stock'],
      ['KIT-1', 37, null, 'in_stock'],
      ['TS-SET', 14, null, 'in_stock'],
    ]);
    expect(variants.find((v) => v.sku === 'KIT-1').product_id).toBe(kit.id);

    expect((await repeat()).counts).toMatchObject({
      products: { unchanged: 7, changed: 0, removed: 0 },
      variants: { unchanged: 9, changed: 0, removed: 0 },
    });
  });

  const attributes = (values) =>
    Object.entries(values).map(([attribute_code, value]) => ({ attribute_code, value }));
  const part = (id, sku, price, special_price) => ({
    id,
    sku,
    name: sku,
    price,
    status: 1,
    visibility: 1,
    type_id: 'simple',
    custom_attributes: attributes(special_price ? { special_price } : {}),
  });
  const PARTS = [
    part(80, 'A-10', 10),
    part(81, 'B-20', 20),
    part(82, 'C-30-NOW-24', 30, '24.000000'),
    part(83, 'D-40-NOW-9', 40, '9.000000'),
    part(84, 'E-9.95', 9.95),
    part(85, 'F-1.15', 1.15),
    part(86, 'SOLD-OUT-5', 5),
  ];
  /** An option of a bundle: `[sku, quantity, what it adds to a fixed price, 1 for a percentage]`. */
  const option = (required, ...links) => ({
    required,
    product_links: links.map(([sku, qty = 1, price = null, price_type = null]) => ({
      sku,
      qty,
      price,
      price_type,
    })),
  });
  const bundle = (options, values = {}, price = 0) => ({
    type_id: 'bundle',
    price,
    extension_attributes: { bundle_product_options: options },
    custom_attributes: attributes({ price_type: price ? '1' : '0', ...values }),
  });
  const grouped = (...links) => ({
    type_id: 'grouped',
    product_links: links.map(([linked_product_sku, link_type = 'associated']) => ({
      link_type,
      linked_product_sku,
    })),
  });

  /** What the catalog says of a product made of PARTS: `[price, sale price, availability]`. */
  async function saved(product, { inventory = true, salable = true } = {}) {
    const { data, result, repeat } = await setup({ inventory });
    const made = { id: 90, sku: 'MADE', name: 'Made of parts', visibility: 4, ...product };
    for (const { id, sku } of [...PARTS, made]) {
      const sells = sku === 'MADE' ? salable : sku !== 'SOLD-OUT-5';
      data.websiteStock.push({ sku, qty: 0, is_salable: sells });
      data.stockItems.push({ product_id: id, is_in_stock: sells });
    }
    data.pages[1].items.push(...PARTS, made);
    const { counts } = await repeat();
    const variant = result.variants.find((v) => v.sku === 'MADE');
    return variant ? [variant.price, variant.sale_price, variant.availability] : counts.errors;
  }

  // The prices are the ones a Magento 2.4.9 store shows for the same products.
  it.each([
    [
      'the cheapest part of each option a bundle requires',
      bundle([
        option(true, ['B-20'], ['A-10']),
        option(true, ['C-30-NOW-24']),
        option(false, ['A-10']),
      ]),
      [40, 34],
    ],
    ['the cheapest part in stock', bundle([option(true, ['SOLD-OUT-5'], ['A-10'])]), [10, null]],
    [
      'the cheapest part of all when a bundle requires none',
      bundle([option(false, ['C-30-NOW-24']), option(false, ['B-20'])]),
      [20, null],
    ],
    [
      'a percentage of each part, in whole cents, times its quantity',
      bundle([option(true, ['E-9.95', 3]), option(true, ['F-1.15'])], {
        special_price: '90.000000',
      }),
      [31, 27.92],
    ],
    [
      'a percentage only on its dates',
      bundle([option(true, ['A-10'])], {
        special_price: '50.000000',
        special_to_date: '2026-12-24 00:00:00',
      }),
      [10, null],
    ],
    [
      'a fixed price',
      bundle([option(true, ['A-10', 1, 0, 0])], { special_price: '80.000000' }, 250),
      [250, 200],
    ],
    [
      'a fixed price and the least its parts in stock add to it',
      bundle(
        [
          option(
            true,
            ['SOLD-OUT-5', 1, 1, 0],
            ['A-10', 2, 15, 0],
            // 10% of the bundle's price. That this part is on sale doesn't count.
            ['C-30-NOW-24', 1, 10, 1],
          ),
          option(false, ['A-10', 1, 5, 0]),
        ],
        { special_price: '80.000000' },
        250,
      ),
      [275, 220],
    ],
    [
      'what its parts add to a fixed price of 0',
      bundle([option(true, ['A-10', 1, 15, 0])], { price_type: '1' }),
      [15, null],
    ],
    [
      'the cheapest product of a group',
      grouped(['C-30-NOW-24'], ['D-40-NOW-9'], ['B-20'], ['A-10', 'related']),
      [20, 9],
    ],
  ])('takes %s', async (_, product, [price, sale]) => {
    expect(await saved(product)).toEqual([price, sale, 'in_stock']);
  });

  it.each([true, false])(
    'is out of stock without a part it needs, and keeps its price (inventory: %s)',
    async (inventory) => {
      for (const [product, price] of [
        [bundle([option(true, ['SOLD-OUT-5']), option(true, ['A-10'])]), 15],
        // Disabled in Magento, so not in the product list.
        [bundle([option(true, ['DISABLED']), option(true, ['A-10'])]), 10],
        // One of its parts has to be picked, required or not.
        [bundle([option(false, ['SOLD-OUT-5', 1, 5, 0])], {}, 100), 100],
        [grouped(['SOLD-OUT-5']), 5],
      ]) {
        expect(await saved(product, { inventory })).toEqual([price, null, 'out_of_stock']);
        await api.close();
      }
    },
  );

  it('is out of stock when the store says so, whatever its parts', async () => {
    const product = bundle([option(true, ['A-10'])]);
    expect(await saved(product, { salable: false })).toEqual([10, null, 'out_of_stock']);
  });

  it('is skipped when none of its parts gives it a price', async () => {
    expect(await saved(grouped(['DISABLED']))).toEqual(['Item 6: price is missing.']);
  });
});

describe('stock', () => {
  /** What the catalog says of each variant, by SKU. */
  const stockOf = ({ variants }) =>
    Object.fromEntries(variants.map((v) => [v.sku, v.availability]));
  const stockCalls = () =>
    api.calls.filter((c) => /inventory|stockItems|websites/.test(c.path)).map((c) => c.path);

  it("takes what the store's website sells, for every product at once", async () => {
    const { result } = await setup();
    expect(stockOf(result)).toEqual({
      TB01: 'in_stock',
      'RH01-S-Black': 'in_stock',
      'RH01-S-Blue': 'out_of_stock',
      'RH01-M-Black': 'in_stock',
      // No units, but its stock isn't tracked.
      'GIFT-WRAP': 'in_stock',
    });
    // Connecting asked for one stock; the sync read them all in one call.
    expect(stockCalls()).toEqual([
      '/rest/V1/inventory/stocks',
      '/rest/V1/store/websites',
      '/rest/V1/inventory/dump-stock-index-data/website/base',
    ]);
  });

  it('sells no variant of a product that is off sale, nor what the website has no row for', async () => {
    const { data, result, repeat } = await setup();
    const row = (sku) => data.websiteStock.find((r) => r.sku === sku);
    const variants = {
      'RH01-S-Black': 'out_of_stock',
      'RH01-S-Blue': 'out_of_stock',
      'RH01-M-Black': 'out_of_stock',
    };
    row('RH01').is_salable = false;
    expect((await repeat()).status).toBe('ok');
    expect(stockOf(result)).toEqual({ TB01: 'in_stock', ...variants, 'GIFT-WRAP': 'in_stock' });

    // A configurable taken off the website has no row, though its children keep theirs.
    data.websiteStock = data.websiteStock.filter((r) => r.sku !== 'RH01');
    // Magento sells nothing by a SKU written in another case.
    row('TB01').sku = 'tb01';
    expect((await repeat()).status).toBe('ok');
    expect(stockOf(result)).toEqual({ TB01: 'out_of_stock', ...variants, 'GIFT-WRAP': 'in_stock' });
  });

  it("asks about the default store view's website, not another one of the store", async () => {
    const { data, repeat } = await setup();
    data.websites.splice(1, 0, { id: 2, code: 'wholesale', name: 'Wholesale' });
    api.calls.length = 0;
    expect((await repeat()).status).toBe('ok');
    expect(stockCalls()).toEqual([
      '/rest/V1/store/websites',
      '/rest/V1/inventory/dump-stock-index-data/website/base',
    ]);
  });

  it("reads the catalog's own stock on a store without multi-source inventory", async () => {
    const { data, result, repeat } = await setup({ inventory: false });
    expect(stockOf(result)).toEqual({
      TB01: 'in_stock',
      'RH01-S-Black': 'in_stock',
      'RH01-S-Blue': 'out_of_stock',
      'RH01-M-Black': 'in_stock',
      // Not in the list, and not found when asked about by its SKU.
      'GIFT-WRAP': 'in_stock',
    });

    api.calls.length = 0;
    // The products' own rows are on the second page.
    data.stockItems.unshift(
      ...Array.from({ length: 1000 }, (_, n) => ({ product_id: 5000 + n, is_in_stock: true })),
    );
    data.stockItems.find((r) => r.product_id === 10).is_in_stock = false;
    data.pages[1].items.find((p) => p.sku === 'GIFT-WRAP').sku = 'GIFT/WRAP';
    data.unlisted = { json: { product_id: 30, qty: null, is_in_stock: false } };
    expect((await repeat()).status).toBe('ok');
    expect(stockOf(result)).toEqual({
      TB01: 'in_stock',
      'RH01-S-Black': 'out_of_stock',
      'RH01-S-Blue': 'out_of_stock',
      'RH01-M-Black': 'out_of_stock',
      'GIFT/WRAP': 'out_of_stock',
    });
    expect(stockCalls().slice(2)).toEqual([
      '/rest/V1/stockItems/lowStock/',
      '/rest/V1/stockItems/lowStock/',
      '/rest/V1/stockItems/GIFT%2FWRAP',
    ]);
    const lists = api.calls.filter((c) => c.path.endsWith('/lowStock/')).map((c) => c.query);
    expect(lists.map((q) => q.currentPage)).toEqual(['1', '2']);
    expect(lists[0]).toMatchObject({ scopeId: '0', qty: '100000000', pageSize: '1000' });
  });

  it('asks one by one about a bounded number of products, and takes the rest as in stock', async () => {
    const { data, result, repeat } = await setup({ inventory: false });
    const wrap = data.pages[1].items.find((p) => p.sku === 'GIFT-WRAP');
    data.pages[1].items.push(
      ...Array.from({ length: MAX_ASKED }, (_, n) => ({ ...wrap, id: 1000 + n, sku: `CARD-${n}` })),
    );
    api.calls.length = 0;
    expect((await repeat()).status).toBe('ok');
    expect(stockCalls().filter((path) => /stockItems\/(GIFT|CARD)/.test(path))).toHaveLength(
      MAX_ASKED,
    );
    expect(stockOf(result)[`CARD-${MAX_ASKED - 1}`]).toBe('in_stock');
  });

  it.each([
    ['the website of the store view', true, (data) => (data.websites = [])],
    ['the rows of the stock list', true, (data) => (data.websiteStock = { message: 'busy' })],
    ["the total of the catalog's own stock", false, (data) => (data.stockTotal = 'many')],
    ['the rows its total counts', false, (data) => (data.stockTotal = 1500)],
  ])('keeps the catalog when an answer comes back without %s', async (_, inventory, lose) => {
    const { data, result, repeat } = await setup({ inventory });
    const before = globalThis.structuredClone(result.variants);
    lose(data);
    const outcome = await repeat();
    expect(outcome.status).toBe('format_error');
    expect(outcome.error).toMatch(/stock list/);
    expect(result.variants).toEqual(before);
  });

  it("keeps the catalog when the store can't say about one product", async () => {
    const { data, result, repeat } = await setup({ inventory: false });
    const before = globalThis.structuredClone(result.variants);
    data.pages[1].items.find((p) => p.sku === 'GIFT-WRAP').sku = 'GIFT/WRAP';
    data.unlisted = { status: 500, json: { message: 'Internal Error' } };
    expect((await repeat()).status).not.toBe('ok');
    expect(result.variants).toEqual(before);
  });

  it('names the permission to give when a saved token may not read stock', async () => {
    const { request } = await store({ mayReadStock: false });
    const { outcome, variants } = await runSync(
      connector,
      { url: 'https://shop.example', account: 'shop.example' },
      { credentials: { accessToken: TOKEN, urlSuffix: '.html' }, request },
    );
    expect(outcome).toMatchObject({ status: 'format_error' });
    expect(outcome.error).toMatch(/can't read stock.*Stores › Inventory › Stocks/);
    expect(variants).toEqual([]);
  });
});
