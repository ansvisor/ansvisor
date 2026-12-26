import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectError } from '../errors.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import n11, {
  ORDER_LOOKBACK_MS,
  ORDER_MAX_PAGES,
  ORDER_WINDOW_MS,
  ORDERS_URL,
  PRODUCTS_URL,
  pacing,
} from './index.js';

// The plumbing reaches the Supabase admin client at import time.
vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

const APP_KEY = 'fixture-app-key';
const APP_SECRET = 'fixture-app-secret';
const input = { store: 'acme', appKey: APP_KEY, appSecret: APP_SECRET };
const PRODUCTS = new URL(PRODUCTS_URL).pathname;
const ORDERS = new URL(ORDERS_URL).pathname;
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

/** The connector calls n11's API host; the fake API stands in for it. */
function viaFake(fake) {
  return (url, options) => {
    expect(new URL(url).origin).toBe('https://api.n11.com');
    const { pathname, search } = new URL(url);
    return fake.request(fake.origin + pathname + search, options);
  };
}

/** Orders served only to the query whose window holds them, as n11 filters by date. */
function orderRoute(pages) {
  return ({ query }) => {
    const changed = pages.flatMap((page) => page.content).map((pkg) => pkg.lastModifiedDate);
    const inWindow = changed.some(
      (ms) => ms >= Number(query.startDate) && ms <= Number(query.endDate),
    );
    if (!inWindow) return { json: { content: [], totalPages: 0, last: true } };
    return { json: pages[Number(query.page)] };
  };
}

async function setup({ rateLimitOnce = false } = {}) {
  const products = fixture('products').pages;
  api = await startFakeApi({
    [`GET ${PRODUCTS}`]: ({ query }) => {
      if (query.size === '1') return { json: products[0] };
      if (rateLimitOnce) {
        rateLimitOnce = false;
        return { status: 429, headers: { 'retry-after': '1' } };
      }
      return { json: products[Number(query.page)] };
    },
    [`GET ${ORDERS}`]: orderRoute(fixture('orders').pages),
  });
  return viaFake(api);
}

describe('connecting', () => {
  it('asks for the store name, API key and secret, the last two kept secret', () => {
    expect(storeConnectors().find((c) => c.kind === 'n11')).toMatchObject({
      label: 'n11',
      fields: [
        { name: 'store', secret: false },
        { name: 'appKey', secret: true },
        { name: 'appSecret', secret: true },
      ],
    });
    expect(connectorFor('n11')).toBe(n11);
  });

  it('checks the sign-in with n11, in headers only', async () => {
    const request = await setup();
    const connected = await n11.connect({ ...input, store: ' Acme ' }, { request });
    expect(connected).toEqual({
      account: 'acme',
      url: 'https://www.n11.com/magaza/acme',
      label: 'acme',
      credentials: { appKey: APP_KEY, appSecret: APP_SECRET },
    });
    const [call] = api.calls;
    expect(call.query).toEqual({ page: '0', size: '1' });
    expect(call.headers.appkey).toBe(APP_KEY);
    expect(call.headers.appsecret).toBe(APP_SECRET);
  });

  it('turns a refused sign-in into words the person can act on, without the secret', async () => {
    api = await startFakeApi({ [`GET ${PRODUCTS}`]: () => ({ status: 401, json: {} }) });
    const err = await n11
      .connect({ ...input, appSecret: 'wrong-secret' }, { request: viaFake(api) })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ConnectError);
    expect(err.message).toMatch(/refused/);
    expect(err.message).not.toContain('wrong-secret');
  });

  it('refuses a malformed store name or empty keys before calling', async () => {
    const request = vi.fn();
    await expect(n11.connect({ ...input, store: 'a b' }, { request })).rejects.toThrow(
      ConnectError,
    );
    await expect(n11.connect({ ...input, appKey: ' ' }, { request })).rejects.toThrow('API key');
    await expect(n11.connect({ ...input, appSecret: '' }, { request })).rejects.toThrow(
      'API secret',
    );
    expect(request).not.toHaveBeenCalled();
  });
});

describe('syncing', () => {
  it('reads every page into the catalog, after a 429, and orders without the buyer', async () => {
    const request = await setup({ rateLimitOnce: true });
    const { credentials, ...source } = await n11.connect(input, { request });
    const { outcome, products, variants, fake } = await runSync(n11, source, {
      credentials,
      request,
    });

    expect(outcome.status).toBe('ok');
    expect(api.waits).toHaveLength(1);
    expect(
      api.calls
        .filter((c) => c.path === PRODUCTS && c.query.size === '250')
        .map((c) => c.query.page),
    ).toEqual(['0', '0', '1']);

    // The suspended scarf isn't live: not kept.
    expect(products.map((p) => p.external_id)).toEqual(['39417241']);
    expect(variants.map((v) => v.external_id).sort()).toEqual(['123456789', '123456790']);
    expect(variants.find((v) => v.external_id === '123456789')).toMatchObject({
      gtin: '8680000000017',
      sku: 'COAT-100-M',
      mpn: 'COAT-100',
      url: 'https://www.n11.com/urun/acme-yun-kaban-siyah-39417241',
      price: 2499.9,
      sale_price: 1999.9,
      currency: 'TRY',
      availability: 'in_stock',
      attributes: { color: 'Siyah', size: 'M' },
      marketplace_item_id: '39417241',
    });
    expect(variants.find((v) => v.external_id === '123456790')).toMatchObject({
      availability: 'out_of_stock',
      sale_price: null,
      gtin: null,
    });
    expect(products[0]).toMatchObject({ title: 'Acme Yün Kaban Siyah', product_brand: 'Acme' });
    // The hat has no product group, so no page to link: it can't be kept.
    expect(outcome.counts.skipped).toBe(1);
    expect(outcome.counts.errors[0]).toMatch(/link/);

    // Orders: both pages, the buyer nowhere.
    expect(outcome.counts.orders).toMatchObject({ added: 2, skippedFromApi: 1, truncated: false });
    const orders = fake.rows('catalog_orders');
    expect(orders.find((o) => o.external_id === '77000000001')).toMatchObject({
      placed_at: '2026-12-24T10:00:00.000Z',
      modified_at: '2026-12-24T12:00:00.000Z',
      status: 'Shipped',
      channel: 'n11',
      currency: 'TRY',
      total: 4499.8,
    });
    // A location-based delivery has no package id: its order number names it.
    expect(orders.find((o) => o.external_id === 'order-205000000002')).toMatchObject({
      total: 199,
      status: 'Created',
    });
    const stored = JSON.stringify([orders, fake.rows('catalog_order_items')]);
    for (const secret of [
      'PRIVATE',
      'example.invalid',
      '55555555',
      '11111111111',
      'Kadıköy',
      '+900000000000',
      'Acme Yün Kaban',
    ]) {
      expect(stored).not.toContain(secret);
    }
    for (const order of orders) {
      for (const field of [
        'customerEmail',
        'customerfullName',
        'customerId',
        'taxId',
        'taxOffice',
        'tcIdentityNumber',
        'billingAddress',
        'shippingAddress',
      ]) {
        expect(order).not.toHaveProperty(field);
      }
    }
    expect(fake.rows('catalog_order_items')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          external_line_id: '88000000001',
          external_product_id: '123456789',
          external_variation_id: 'COAT-100-M',
          quantity: 2,
          revenue: 4499.8,
        }),
        expect.objectContaining({
          external_line_id: '88000000002',
          external_product_id: '223456790',
          quantity: 1,
          revenue: 199,
        }),
      ]),
    );

    // Orders asked by last change, oldest first, a month back at most, two weeks a query.
    const orderCalls = api.calls.filter((c) => c.path === ORDERS);
    expect(orderCalls[0].query).toMatchObject({
      orderByField: 'true',
      orderByDirection: 'ASC',
      size: '100',
      page: '0',
    });
    for (const call of orderCalls) {
      const start = Number(call.query.startDate);
      const end = Number(call.query.endDate);
      expect(end - start).toBeLessThanOrEqual(ORDER_WINDOW_MS);
      expect(start).toBeGreaterThanOrEqual(NOW - ORDER_LOOKBACK_MS);
    }
    expect(JSON.stringify(api.calls.map((c) => c.query))).not.toMatch(/fixture-app/);
    expect(fake.rows('catalog_sources')[0].last_orders_synced_at).toBe(new Date(NOW).toISOString());
  });

  it('stops a sync whose product list breaks, rather than mark products removed', async () => {
    api = await startFakeApi({ [`GET ${PRODUCTS}`]: () => ({ json: { content: 'nope' } }) });
    const { outcome } = await runSync(
      n11,
      { account: 'acme' },
      { credentials: { appKey: APP_KEY, appSecret: APP_SECRET }, request: viaFake(api) },
    );
    expect(outcome.status).not.toBe('ok');
  });
});

describe('orders', () => {
  it('starts after the cursor, less a small overlap', async () => {
    api = await startFakeApi({ [`GET ${ORDERS}`]: () => ({ json: { content: [], last: true } }) });
    const since = new Date(NOW - 60 * 60 * 1000).toISOString();
    const { orders, truncated } = await n11.syncOrders(
      {},
      { request: viaFake(api), credentials: { ...input }, since, now: NOW },
    );
    expect(truncated).toBe(false);
    expect(orders).toEqual([]);
    expect(api.calls).toHaveLength(1);
    expect(Number(api.calls[0].query.startDate)).toBe(NOW - 65 * 60 * 1000);
  });

  it('stops at its page cap and gives the last change read as the cursor', async () => {
    let n = 0;
    api = await startFakeApi({
      [`GET ${ORDERS}`]: () => {
        n += 1;
        return {
          json: {
            totalPages: 10_000,
            last: false,
            content: [
              {
                id: 90_000_000 + n,
                lastModifiedDate: NOW - 20 * 24 * 60 * 60 * 1000 + n * 1000,
                customerEmail: 'private@example.invalid',
                lines: [],
              },
            ],
          },
        };
      },
    });
    const result = await n11.syncOrders(
      {},
      { request: viaFake(api), credentials: { ...input }, now: NOW },
    );
    expect(api.calls).toHaveLength(ORDER_MAX_PAGES);
    expect(result.truncated).toBe(true);
    expect(result.cursor).toBe(
      new Date(NOW - 20 * 24 * 60 * 60 * 1000 + ORDER_MAX_PAGES * 1000).toISOString(),
    );
    expect(JSON.stringify(result.orders)).not.toContain('example.invalid');
  });
});
