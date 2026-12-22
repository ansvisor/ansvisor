import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

import { syncSource } from '../../lib/catalog/sources.js';
import { logger } from '../../lib/logger.js';
import { ConnectError } from '../errors.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import { MAX_PAGES } from './index.js';

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/catalog.json', import.meta.url), 'utf8'),
);
const connector = connectorFor('squarespace');
const API_KEY = 'sqsp_fixture_readonly_key_0123456789';

let api;
afterEach(async () => {
  await api?.close();
  api = null;
  vi.restoreAllMocks();
});

async function setup({
  rateLimitOnce = false,
  storePagesStatus = 200,
  productsAuthStatus = 200,
} = {}) {
  const data = globalThis.structuredClone(fixture);
  const authorized = (req) => req.headers.authorization === `Bearer ${API_KEY}`;

  api = await startFakeApi({
    'GET /1.0/authorization/website': (req) =>
      authorized(req) ? { json: data.website } : { status: 401, json: { type: 'UNAUTHORIZED' } },
    'GET /1.0/commerce/store_pages': (req) => {
      if (!authorized(req)) return { status: 401, json: { type: 'UNAUTHORIZED' } };
      if (storePagesStatus !== 200) return { status: storePagesStatus, json: { type: 'ERROR' } };
      const page = req.query.cursor === 'sp-cursor-2' ? data.storePages[1] : data.storePages[0];
      return { json: page };
    },
    'GET /1.0/commerce/products': (req) => {
      if (!authorized(req)) return { status: 401, json: { type: 'UNAUTHORIZED' } };
      if (productsAuthStatus !== 200) {
        return { status: productsAuthStatus, json: { type: 'FORBIDDEN' } };
      }
      if (rateLimitOnce) {
        rateLimitOnce = false;
        return { status: 429, headers: { 'retry-after': '2' } };
      }
      const page = req.query.cursor === 'prod-cursor-2' ? data.products[1] : data.products[0];
      return { json: page };
    },
  });

  const request = (url, options) => {
    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://api.squarespace.com');
    return api.request(`${api.origin}${parsed.pathname}${parsed.search}`, options);
  };

  return { data, request };
}

describe('registration and connect', () => {
  it('registers the connector with a single secret Commerce API key field', () => {
    expect(connector).toBeTruthy();
    const listed = storeConnectors().find((c) => c.kind === 'squarespace');
    expect(listed).toMatchObject({
      kind: 'squarespace',
      label: 'Squarespace',
      fields: [{ name: 'apiKey', secret: true }],
    });
    expect(listed.fields[0].help).toMatch(/Commerce plan/i);
    expect(listed.fields[0].help).toMatch(/Products.*Read Only/i);
  });

  it('connects with a valid Bearer API key, discovers site metadata, and verifies Products access', async () => {
    const { request } = await setup();
    const out = await connector.connect({ apiKey: `  ${API_KEY}  ` }, { request });

    expect(out).toEqual({
      account: 'shop.ateliernorth.example',
      url: 'https://shop.ateliernorth.example',
      label: 'Atelier North',
      credentials: { apiKey: API_KEY },
    });
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /1.0/authorization/website',
      'GET /1.0/commerce/products',
    ]);
    expect(api.calls.every((c) => c.headers.authorization === `Bearer ${API_KEY}`)).toBe(true);
    expect(api.calls.every((c) => typeof c.headers['user-agent'] === 'string')).toBe(true);
    expect(JSON.stringify(api.calls.map(({ path, query }) => ({ path, query })))).not.toContain(
      API_KEY,
    );
  });

  it('falls back to siteId when the website payload omits a custom URL', async () => {
    const { data, request } = await setup();
    data.website.url = '';
    const out = await connector.connect({ apiKey: API_KEY }, { request });
    expect(out).toMatchObject({
      account: 'atelier-north',
      url: null,
      label: 'Atelier North',
    });
  });

  it('rejects an empty API key with ConnectError without calling the API', async () => {
    const { request } = await setup();
    await expect(connector.connect({ apiKey: '   ' }, { request })).rejects.toThrow(ConnectError);
    expect(api.calls).toHaveLength(0);
  });

  it('lets a 401 auth failure propagate without leaking the key', async () => {
    const { request } = await setup();
    const badKey = 'sqsp_bad_secret_key_value';
    let caught;
    try {
      await connector.connect({ apiKey: badKey }, { request });
    } catch (err) {
      caught = err;
    }
    expect(caught).toMatchObject({ code: 'auth', status: 401 });
    expect(caught.message).not.toContain(badKey);
  });

  it('turns a 403 on products into an actionable ConnectError mentioning Read Only Products and Commerce plan', async () => {
    const { request } = await setup({ productsAuthStatus: 403 });
    let caught;
    try {
      await connector.connect({ apiKey: API_KEY }, { request });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ConnectError);
    expect(caught.message).toMatch(/Products.*Read Only/i);
    expect(caught.message).toMatch(/Commerce plan/i);
    expect(caught.message).not.toContain(API_KEY);
  });

  it('rejects malformed website or product payloads during connect', async () => {
    const { data, request } = await setup();
    data.website = {};
    await expect(connector.connect({ apiKey: API_KEY }, { request })).rejects.toThrow(ConnectError);

    const second = await setup();
    second.data.products[0] = { unexpected: true };
    await expect(
      connector.connect({ apiKey: API_KEY }, { request: second.request }),
    ).rejects.toThrow(ConnectError);
  });
});

describe('readCatalog through the connector harness', () => {
  async function connectAndSync(opts) {
    const { data, request } = await setup(opts);
    const { credentials, ...source } = await connector.connect({ apiKey: API_KEY }, { request });
    api.calls.length = 0;
    const result = await runSync(connector, source, { credentials, request });
    const row = result.fake.rows('catalog_sources')[0];
    const repeat = () => syncSource(row, { db: result.fake.db, request });
    return { data, request, source, credentials, result, repeat };
  }

  it('reads cursor-paginated pages, maps variants, prices, stock, images, URLs, categories, and filters hidden items', async () => {
    const { data, result, repeat } = await connectAndSync();
    const { outcome, products, variants, images, categories } = result;

    expect(outcome).toMatchObject({
      status: 'ok',
      counts: {
        format: 'squarespace',
        items: 4,
        skipped: 0,
        products: { added: 3, removed: 0 },
        variants: { added: 4, removed: 0 },
      },
    });

    // Cursor pagination calls only catalog endpoints, with Bearer header and no key in URL/DB.
    expect(
      api.calls.filter((c) => c.path === '/1.0/commerce/store_pages').map((c) => c.query.cursor),
    ).toEqual([undefined, 'sp-cursor-2']);
    expect(
      api.calls.filter((c) => c.path === '/1.0/commerce/products').map((c) => c.query.cursor),
    ).toEqual([undefined, 'prod-cursor-2']);
    expect(
      api.calls.every(
        (c) =>
          c.method === 'GET' &&
          ['/1.0/commerce/store_pages', '/1.0/commerce/products'].includes(c.path) &&
          c.headers.authorization === `Bearer ${API_KEY}`,
      ),
    ).toBe(true);
    for (const table of ['catalog_sources', 'catalog_source_credentials']) {
      expect(JSON.stringify(result.fake.rows(table))).not.toContain(API_KEY);
    }

    // Hidden product and product on disabled Store Page are excluded.
    expect(products.map((p) => p.external_id).sort()).toEqual([
      'prod_guide_03',
      'prod_mug_01',
      'prod_throw_02',
    ]);

    const mug = products.find((p) => p.external_id === 'prod_mug_01');
    expect(mug).toMatchObject({
      title: 'Stoneware Pour-Over Mug',
      description: 'Hand-thrown stoneware mug for daily coffee.',
      url: 'https://shop.ateliernorth.example/ceramics/p/stoneware-mug',
    });

    // Relative product URL resolved against canonical store URL.
    const throwBlanket = products.find((p) => p.external_id === 'prod_throw_02');
    expect(throwBlanket).toMatchObject({
      title: 'Woven Linen Throw',
      url: 'https://shop.ateliernorth.example/home-goods/p/woven-linen-throw',
    });

    // Regular price (onSale: false ignores zero salePrice), finite positive stock, GTIN/MPN, variant attributes.
    const cobalt = variants.find((v) => v.external_id === 'var_mug_cobalt_s');
    expect(cobalt).toMatchObject({
      product_id: mug.id,
      sku: 'MUG-COB-S',
      gtin: '01234567890128',
      mpn: 'AN-MUG-01',
      price: 38,
      sale_price: null,
      currency: 'USD',
      availability: 'in_stock',
      attributes: { color: 'Cobalt', size: 'Small', material: 'Stoneware' },
    });

    // Active sale price (onSale: true), zero finite stock -> out_of_stock.
    const clay = variants.find((v) => v.external_id === 'var_mug_clay_l');
    expect(clay).toMatchObject({
      product_id: mug.id,
      sku: 'MUG-CLY-L',
      price: 44,
      sale_price: 35.5,
      currency: 'USD',
      availability: 'out_of_stock',
      attributes: { color: 'Clay', size: 'Large' },
    });

    // Unlimited stock with quantity 0 -> in_stock, numeric price value, fabric -> material.
    const oat = variants.find((v) => v.external_id === 'var_throw_oat');
    expect(oat).toMatchObject({
      product_id: throwBlanket.id,
      price: 120,
      sale_price: null,
      currency: 'USD',
      availability: 'in_stock',
      attributes: { color: 'Oatmeal', material: 'Linen' },
    });

    // Digital product with product-level pricing and no variants array.
    const guide = variants.find((v) => v.external_id === 'prod_guide_03');
    expect(guide).toMatchObject({
      price: 15,
      sale_price: 9,
      currency: 'USD',
      availability: 'in_stock',
    });

    // Images: cobalt falls back to sorted product images; clay promotes its variant image first without duplicates.
    expect(images.filter((i) => i.variant_id === cobalt.id).map((i) => i.url)).toEqual([
      'https://images.squarespace-cdn.example/mug-cobalt.jpg',
      'https://images.squarespace-cdn.example/mug-clay.jpg',
      'https://images.squarespace-cdn.example/mug-detail.jpg',
    ]);
    expect(images.filter((i) => i.variant_id === clay.id).map((i) => i.url)).toEqual([
      'https://images.squarespace-cdn.example/mug-clay.jpg',
      'https://images.squarespace-cdn.example/mug-cobalt.jpg',
      'https://images.squarespace-cdn.example/mug-detail.jpg',
    ]);
    expect(images.filter((i) => i.variant_id === oat.id)).toEqual([]);

    // Enabled store page titles mapped to categories.
    expect(categories.map((c) => c.name).sort()).toEqual(['Ceramics', 'Home Goods']);

    // Incremental re-sync stability: unchanged sync writes nothing; changing one variant updates only that variant.
    const before = globalThis.structuredClone({ products, variants, images, categories });
    expect((await repeat()).counts).toMatchObject({
      products: { unchanged: 3, changed: 0 },
      variants: { unchanged: 4, changed: 0 },
    });
    expect({ products, variants, images, categories }).toEqual(before);

    data.products[0].products[0].variants[1].pricing.salePrice.value = '31.25';
    expect((await repeat()).counts).toMatchObject({
      products: { unchanged: 3, changed: 0 },
      variants: { changed: 1, unchanged: 3, added: 0, removed: 0 },
    });
    expect(variants.find((v) => v.id === clay.id)).toMatchObject({ price: 44, sale_price: 31.25 });
  });

  it('maps backordered variants and rejects unsafe protocol-relative product URLs', async () => {
    const { data, result, repeat } = await connectAndSync();
    data.products[0].products[0].variants[1].stock = {
      quantity: 0,
      unlimited: false,
      backordered: true,
    };
    data.products[1].products[0].url = '//evil.example/hijack';

    const out = await repeat();
    expect(out.status).toBe('ok');
    expect(out.counts).toMatchObject({ items: 3, skipped: 1 });
    expect(out.counts.errors[0]).toMatch(/link is missing/i);
    expect(result.variants.find((v) => v.external_id === 'var_mug_clay_l')?.availability).toBe(
      'backorder',
    );
  });

  it('retries after a 429 Retry-After response and completes all pages', async () => {
    const { result } = await connectAndSync({ rateLimitOnce: true });
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: 4, skipped: 0 } });
    expect(api.waits).toHaveLength(1);
    expect(api.waits[0]).toBeGreaterThanOrEqual(2000);
  });

  it('still syncs products when store_pages responds with 404', async () => {
    const { result } = await connectAndSync({ storePagesStatus: 404 });
    // Without store_pages metadata, the product on sp_archive is no longer known to be on a disabled page,
    // while isVisible: false products are still skipped.
    expect(result.outcome.status).toBe('ok');
    expect(result.products.map((p) => p.external_id)).not.toContain('prod_hidden_01');
    expect(result.products.map((p) => p.external_id)).toContain('prod_mug_01');
  });

  it('records a revoked key as auth_failed without logging the secret', async () => {
    const { request } = await setup();
    const errorSpy = vi.spyOn(logger, 'error');
    const revokedKey = 'sqsp_revoked_secret_token';
    const { outcome } = await runSync(
      connector,
      { url: 'https://shop.ateliernorth.example', account: 'shop.ateliernorth.example' },
      { credentials: { apiKey: revokedKey }, request },
    );
    expect(outcome).toMatchObject({ status: 'auth_failed' });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(revokedKey);
  });

  it('skips a product missing a required field while keeping valid listings', async () => {
    const { data, repeat } = await connectAndSync();
    data.products[1].products[0].variants[0].pricing.basePrice = null;

    const { status, counts } = await repeat();
    expect(status).toBe('ok');
    expect(counts).toMatchObject({ items: 3, skipped: 1 });
    expect(counts.errors[0]).toMatch(/price is missing/i);
  });

  it.each(['missing_cursor', 'repeated_cursor', 'bad_products'])(
    'fails closed and preserves existing catalog on %s',
    async (mode) => {
      const { data, result, repeat } = await connectAndSync();
      if (mode === 'missing_cursor') {
        data.products[0].pagination = { hasNextPage: true, nextPageCursor: null };
      } else if (mode === 'repeated_cursor') {
        data.products[1].pagination = { hasNextPage: true, nextPageCursor: 'prod-cursor-2' };
      } else {
        data.products[1] = { pagination: { hasNextPage: false } };
      }

      const out = await repeat();
      expect(out.status).toBe('format_error');
      expect(result.products.every((p) => !p.removed_at)).toBe(true);
      expect(result.variants.every((v) => !v.removed_at)).toBe(true);
    },
  );

  it('fails closed when cursor pagination exceeds MAX_PAGES', async () => {
    let pageNum = 0;
    const loopApi = await startFakeApi({
      'GET /1.0/commerce/store_pages': () => ({
        json: { storePages: [], pagination: { hasNextPage: false, nextPageCursor: null } },
      }),
      'GET /1.0/commerce/products': () => {
        pageNum += 1;
        return {
          json: {
            products: [],
            pagination: { hasNextPage: true, nextPageCursor: `cursor-${pageNum}` },
          },
        };
      },
    });
    try {
      const request = (url, options) => {
        const parsed = new URL(url);
        return loopApi.request(`${loopApi.origin}${parsed.pathname}${parsed.search}`, options);
      };
      const { outcome } = await runSync(
        connector,
        { url: 'https://shop.ateliernorth.example', account: 'shop.ateliernorth.example' },
        { credentials: { apiKey: API_KEY }, request },
      );
      expect(outcome.status).toBe('format_error');
      expect(outcome.error).toMatch(/page limit/i);
      expect(pageNum).toBe(MAX_PAGES);
    } finally {
      await loopApi.close();
    }
  });
});
