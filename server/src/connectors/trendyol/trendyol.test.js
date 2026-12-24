import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectError } from '../errors.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import trendyol, {
  API_ROOT,
  ORDER_LOOKBACK_MS,
  ORDER_MAX_PAGES,
  ORDER_WINDOW_MS,
  apiRoot,
  pacing,
} from './index.js';

// The plumbing reaches the Supabase admin client at import time.
vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

const SELLER = '99999999';
const API_KEY = 'fixture-key';
const API_SECRET = 'fixture-secret';
const input = { sellerId: SELLER, apiKey: API_KEY, apiSecret: API_SECRET };
const PRODUCTS = `/integration/product/sellers/${SELLER}/products/approved`;
const ORDERS = `/integration/order/sellers/${SELLER}/v2/orders`;
const NOW = Date.parse('2026-12-25T00:00:00Z');

let api;
const realSleep = pacing.sleep;
beforeEach(() => {
  pacing.sleep = async () => {};
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(async () => {
  pacing.sleep = realSleep;
  vi.useRealTimers();
  await api?.close();
  api = null;
});

/** The connector calls Trendyol's production host; the fake API stands in for it. */
function viaFake(fake) {
  return (url, options) => {
    expect(new URL(url).origin).toBe('https://apigw.trendyol.com');
    const { pathname, search } = new URL(url);
    return fake.request(fake.origin + pathname + search, options);
  };
}

/** Orders served only to the query whose window holds them, as Trendyol filters by date. */
function orderRoute(pages) {
  return ({ query }) => {
    const changed = pages.flatMap((page) => page.content).map((pkg) => pkg.lastModifiedDate);
    const inWindow = changed.some(
      (ms) => ms >= Number(query.startDate) && ms <= Number(query.endDate),
    );
    if (!inWindow) return { json: { totalElements: 0, totalPages: 0, page: 0, content: [] } };
    return { json: pages[Number(query.page)] };
  };
}

async function setup({ rateLimitOnce = false, products = fixture('products').pages } = {}) {
  const orders = fixture('orders').pages;
  api = await startFakeApi({
    [`GET ${PRODUCTS}`]: ({ query }) => {
      if (query.size === '1') return { json: products[0] };
      if (rateLimitOnce) {
        rateLimitOnce = false;
        return {
          status: 429,
          headers: { 'retry-after': '2' },
          json: { error: 'too.many.requests' },
        };
      }
      return { json: products[Number(query.page)] };
    },
    [`GET ${ORDERS}`]: orderRoute(orders),
  });
  return viaFake(api);
}

describe('connecting', () => {
  it('asks for the seller id, key and secret, the last two kept secret', () => {
    expect(storeConnectors().find((c) => c.kind === 'trendyol')).toMatchObject({
      label: 'Trendyol',
      fields: [
        { name: 'sellerId', secret: false },
        { name: 'apiKey', secret: true },
        { name: 'apiSecret', secret: true },
      ],
    });
    expect(connectorFor('trendyol')).toBe(trendyol);
  });

  it('checks the sign-in with Trendyol, in headers only', async () => {
    const request = await setup();
    const connected = await trendyol.connect(
      { sellerId: ` ${SELLER} `, apiKey: ` ${API_KEY}`, apiSecret: API_SECRET },
      { request },
    );
    expect(connected).toEqual({
      account: SELLER,
      label: `Trendyol ${SELLER}`,
      credentials: { sellerId: SELLER, apiKey: API_KEY, apiSecret: API_SECRET },
    });
    const [call] = api.calls;
    expect(call.query).toEqual({ page: '0', size: '1' });
    expect(call.headers.authorization).toBe(
      `Basic ${Buffer.from(`${API_KEY}:${API_SECRET}`).toString('base64')}`,
    );
    expect(call.headers['user-agent']).toBe(`${SELLER} - SelfIntegration`);
  });

  it('turns a refused sign-in into words the person can act on, without the secret', async () => {
    api = await startFakeApi({
      [`GET ${PRODUCTS}`]: () => ({
        status: 401,
        json: { exception: 'ClientApiAuthenticationException' },
      }),
    });
    const err = await trendyol
      .connect({ ...input, apiSecret: 'wrong-secret' }, { request: viaFake(api) })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ConnectError);
    expect(err.message).toMatch(/refused/);
    expect(err.message).not.toContain('wrong-secret');
  });

  it('refuses a seller id that is not a number, and empty secrets, before calling', async () => {
    const request = vi.fn();
    await expect(trendyol.connect({ ...input, sellerId: 'acme' }, { request })).rejects.toThrow(
      ConnectError,
    );
    await expect(trendyol.connect({ ...input, apiKey: ' ' }, { request })).rejects.toThrow(
      'API key',
    );
    await expect(trendyol.connect({ ...input, apiSecret: '' }, { request })).rejects.toThrow(
      'API secret',
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('calls the stage API only when TRENDYOL_API_URL names it', () => {
    expect(apiRoot({})).toBe(API_ROOT);
    expect(apiRoot({ TRENDYOL_API_URL: 'https://stageapigw.trendyol.com/integration/' })).toBe(
      'https://stageapigw.trendyol.com/integration',
    );
    expect(apiRoot({ TRENDYOL_API_URL: 'https://evil.example/integration' })).toBe(API_ROOT);
  });
});

describe('syncing', () => {
  it('reads every page into the catalog, one item per live variant, after a 429', async () => {
    const request = await setup({ rateLimitOnce: true });
    const { credentials, ...source } = await trendyol.connect(input, { request });
    const { outcome, products, variants, categories, fake } = await runSync(trendyol, source, {
      credentials,
      request,
    });

    expect(outcome.status).toBe('ok');
    // The 429 was waited out as Trendyol asked, then tried again.
    expect(api.waits).toHaveLength(1);
    expect(api.waits[0]).toBeGreaterThanOrEqual(2000);
    expect(
      api.calls
        .filter((c) => c.path === PRODUCTS && c.query.size === '100')
        .map((c) => c.query.page),
    ).toEqual(['0', '0', '1']);

    // The hat has no product page, so it isn't kept (below).
    expect(products.map((p) => p.external_id).sort()).toEqual(['12715815', '22000001']);
    // The archived XL variant is gone from Trendyol: not kept.
    expect(variants.map((v) => v.external_id).sort()).toEqual([
      '8680000000017',
      '8680000000024',
      'ACME-SCARF-1',
    ]);
    const medium = variants.find((v) => v.external_id === '8680000000017');
    expect(medium).toMatchObject({
      gtin: '8680000000017',
      sku: 'COAT-100-M',
      mpn: 'COAT-100',
      url: 'https://www.trendyol.com/acme/wool-coat-p-12715815',
      price: 2499.9,
      sale_price: 1999.9,
      currency: 'TRY',
      availability: 'in_stock',
      attributes: { color: 'Siyah', size: 'M' },
      marketplace_item_id: '12715815',
    });
    expect(variants.find((v) => v.external_id === '8680000000024')).toMatchObject({
      availability: 'out_of_stock',
      sale_price: null,
    });
    // A barcode that isn't a GTIN stays the variant's id only.
    expect(variants.find((v) => v.external_id === 'ACME-SCARF-1')).toMatchObject({
      gtin: null,
      marketplace_item_id: '22000001',
    });
    expect(products.find((p) => p.external_id === '12715815')).toMatchObject({
      title: 'Acme Wool Coat',
      product_brand: 'Acme',
      product_type: 'Mont',
    });
    expect(categories.map((c) => c.name).sort()).toEqual(['Atkı', 'Mont']);
    // The hat has no product page: it can't be kept, and the person sees why.
    expect(outcome.counts.skipped).toBe(1);
    expect(outcome.counts.errors[0]).toMatch(/link/);

    // Orders: both pages, the buyer nowhere.
    expect(outcome.counts.orders).toMatchObject({ added: 2, skippedFromApi: 1, truncated: false });
    const orders = fake.rows('catalog_orders');
    expect(orders.find((o) => o.external_id === '3330111111')).toMatchObject({
      // Trendyol's GMT+3 order time, as UTC.
      placed_at: '2026-12-24T08:00:00.000Z',
      modified_at: '2026-12-24T12:00:00.000Z',
      status: 'Delivered',
      channel: 'trendyol',
      currency: 'TRY',
      total: 4499.8,
    });
    expect(orders.find((o) => o.external_id === '3330222222')).toMatchObject({ total: 349.5 });
    const stored = JSON.stringify([orders, fake.rows('catalog_order_items')]);
    for (const secret of [
      'PRIVATE',
      'example.invalid',
      '888888888',
      '11111111111',
      'Kadıköy',
      '+900000000000',
      'Acme Wool Coat',
    ]) {
      expect(stored).not.toContain(secret);
    }
    for (const order of orders) {
      for (const field of [
        'customerFirstName',
        'customerLastName',
        'customerEmail',
        'customerId',
        'shipmentAddress',
        'invoiceAddress',
        'identityNumber',
        'taxNumber',
        'orderNumber',
      ]) {
        expect(order).not.toHaveProperty(field);
      }
    }
    expect(fake.rows('catalog_order_items')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          external_line_id: '4765111111',
          external_product_id: '12715815',
          external_variation_id: '8680000000017',
          quantity: 2,
          revenue: 4499.8,
        }),
        expect.objectContaining({
          external_line_id: '4765222222',
          external_product_id: '22000001',
          external_variation_id: 'ACME-SCARF-1',
          quantity: 1,
          revenue: 349.5,
        }),
      ]),
    );

    // Orders asked oldest change first, a month back at most, two weeks a query.
    const orderCalls = api.calls.filter((c) => c.path === ORDERS);
    expect(orderCalls[0].query).toMatchObject({
      orderByField: 'PackageLastModifiedDate',
      orderByDirection: 'ASC',
      size: '200',
      page: '0',
    });
    for (const call of orderCalls) {
      const start = Number(call.query.startDate);
      const end = Number(call.query.endDate);
      expect(end - start).toBeLessThanOrEqual(ORDER_WINDOW_MS);
      expect(start).toBeGreaterThanOrEqual(NOW - ORDER_LOOKBACK_MS);
      expect(end).toBeLessThanOrEqual(NOW);
    }
    // No key or secret in any address.
    expect(JSON.stringify(api.calls.map((c) => c.query))).not.toMatch(/fixture-(key|secret)/);
    expect(fake.rows('catalog_sources')[0].last_orders_synced_at).toBe(new Date(NOW).toISOString());
  });

  it('goes on by nextPageToken past the 10,000 Trendyol pages by number', async () => {
    const one = fixture('products').pages[1].content[0];
    const page = (n) => ({
      totalElements: 10_150,
      totalPages: 102,
      page: n,
      nextPageToken: `token-${n}`,
      content: [{ ...one, contentId: 30_000_000 + n }],
    });
    api = await startFakeApi({
      [`GET ${PRODUCTS}`]: ({ query }) => {
        if (query.nextPageToken === 'token-99') return { json: page(100) };
        if (query.nextPageToken === 'token-100')
          return { json: { ...page(101), nextPageToken: null } };
        if (query.nextPageToken) return { status: 400, json: { error: 'bad token' } };
        return { json: page(Number(query.page)) };
      },
    });
    const { items } = await trendyol.readCatalog(
      {},
      { request: viaFake(api), credentials: { ...input } },
    );
    // One variant (the scarf) per content: 100 by page number, two by token.
    expect(items).toHaveLength(102);
    const calls = api.calls.map((c) => c.query.page ?? c.query.nextPageToken);
    expect(calls.slice(0, 2)).toEqual(['0', '1']);
    expect(calls.slice(99)).toEqual(['99', 'token-99', 'token-100']);
  });

  it('stops a sync whose product list breaks, rather than mark products removed', async () => {
    api = await startFakeApi({ [`GET ${PRODUCTS}`]: () => ({ json: { content: 'nope' } }) });
    const { outcome } = await runSync(
      trendyol,
      { account: SELLER },
      { credentials: { ...input }, request: viaFake(api) },
    );
    expect(outcome.status).not.toBe('ok');
  });
});

describe('orders', () => {
  it('starts after the cursor, less a small overlap', async () => {
    api = await startFakeApi({ [`GET ${ORDERS}`]: orderRoute(fixture('orders').pages) });
    const since = new Date(NOW - 60 * 60 * 1000).toISOString();
    const { orders, truncated } = await trendyol.syncOrders(
      {},
      { request: viaFake(api), credentials: { ...input }, since, now: NOW },
    );
    expect(truncated).toBe(false);
    expect(orders).toEqual([]);
    expect(api.calls).toHaveLength(1);
    expect(Number(api.calls[0].query.startDate)).toBe(NOW - 65 * 60 * 1000);
    expect(Number(api.calls[0].query.endDate)).toBe(NOW);
  });

  it('stops at its page cap and gives the last change read as the cursor', async () => {
    let n = 0;
    api = await startFakeApi({
      [`GET ${ORDERS}`]: ({ query }) => {
        n += 1;
        return {
          json: {
            totalPages: 10_000,
            page: Number(query.page),
            content: [
              {
                shipmentPackageId: 5_000_000 + n,
                orderDate: NOW - 10 * 24 * 60 * 60 * 1000,
                lastModifiedDate: NOW - 20 * 24 * 60 * 60 * 1000 + n * 1000,
                customerEmail: 'private@example.invalid',
                lines: [],
              },
            ],
          },
        };
      },
    });
    const result = await trendyol.syncOrders(
      {},
      { request: viaFake(api), credentials: { ...input }, now: NOW },
    );
    expect(api.calls).toHaveLength(ORDER_MAX_PAGES);
    expect(result.truncated).toBe(true);
    expect(result.cursor).toBe(
      new Date(NOW - 20 * 24 * 60 * 60 * 1000 + ORDER_MAX_PAGES * 1000).toISOString(),
    );
    expect(JSON.stringify(result.orders)).not.toContain('example.invalid');
    // Trendyol's 10,000 (page 49) reached: the next query starts at the last change read.
    expect(api.calls[49].query.page).toBe('49');
    expect(api.calls[50].query).toMatchObject({
      page: '0',
      startDate: String(NOW - 20 * 24 * 60 * 60 * 1000 + 50 * 1000),
    });
  });
});
