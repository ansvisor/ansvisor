import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectError } from '../errors.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import hepsiburada, {
  ORDER_LOOKBACK_MS,
  ORDER_MAX_PAGES,
  ORDER_PAGE_SIZE,
  ORDER_WINDOW_MS,
  hosts,
  pacing,
} from './index.js';

// The plumbing reaches the Supabase admin client at import time.
vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

const MERCHANT = '1a2b3c4d-0000-4000-8000-00000000abcd';
const USER_AGENT = 'acme_dev';
const SERVICE_KEY = 'fixture-service-key';
const input = { merchantId: MERCHANT, userAgent: USER_AGENT, serviceKey: SERVICE_KEY };
const LISTINGS = `/listings/merchantid/${MERCHANT}`;
const PRODUCTS = `/product/api/products/all-products-of-merchant/${MERCHANT}`;
const PACKAGES = `/packages/merchantid/${MERCHANT}`;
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

/** The connector calls Hepsiburada's production hosts; the fake API stands in for all three. */
function viaFake(fake) {
  return (url, options) => {
    expect(Object.values(hosts({})).some((root) => url.startsWith(root))).toBe(true);
    const { pathname, search } = new URL(url);
    return fake.request(fake.origin + pathname + search, options);
  };
}

/** Packages served to the query whose window holds them; the first page filled to 10. */
function packageRoute(pages) {
  const at = Date.parse('2026-12-24T08:40:14Z');
  return ({ query }) => {
    const inWindow = at >= Date.parse(query.begindate) && at <= Date.parse(query.enddate);
    if (!inWindow) return { json: [] };
    if (query.offset === '0') {
      const filler = Array.from({ length: ORDER_PAGE_SIZE - pages[0].length }, () => ({
        customerName: 'PRIVATE FILLER',
      }));
      return { json: [...pages[0], ...filler] };
    }
    return { json: pages[Number(query.offset) / ORDER_PAGE_SIZE] ?? [] };
  };
}

async function setup({ rateLimitOnce = false } = {}) {
  const { listings, products } = fixture('catalog');
  api = await startFakeApi({
    [`GET ${LISTINGS}`]: ({ query }) => {
      if (query.limit === '1') return { json: listings[0] };
      if (rateLimitOnce) {
        rateLimitOnce = false;
        return { status: 429, headers: { 'retry-after': '1' } };
      }
      return { json: listings[Number(query.offset) / 2] };
    },
    [`GET ${PRODUCTS}`]: ({ query }) => ({ json: products[Number(query.page)] }),
    [`GET ${PACKAGES}`]: packageRoute(fixture('packages').pages),
  });
  return viaFake(api);
}

describe('connecting', () => {
  it('asks for the merchant id, integrator user name and service key, the key kept secret', () => {
    expect(storeConnectors().find((c) => c.kind === 'hepsiburada')).toMatchObject({
      label: 'Hepsiburada',
      fields: [
        { name: 'merchantId', secret: false },
        { name: 'userAgent', secret: false },
        { name: 'serviceKey', secret: true },
      ],
    });
    expect(connectorFor('hepsiburada')).toBe(hepsiburada);
  });

  it('checks the sign-in with Hepsiburada, in headers only', async () => {
    const request = await setup();
    const connected = await hepsiburada.connect(
      { merchantId: ` ${MERCHANT.toUpperCase()} `, userAgent: USER_AGENT, serviceKey: SERVICE_KEY },
      { request },
    );
    expect(connected).toEqual({
      account: MERCHANT,
      label: 'Hepsiburada',
      credentials: { merchantId: MERCHANT, userAgent: USER_AGENT, serviceKey: SERVICE_KEY },
    });
    const [call] = api.calls;
    expect(call.query).toEqual({ offset: '0', limit: '1' });
    expect(call.headers.authorization).toBe(
      `Basic ${Buffer.from(`${MERCHANT}:${SERVICE_KEY}`).toString('base64')}`,
    );
    expect(call.headers['user-agent']).toBe(USER_AGENT);
  });

  it('turns a refused sign-in into words the person can act on, without the key', async () => {
    api = await startFakeApi({ [`GET ${LISTINGS}`]: () => ({ status: 401, json: {} }) });
    const err = await hepsiburada
      .connect({ ...input, serviceKey: 'wrong-key' }, { request: viaFake(api) })
      .catch((e) => e);
    expect(err).toBeInstanceOf(ConnectError);
    expect(err.message).toMatch(/refused/);
    expect(err.message).not.toContain('wrong-key');
  });

  it('refuses a malformed merchant id, user name or an empty key before calling', async () => {
    const request = vi.fn();
    await expect(
      hepsiburada.connect({ ...input, merchantId: '12345' }, { request }),
    ).rejects.toThrow(ConnectError);
    await expect(hepsiburada.connect({ ...input, userAgent: 'a b' }, { request })).rejects.toThrow(
      'user name',
    );
    await expect(hepsiburada.connect({ ...input, serviceKey: ' ' }, { request })).rejects.toThrow(
      'service key',
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('calls the SIT hosts only when HEPSIBURADA_ENV is test', () => {
    expect(hosts({}).listing).toBe('https://listing-external.hepsiburada.com');
    expect(hosts({ HEPSIBURADA_ENV: 'test' })).toEqual({
      listing: 'https://listing-external-sit.hepsiburada.com',
      catalog: 'https://mpop-sit.hepsiburada.com/product',
      orders: 'https://oms-external-sit.hepsiburada.com',
    });
    expect(hosts({ HEPSIBURADA_ENV: 'https://evil.example' }).orders).toBe(
      'https://oms-external.hepsiburada.com',
    );
  });
});

describe('syncing', () => {
  it('reads every listing with its product into the catalog, after a 429, and orders without the buyer', async () => {
    const request = await setup({ rateLimitOnce: true });
    const { credentials, ...source } = await hepsiburada.connect(input, { request });
    const { outcome, products, variants, fake } = await runSync(hepsiburada, source, {
      credentials,
      request,
    });

    expect(outcome.status).toBe('ok');
    expect(api.waits).toHaveLength(1);
    expect(
      api.calls
        .filter((c) => c.path === LISTINGS && c.query.limit === '100')
        .map((c) => c.query.offset),
    ).toEqual(['0', '0', '2']);
    expect(api.calls.filter((c) => c.path === PRODUCTS).map((c) => c.query)).toEqual([
      { page: '0', size: '100' },
      { page: '1', size: '100' },
    ]);

    expect(products.map((p) => p.external_id).sort()).toEqual(['VG-COAT-100']);
    expect(variants.map((v) => v.external_id).sort()).toEqual(['HBCV00000ABC12', 'HBCV00000ABC13']);
    expect(variants.find((v) => v.external_id === 'HBCV00000ABC12')).toMatchObject({
      gtin: '8680000000017',
      sku: 'COAT-100-M',
      url: 'https://www.hepsiburada.com/acme-yun-kaban-siyah-p-HBCV00000ABC12',
      price: 2499.9,
      // The current campaign price, not the one that ended.
      sale_price: 1999.9,
      currency: 'TRY',
      availability: 'in_stock',
      attributes: { color: 'Siyah', size: 'M' },
      marketplace_item_id: 'HBCV00000ABC12',
    });
    expect(variants.find((v) => v.external_id === 'HBCV00000ABC13')).toMatchObject({
      availability: 'out_of_stock',
      sale_price: null,
    });
    expect(products[0]).toMatchObject({
      title: 'Acme Yün Kaban Siyah',
      product_brand: 'Acme',
      product_type: 'Kaban',
    });
    // The scarf's listing has no catalog product to name it: it can't be kept.
    expect(outcome.counts.skipped).toBe(1);
    expect(outcome.counts.errors[0]).toMatch(/title/);

    // Orders: both pages, the buyer nowhere.
    expect(outcome.counts.orders).toMatchObject({ added: 2, truncated: false });
    const orders = fake.rows('catalog_orders');
    expect(orders.find((o) => o.external_id === '3300000001')).toMatchObject({
      placed_at: '2026-12-24T08:40:14.000Z',
      status: 'Packaged',
      channel: 'hepsiburada',
      currency: 'TRY',
      total: 3999.8,
    });
    // A package without its own order date takes its line's.
    expect(orders.find((o) => o.external_id === '3300000002')).toMatchObject({
      placed_at: '2026-12-24T09:00:00.000Z',
      total: 349.5,
    });
    const stored = JSON.stringify([orders, fake.rows('catalog_order_items')]);
    for (const secret of [
      'PRIVATE',
      'example.invalid',
      '+900000000000',
      '11111111111',
      'Kadıköy',
      'Acme Yün Kaban',
    ]) {
      expect(stored).not.toContain(secret);
    }
    for (const order of orders) {
      for (const field of [
        'customerId',
        'customerName',
        'recipientName',
        'email',
        'phoneNumber',
        'shippingAddressDetail',
        'billingAddress',
        'companyName',
        'taxNumber',
        'identityNo',
      ]) {
        expect(order).not.toHaveProperty(field);
      }
    }
    expect(fake.rows('catalog_order_items')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          external_line_id: '6ad9e608-0000-4000-8000-000000000001',
          external_product_id: 'HBCV00000ABC12',
          quantity: 2,
          revenue: 3999.8,
        }),
        expect.objectContaining({
          external_line_id: '6ad9e608-0000-4000-8000-000000000002',
          external_product_id: 'HBV0000058C3H',
          quantity: 1,
          revenue: 349.5,
        }),
      ]),
    );

    // Packages asked in windows of at most 24 hours, a month back at most, ISO dates.
    const packageCalls = api.calls.filter((c) => c.path === PACKAGES);
    expect(packageCalls).toHaveLength(ORDER_LOOKBACK_MS / ORDER_WINDOW_MS + 1);
    for (const call of packageCalls) {
      expect(call.query.begindate).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
      const start = Date.parse(call.query.begindate);
      const end = Date.parse(call.query.enddate);
      expect(end - start).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
      expect(start).toBeGreaterThanOrEqual(NOW - ORDER_LOOKBACK_MS);
      expect(call.query.limit).toBe('10');
    }
    expect(JSON.stringify(api.calls.map((c) => c.query))).not.toContain(SERVICE_KEY);
    expect(fake.rows('catalog_sources')[0].last_orders_synced_at).toBe(new Date(NOW).toISOString());
  });

  it('stops a sync whose listing list breaks, rather than mark products removed', async () => {
    api = await startFakeApi({ [`GET ${LISTINGS}`]: () => ({ json: { items: [] } }) });
    const { outcome } = await runSync(
      hepsiburada,
      { account: MERCHANT },
      { credentials: { ...input }, request: viaFake(api) },
    );
    expect(outcome.status).not.toBe('ok');
  });
});

describe('orders', () => {
  it('starts after the cursor, less a small overlap', async () => {
    api = await startFakeApi({ [`GET ${PACKAGES}`]: () => ({ json: [] }) });
    const since = new Date(NOW - 60 * 60 * 1000).toISOString();
    const { orders, truncated } = await hepsiburada.syncOrders(
      {},
      { request: viaFake(api), credentials: { ...input }, since, now: NOW },
    );
    expect(truncated).toBe(false);
    expect(orders).toEqual([]);
    expect(api.calls).toHaveLength(1);
    expect(Date.parse(api.calls[0].query.begindate)).toBe(NOW - 65 * 60 * 1000);
  });

  it('stops at its page cap and reads the unfinished window again next time', async () => {
    let n = 0;
    api = await startFakeApi({
      [`GET ${PACKAGES}`]: ({ query }) => {
        // The first window has one full page; the second never ends.
        const second = Date.parse(query.begindate) >= NOW - ORDER_LOOKBACK_MS + ORDER_WINDOW_MS;
        if (!second && query.offset !== '0') return { json: [] };
        return {
          json: Array.from({ length: ORDER_PAGE_SIZE }, () => {
            n += 1;
            return {
              packageNumber: `P${n}`,
              orderDate: query.begindate,
              email: 'private@example.invalid',
              items: [],
            };
          }),
        };
      },
    });
    const result = await hepsiburada.syncOrders(
      {},
      { request: viaFake(api), credentials: { ...input }, now: NOW },
    );
    expect(api.calls).toHaveLength(ORDER_MAX_PAGES);
    expect(result.truncated).toBe(true);
    expect(result.cursor).toBe(new Date(NOW - ORDER_LOOKBACK_MS + ORDER_WINDOW_MS).toISOString());
    expect(JSON.stringify(result.orders)).not.toContain('example.invalid');
  });
});
