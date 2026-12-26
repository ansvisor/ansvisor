import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncSource } from '../../lib/catalog/sources.js';
import { ConnectError } from '../errors.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import { MAX_VARIANTS } from './index.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

// Two pages as the Ansvisor Catalog extension (integrations/opencart) answers
// them on OpenCart 4.1.0.3 with the installer's demo data, with made-up
// products, a shop.example address and page totals set for the test.
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/catalog.json', import.meta.url), 'utf8'),
);
const connector = connectorFor('opencart');
const KEY = 'fixture-key-0123456789abcdef0123456789abcdef';
const input = { url: 'https://shop.example', apiKey: KEY };
const ROUTE = 'extension/ansvisor/feed/ansvisor';

let api;
afterEach(async () => {
  await api?.close();
  api = null;
});

/** A fake store with the extension, and `request` sending shop.example's calls to it. */
async function store({ rateLimitOnce = false } = {}) {
  const data = globalThis.structuredClone(fixture);
  api = await startFakeApi({
    'GET /index.php': ({ query, headers }) => {
      // OpenCart answers its own "not found" page for any other route.
      if (query.route !== ROUTE) return { status: 404, text: '<html>Page not found</html>' };
      if (headers['x-ansvisor-key'] !== KEY) {
        return { status: 401, json: { error: 'The key is missing or wrong.' } };
      }
      if (rateLimitOnce && query.page === '2') {
        rateLimitOnce = false;
        return { status: 429, headers: { 'retry-after': '2' } };
      }
      const page = data.pages[Number(query.page) - 1];
      return {
        json: page ?? { ...data.pages[0], page: Number(query.page), products: [] },
      };
    },
  });
  const request = (url, options) => {
    expect(new URL(url).origin).toBe('https://shop.example');
    return api.request(api.origin + new URL(url).pathname, options);
  };
  return { data, request };
}

async function setup(options) {
  const { data, request } = await store(options);
  const { credentials, ...source } = await connector.connect(input, { request });
  const result = await runSync(connector, source, { credentials, request });
  const row = result.fake.rows('catalog_sources')[0];
  const repeat = () => syncSource(row, { db: result.fake.db, request });
  return { data, result, repeat, source };
}

describe('connect', () => {
  it('lists the store with its fields, the key as a secret', () => {
    expect(storeConnectors().find((c) => c.kind === 'opencart')).toMatchObject({
      label: 'OpenCart',
      fields: [
        { name: 'url', secret: false },
        { name: 'apiKey', secret: true },
      ],
    });
  });

  it('checks the key with the store and names it by its address', async () => {
    const { request } = await store();
    expect(await connector.connect(input, { request })).toEqual({
      account: 'shop.example',
      url: 'https://shop.example',
      label: 'Acme Outdoor',
      credentials: { apiKey: KEY },
    });
    // One product is enough to check the key, which goes in a header only.
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]).toMatchObject({
      method: 'GET',
      path: '/index.php',
      query: { route: ROUTE, page: '1', limit: '1' },
    });
    expect(api.calls[0].headers['x-ansvisor-key']).toBe(KEY);
  });

  it('keeps the folder of a store that lives in one', async () => {
    const request = vi.fn().mockResolvedValue({ data: fixture.pages[0] });
    const out = await connector.connect(
      { url: ' https://Example.com/shop/index.php ', apiKey: ` ${KEY} ` },
      { request },
    );
    expect(out).toMatchObject({ account: 'example.com/shop', url: 'https://example.com/shop' });
    expect(request.mock.calls[0][0]).toBe('https://example.com/shop/index.php');
  });

  it('says what to fix for a wrong key, without repeating it', async () => {
    const { request } = await store();
    const refused = connector.connect({ ...input, apiKey: 'wrong-key-value' }, { request });
    await expect(refused).rejects.toBeInstanceOf(ConnectError);
    await expect(refused).rejects.toThrow(/refused the key/);
    await expect(refused).rejects.not.toThrow(/wrong-key-value/);
  });

  it("says so when the address isn't a store with the extension", async () => {
    api = await startFakeApi({
      'GET /index.php': () => ({ text: '<html>Your Store</html>' }),
      'GET /json/index.php': () => ({ json: { products: 'none' } }),
    });
    const request = (url, options) => api.request(api.origin + new URL(url).pathname, options);
    for (const url of ['https://shop.example', 'https://shop.example/json']) {
      await expect(connector.connect({ ...input, url }, { request })).rejects.toThrow(
        /Install and enable the extension/,
      );
    }
    // No /index.php here at all: the fake answers 404.
    await expect(
      connector.connect({ ...input, url: 'https://shop.example/missing' }, { request }),
    ).rejects.toBeInstanceOf(ConnectError);
  });

  it('refuses an address or a key it would not call with', async () => {
    const request = vi.fn();
    for (const url of ['shop', 'http://shop.example', 'https://user:pass@shop.example']) {
      await expect(connector.connect({ ...input, url }, { request })).rejects.toBeInstanceOf(
        ConnectError,
      );
    }
    await expect(connector.connect({ ...input, apiKey: ' ' }, { request })).rejects.toThrow(
      'Paste the key from the Ansvisor Catalog extension.',
    );
    expect(request).not.toHaveBeenCalled();
  });
});

describe('a sync through the harness', () => {
  it('reads both pages into the catalog and changes nothing on a second run', async () => {
    const { result, repeat } = await setup();
    const { outcome, products, variants, categories, images } = result;
    expect(outcome).toMatchObject({
      status: 'ok',
      counts: {
        format: 'opencart',
        items: 8,
        skipped: 0,
        products: { added: 3 },
        variants: { added: 8 },
      },
    });
    const pages = api.calls.filter((c) => c.query.limit === '50').map((c) => c.query.page);
    expect(pages).toEqual(['1', '2']);
    // Every call is a GET with the key in its header, never in the address.
    expect(api.calls.every((c) => c.method === 'GET' && c.headers['x-ansvisor-key'] === KEY)).toBe(
      true,
    );
    expect(JSON.stringify(api.calls.map(({ path, query }) => ({ path, query })))).not.toContain(
      KEY,
    );
    for (const table of ['catalog_sources', 'catalog_source_credentials']) {
      expect(JSON.stringify(result.fake.rows(table))).not.toContain(KEY);
    }

    const lantern = products.find((p) => p.external_id === '28');
    expect(lantern).toMatchObject({
      title: 'Trail Lantern',
      description: 'A rechargeable lantern for the trail & the tent. 300 lumens',
      url: 'https://shop.example/index.php?route=product/product&language=en-gb&product_id=28',
    });
    const item = variants.find((v) => v.external_id === '28');
    expect(item).toMatchObject({
      product_id: lantern.id,
      sku: 'TL-300',
      gtin: '4006381333931',
      mpn: 'ACM-TL300',
      price: 122,
      sale_price: 98,
      currency: 'USD',
      availability: 'in_stock',
    });
    expect(images.filter((i) => i.variant_id === item.id).map((i) => i.url)).toEqual([
      'https://shop.example/image/catalog/demo/lantern_1.jpg',
      'https://shop.example/image/catalog/demo/lantern_2.jpg',
    ]);
    expect(categories.map((c) => c.name).sort()).toEqual([
      'Camping > Tents & Shelter',
      'Clothing > Jackets',
      'Lighting',
    ]);
    // No stock left, and the store's own words for it say it can be ordered ahead.
    expect(variants.find((v) => v.external_id === '49')).toMatchObject({
      sku: 'TENT1',
      price: 241.99,
      sale_price: null,
      availability: 'preorder',
    });

    const before = globalThis.structuredClone({ products, variants, categories, images });
    expect((await repeat()).counts).toMatchObject({
      products: { unchanged: 3, changed: 0, removed: 0 },
      variants: { unchanged: 8, changed: 0, removed: 0 },
    });
    expect({ products, variants, categories, images }).toEqual(before);
  });

  it('keeps one item per pick of the required options, under its product', async () => {
    const { result } = await setup();
    const jacket = result.products.find((p) => p.external_id === '42');
    const items = result.variants.filter((v) => v.product_id === jacket.id);
    // Size × Colour; the optional gift wrap isn't a variant.
    expect(
      Object.fromEntries(
        items.map((v) => [v.external_id, [v.price, v.attributes.size, v.attributes.color]]),
      ),
    ).toEqual({
      // The value ids in number order, whatever order the store lists its options in.
      '42-4-5': [126.8, 'Small', 'Red'],
      '42-3-5': [122, 'Small', 'Blue'],
      '42-4-6': [138.8, 'Large', 'Red'],
      '42-3-6': [134, 'Large', 'Blue'],
      // An OpenCart 4 variant: a product of its own, kept under its master,
      // with the colour it fixes and the size still to pick.
      '50-5': [130, 'Small', 'Green'],
      '50-6': [142, 'Large', 'Green'],
    });
    expect(items.find((v) => v.external_id === '42-4-5')).toMatchObject({
      sku: 'JACKET-15',
      availability: 'in_stock',
    });
    expect(items.find((v) => v.external_id === '50-5')).toMatchObject({
      sku: 'JACKET-15-G',
      availability: 'in_stock',
    });
    // A value that tracks stock and has none left stays, as out of stock.
    expect(items.find((v) => v.external_id === '50-6').availability).toBe('out_of_stock');
    expect(result.products.some((p) => p.external_id === '50')).toBe(false);
  });

  it('adds a sale price to every pick, and marks a product with nothing left to pick', async () => {
    const { data, result, repeat } = await setup();
    const [, jacket] = data.pages[0].products;
    jacket.special = 100;
    expect((await repeat()).status).toBe('ok');
    expect(result.variants.find((v) => v.external_id === '42-4-6')).toMatchObject({
      price: 138.8,
      sale_price: 116.8,
    });
    // The store sells at its special price, even one above the usual price.
    jacket.special = 150;
    expect((await repeat()).status).toBe('ok');
    expect(result.variants.find((v) => v.external_id === '42-3-5')).toMatchObject({
      price: 150,
      sale_price: null,
    });

    // A required option with nothing to pick from, and a value that isn't one.
    jacket.options[0].values.push(null);
    jacket.options[2].values = [];
    expect((await repeat()).counts).toMatchObject({ variants: { added: 1, removed: 4 } });
    expect(result.variants.find((v) => v.external_id === '42')).toMatchObject({
      price: 150,
      availability: 'out_of_stock',
    });
  });

  it('keeps a product with too many picks as one item', async () => {
    const { data, result, repeat } = await setup();
    const values = (from) =>
      Array.from({ length: 11 }, (_, n) => ({ id: from + n, name: `Value ${n}`, price: 1 }));
    expect(11 * 11).toBeGreaterThan(MAX_VARIANTS);
    data.pages[0].products[1].options = [
      { id: 1, name: 'Size', type: 'select', required: true, values: values(100) },
      { id: 2, name: 'Colour', type: 'select', required: true, values: values(200) },
    ];
    expect((await repeat()).status).toBe('ok');
    const jacket = result.products.find((p) => p.external_id === '42');
    const kept = result.variants.filter((v) => v.product_id === jacket.id && !v.removed_at);
    expect(kept.map((v) => [v.external_id, v.price]).sort()).toEqual([
      ['42', 122],
      ['50-5', 130],
      ['50-6', 142],
    ]);
  });

  it('waits as the store asks on a 429, and finishes both pages', async () => {
    const { result } = await setup({ rateLimitOnce: true });
    expect(api.waits).toHaveLength(1);
    expect(api.waits[0]).toBeGreaterThanOrEqual(2000);
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: 8, skipped: 0 } });
  });

  it("reports a product that can't be kept and keeps the others", async () => {
    const { data, repeat } = await setup();
    data.pages[1].products[0].name = '';
    data.pages[0].products[0].price = null;
    const { status, counts } = await repeat();
    expect(status).toBe('ok');
    expect(counts).toMatchObject({ items: 6, skipped: 2 });
    expect(counts.errors).toEqual(['Item 1: price is missing.', 'Item 6: title is missing.']);
  });

  it.each(['total', 'products', 'rows'])(
    'keeps the catalog when a page comes back without its %s',
    async (missing) => {
      const { data, result, repeat } = await setup();
      if (missing === 'total') delete data.pages[1].total;
      else if (missing === 'products') data.pages[1].products = null;
      else data.pages[0].products = [];
      expect((await repeat()).status).toBe('format_error');
      expect(result.products.every((p) => !p.removed_at)).toBe(true);
      expect(result.variants.every((v) => !v.removed_at)).toBe(true);
    },
  );

  it('records a key the store no longer takes as a sign-in to update', async () => {
    const { request } = await store();
    const { outcome } = await runSync(
      connector,
      { url: 'https://shop.example', account: 'shop.example' },
      { credentials: { apiKey: 'revoked-key-value' }, request },
    );
    expect(outcome).toMatchObject({ status: 'auth_failed' });
  });
});
