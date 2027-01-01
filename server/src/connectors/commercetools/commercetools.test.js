import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncSource } from '../../lib/catalog/sources.js';
import { ConnectError } from '../errors.js';
import { connectorFor, storeConnectors } from '../index.js';
import { runSync, startFakeApi } from '../testing.js';
import { PER_PAGE } from './index.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

// Product projections shaped as commercetools' HTTP API documents them, with
// made-up products.
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/catalog.json', import.meta.url), 'utf8'),
);
const connector = connectorFor('commercetools');
const SECRET = 'fixture-client-secret';
const TOKEN = 'fixture-access-token';
const input = {
  region: 'europe-west1.gcp',
  projectKey: 'demo-shop',
  clientId: 'fixture-client-id',
  clientSecret: SECRET,
  productUrl: 'https://shop.example/en/p/{slug}?sku={sku}',
  locale: 'en-US',
  currency: 'eur',
  country: 'de',
};
const PRODUCTS = '/demo-shop/product-projections';

let api;
afterEach(async () => {
  await api?.close();
  api = null;
});

/** A fake commercetools project, and `request` sending its two hosts' calls to it. */
async function project({ rateLimitOnce = false } = {}) {
  const data = globalThis.structuredClone(fixture);
  const basic = `Basic ${Buffer.from(`${input.clientId}:${SECRET}`).toString('base64')}`;
  api = await startFakeApi({
    'POST /oauth/token': (req) => {
      if (req.headers.authorization !== basic) {
        return { status: 401, json: { statusCode: 401, error: 'invalid_client' } };
      }
      const form = new URLSearchParams(req.body);
      if (form.get('scope') !== 'view_products:demo-shop') {
        return { status: 400, json: { statusCode: 400, error: 'invalid_scope' } };
      }
      return { json: { access_token: TOKEN, expires_in: 172800, token_type: 'Bearer' } };
    },
    [`GET ${PRODUCTS}`]: ({ headers, query }) => {
      if (headers.authorization !== `Bearer ${TOKEN}`) return { status: 401 };
      if (rateLimitOnce && query.where) {
        rateLimitOnce = false;
        return { status: 429, headers: { 'retry-after': '2' } };
      }
      const after = /^id > "(.+)"$/.exec(query.where ?? '')?.[1];
      const start = after ? data.products.findIndex((p) => p.id === after) + 1 : 0;
      const results = data.products.slice(start, start + Number(query.limit));
      return { json: { limit: Number(query.limit), offset: 0, count: results.length, results } };
    },
  });
  const request = (address, opts) => {
    const url = new URL(address);
    expect(url.origin).toBe(
      url.pathname === '/oauth/token'
        ? 'https://auth.europe-west1.gcp.commercetools.com'
        : 'https://api.europe-west1.gcp.commercetools.com',
    );
    return api.request(api.origin + url.pathname, opts);
  };
  return { data, request };
}

async function setup({ change, ...options } = {}) {
  const { data, request } = await project(options);
  change?.(data);
  const { credentials, ...source } = await connector.connect(input, { request });
  const result = await runSync(connector, source, { credentials, request });
  const row = result.fake.rows('catalog_sources')[0];
  const repeat = () => syncSource(row, { db: result.fake.db, request });
  return { data, result, repeat };
}

/** `count` one-variant products, after the fixture's own. */
function addProducts(data, count) {
  const cap = data.products[1];
  for (let n = 0; n < count; n += 1) {
    data.products.push({ ...cap, id: `p-extra-${String(n).padStart(4, '0')}` });
  }
}

describe('connect', () => {
  it('lists the store with its fields, the sign-in as secrets', () => {
    const store = storeConnectors().find((c) => c.kind === 'commercetools');
    expect(store.label).toBe('commercetools');
    expect(store.fields.map((f) => f.name)).toEqual(Object.keys(input));
    expect(store.fields.filter((f) => f.secret).map((f) => f.name)).toEqual([
      'clientId',
      'clientSecret',
    ]);
    expect(store.fields.find((f) => f.name === 'clientId').help).toContain('view_products');
  });

  it('signs in for view_products only and reads one product', async () => {
    const { request } = await project();
    expect(await connector.connect(input, { request })).toEqual({
      account: 'demo-shop',
      url: 'https://shop.example',
      credentials: { ...input, currency: 'EUR', country: 'DE' },
    });
    expect(api.calls.map((c) => [c.method, c.path])).toEqual([
      ['POST', '/oauth/token'],
      ['GET', PRODUCTS],
    ]);
    expect(Object.fromEntries(new URLSearchParams(api.calls[0].body))).toEqual({
      grant_type: 'client_credentials',
      scope: 'view_products:demo-shop',
    });
    expect(api.calls[1].query).toMatchObject({ limit: '1', staged: 'false' });
  });

  it('takes the region from a pasted API URL', async () => {
    const { request } = await project();
    const region = ' https://api.europe-west1.gcp.commercetools.com/ ';
    const { credentials } = await connector.connect({ ...input, region }, { request });
    expect(credentials.region).toBe('europe-west1.gcp');
  });

  it('says what to check for a refused sign-in, without repeating it', async () => {
    const { request } = await project();
    for (const wrong of [{ clientSecret: 'wrong-secret' }, { projectKey: 'other-shop' }]) {
      const refused = connector.connect({ ...input, ...wrong }, { request });
      await expect(refused).rejects.toBeInstanceOf(ConnectError);
      await expect(refused).rejects.toThrow(/refused the sign-in.*view_products/);
      await expect(refused).rejects.not.toThrow(/wrong-secret/);
    }
  });

  it.each([
    ['region', 'evil.example/x.gcp'],
    ['region', 'europe'],
    ['projectKey', '../x'],
    ['clientId', ' '],
    ['clientSecret', ''],
    ['productUrl', 'shop.example/{slug}'],
    ['productUrl', 'http://shop.example/{slug}'],
    ['productUrl', 'https://{slug}.example/'],
    ['productUrl', 'https://shop.example/p'],
    ['productUrl', 'https://shop.example/{name}/{slug}'],
    ['locale', ''],
    ['currency', 'euro'],
    ['country', 'Germany'],
  ])('refuses a %s of "%s" before any call', async (name, value) => {
    const request = vi.fn();
    await expect(
      connector.connect({ ...input, [name]: value }, { request }),
    ).rejects.toBeInstanceOf(ConnectError);
    expect(request).not.toHaveBeenCalled();
  });

  it("says so when the project keeps its variants apart, which can't be read", async () => {
    const { data, request } = await project();
    delete data.products[0].masterVariant;
    await expect(connector.connect(input, { request })).rejects.toThrow(/Modular/);
  });
});

describe('a sync through the harness', () => {
  it('reads one item per variant and changes nothing on a second run', async () => {
    const { result, repeat } = await setup();
    const { outcome, products, variants, images, categories } = result;
    expect(outcome).toMatchObject({
      status: 'ok',
      counts: { format: 'commercetools', items: 4, skipped: 0 },
    });
    const boot = products.find((p) => p.external_id === 'p-boot');
    expect(boot).toMatchObject({
      title: 'Trail Boot',
      description: 'A sturdy boot for wet & rocky trails.',
    });
    const items = variants.filter((v) => v.product_id === boot.id);
    expect(
      Object.fromEntries(
        items.map((v) => [
          v.external_id,
          [v.sku, v.price, v.sale_price, v.availability, v.attributes.color, v.attributes.size],
        ]),
      ),
    ).toEqual({
      'p-boot-1': ['TB-BRN-42', 129, 99, 'in_stock', 'Brown', '42'],
      'p-boot-2': ['TB-BLK-43', 139, null, 'out_of_stock', 'Black', '43'],
      // In stock in one of its channels.
      'p-boot-3': ['TB-BLK-44', 139, null, 'in_stock', 'Black', '44'],
    });
    const first = items.find((v) => v.external_id === 'p-boot-1');
    expect(first).toMatchObject({ gtin: '4006381333931', currency: 'EUR' });
    expect(first.attributes).toMatchObject({ material: 'Leather, Rubber' });
    // A variant without images of its own shows the master variant's.
    const second = items.find((v) => v.external_id === 'p-boot-2');
    expect(images.filter((i) => i.variant_id === second.id).map((i) => i.url)).toEqual([
      'https://images.example/boot-front.jpg',
      'https://images.example/boot-side.jpg',
    ]);
    expect(categories.map((c) => c.name).sort()).toEqual(['New in', 'Shoes > Boots']);

    // Another region's text of the same language, a high-precision price, no stock tracked.
    const cap = products.find((p) => p.external_id === 'p-cap');
    expect(cap.title).toBe('Wool Cap');
    expect(variants.find((v) => v.product_id === cap.id)).toMatchObject({
      price: 24.5,
      availability: 'in_stock',
    });

    expect((await repeat()).counts).toMatchObject({
      products: { unchanged: 2, changed: 0, removed: 0 },
      variants: { unchanged: 4, changed: 0, removed: 0 },
    });
  });

  it('keeps the secret and the token out of addresses and rows', async () => {
    const { result } = await setup();
    const seen = JSON.stringify([
      api.calls.map(({ path, query }) => ({ path, query })),
      result.fake.rows('catalog_sources'),
      result.fake.rows('catalog_source_credentials'),
    ]);
    expect(seen).not.toContain(SECRET);
    expect(seen).not.toContain(TOKEN);
  });

  it('builds each link from the pattern and the chosen language', async () => {
    const { request } = await project();
    const read = async (over) => {
      const { credentials } = await connector.connect({ ...input, ...over }, { request });
      return (await connector.readCatalog({}, { request, credentials })).items[0];
    };
    expect((await read({})).link).toBe('https://shop.example/en/p/trail-boot?sku=TB-BRN-42');
    const german = await read({
      locale: 'de-DE',
      productUrl: 'https://shop.example/{slug}/{key}/{id}',
    });
    expect(german).toMatchObject({
      title: 'Wanderstiefel',
      brand: 'Northfell',
      color: 'Braun',
      link: 'https://shop.example/wanderstiefel/trail-boot-key/p-boot',
    });
  });

  it('pages by id, for the chosen currency and country', async () => {
    const { result } = await setup({ change: (data) => addProducts(data, PER_PAGE) });
    expect(result.outcome.counts).toMatchObject({ items: PER_PAGE + 4, skipped: 0 });
    const pages = api.calls.filter((c) => c.path === PRODUCTS && c.query.limit !== '1');
    expect(pages.map((c) => c.query.where)).toEqual([undefined, 'id > "p-extra-0097"']);
    for (const { query } of pages) {
      expect(query).toMatchObject({
        sort: 'id asc',
        priceCurrency: 'EUR',
        priceCountry: 'DE',
        expand: 'categories[*].ancestors[*]',
      });
    }
  });

  it('waits as the API asks on a 429, and finishes both pages', async () => {
    const { result } = await setup({
      rateLimitOnce: true,
      change: (data) => addProducts(data, PER_PAGE),
    });
    expect(api.waits).toHaveLength(1);
    expect(api.waits[0]).toBeGreaterThanOrEqual(2000);
    expect(result.outcome).toMatchObject({ status: 'ok', counts: { items: PER_PAGE + 4 } });
  });

  it("reports a variant that can't be kept and keeps the others", async () => {
    const { result } = await setup({
      change: ({ products }) => {
        // No price in the chosen currency, and no slug to link with.
        delete products[0].variants[0].price;
        products[1].slug = {};
      },
    });
    expect(result.outcome.counts).toMatchObject({ items: 2, skipped: 2 });
    expect(result.outcome.counts.errors).toEqual([
      'Item 2: price is missing.',
      'Item 4: link is missing.',
    ]);
  });

  it.each([
    ['a product list', (data) => (data.products[0] = null)],
    ['variants', (data) => delete data.products[1].masterVariant],
  ])('keeps the catalog when an answer comes without %s', async (_, breakIt) => {
    const { data, result, repeat } = await setup();
    breakIt(data);
    expect((await repeat()).status).toBe('format_error');
    expect(result.products.every((p) => !p.removed_at)).toBe(true);
  });

  it('records a sign-in commercetools no longer takes as one to update', async () => {
    const { request } = await project();
    const { credentials, ...source } = await connector.connect(input, { request });
    const { outcome } = await runSync(connector, source, {
      credentials: { ...credentials, clientSecret: 'revoked' },
      request,
    });
    expect(outcome).toMatchObject({ status: 'auth_failed' });
  });
});
