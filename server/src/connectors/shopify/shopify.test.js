import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../lib/shopping-check.js', () => ({ queueShoppingCheck: vi.fn() }));

const { readCredentials } = await import('../../lib/catalog/credentials.js');
const { connectorFor, storeConnectors } = await import('../index.js');
const { runSync, startFakeApi } = await import('../testing.js');
const { BULK_FROM, BULK_QUERY, PAGE_QUERY, SHOP_QUERY, productsFromJsonl } =
  await import('./index.js');

/**
 * Shopify's catalog (#1266) against a fake Admin API: a small store read page
 * by page, a large one through a bulk operation (resumed when one is still
 * running), the expiring grant refreshed and kept, and the token sent only to
 * the shop.
 */

const SHOP = 'acme-outdoor.myshopify.com';
const GRAPHQL = '/admin/api/2026-10/graphql.json';
const connector = connectorFor('shopify');
const CONFIG = { apiKey: 'key', apiSecret: 'secret' };
const live = () => ({
  accessToken: 'shpat_live',
  refreshToken: 'shprt_live',
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  refreshExpiresAt: '',
  scope: 'read_products',
});

const TENT = {
  id: 'gid://shopify/Product/1',
  handle: 'trail-tent',
  title: 'Trail Tent',
  descriptionHtml: '<p>Two-person <b>tent</b>.</p>',
  vendor: 'Acme',
  productType: 'Tents',
  onlineStoreUrl: null,
  media: { nodes: [{ image: { url: 'https://cdn.shopify.com/tent.jpg' } }, {}] },
  collections: { nodes: [{ title: 'Camping' }] },
  variants: {
    nodes: [
      {
        id: 'gid://shopify/ProductVariant/11',
        title: 'Green',
        sku: 'TT-G',
        barcode: '0123456789012',
        price: '199.00',
        compareAtPrice: '249.00',
        availableForSale: true,
        selectedOptions: [{ name: 'Color', value: 'Green' }],
      },
      {
        id: 'gid://shopify/ProductVariant/12',
        title: 'Orange',
        sku: 'TT-O',
        barcode: null,
        price: '199.00',
        compareAtPrice: null,
        availableForSale: false,
        selectedOptions: [{ name: 'Color', value: 'Orange' }],
      },
    ],
  },
};
const MUG = {
  id: 'gid://shopify/Product/2',
  handle: 'camp-mug',
  title: 'Camp Mug',
  descriptionHtml: '',
  vendor: 'Acme',
  productType: '',
  onlineStoreUrl: 'https://acmeoutdoor.com/products/camp-mug',
  media: { nodes: [] },
  collections: { nodes: [] },
  variants: {
    nodes: [
      {
        id: 'gid://shopify/ProductVariant/21',
        title: 'Default Title',
        sku: '',
        barcode: '',
        price: '12.5',
        compareAtPrice: null,
        availableForSale: true,
        selectedOptions: [{ name: 'Title', value: 'Default Title' }],
      },
    ],
  },
};

let api;
beforeEach(() => {
  process.env.CONNECTOR_CREDENTIALS_KEY ??= randomBytes(32).toString('base64');
  Object.assign(process.env, {
    SHOPIFY_API_KEY: 'key',
    SHOPIFY_API_SECRET: 'secret',
    PUBLIC_SERVER_URL: 'https://api.example.com',
    PUBLIC_APP_URL: 'https://app.example.com',
  });
});
afterEach(async () => {
  await api?.close();
  api = null;
  for (const name of ['SHOPIFY_API_KEY', 'SHOPIFY_API_SECRET', 'PUBLIC_SERVER_URL']) {
    delete process.env[name];
  }
});

/** The fake shop: GraphQL by the query sent, the token endpoint, the bulk file. */
async function fakeShop({ count = 2, pages = [[TENT], [MUG]], bulk, onToken } = {}) {
  const tokens = [];
  api = await startFakeApi({
    [`POST ${GRAPHQL}`]: (req) => {
      tokens.push(req.headers['x-shopify-access-token']);
      const { query, variables } = req.body;
      if (query === SHOP_QUERY) {
        return {
          json: {
            data: {
              shop: { currencyCode: 'USD', primaryDomain: { url: 'https://acmeoutdoor.com' } },
              productsCount: { count },
            },
          },
        };
      }
      if (query === PAGE_QUERY) {
        const index = variables.cursor ? Number(variables.cursor) : 0;
        return {
          json: {
            data: {
              products: {
                pageInfo: { hasNextPage: index + 1 < pages.length, endCursor: String(index + 1) },
                nodes: pages[index],
              },
            },
          },
        };
      }
      return bulk(req.body);
    },
    'POST /admin/oauth/access_token': (req) => onToken(req),
    'GET /exports/catalog.jsonl': () => ({ text: bulkFile() }),
  });
  const seen = [];
  const request = (url, options) => {
    const parsed = new URL(url);
    seen.push({ host: parsed.host, token: options?.headers?.['X-Shopify-Access-Token'] });
    return api.request(api.origin + parsed.pathname, options);
  };
  return { request, tokens, seen };
}

function bulkFile() {
  const lines = [];
  for (const p of [TENT, MUG]) {
    const { media, collections, variants, ...product } = p;
    lines.push(product);
    for (const m of media.nodes) if (m.image) lines.push({ ...m, __parentId: p.id });
    for (const [i, c] of collections.nodes.entries()) {
      lines.push({ id: `gid://shopify/Collection/${i + 9}`, ...c, __parentId: p.id });
    }
    for (const v of variants.nodes) lines.push({ ...v, __parentId: p.id });
  }
  return lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
}

describe('the Shopify connector', () => {
  it('isn’t among the stores connected with typed fields, and refuses a typed connect', async () => {
    expect(storeConnectors().find((c) => c.kind === 'shopify')).toBeUndefined();
    expect(connector.oauth).toBe(true);
    await expect(connector.connect({})).rejects.toThrow('Continue to Shopify');
  });

  it('reads a small store page by page into variants grouped by product', async () => {
    const { request, tokens, seen } = await fakeShop();
    const result = await runSync(connector, { account: SHOP }, { credentials: live(), request });
    expect(result.outcome).toMatchObject({
      status: 'ok',
      counts: { format: 'shopify', items: 3, skipped: 0 },
    });
    expect(result.products).toHaveLength(2);
    expect(result.variants).toHaveLength(3);
    expect(new Set(tokens)).toEqual(new Set(['shpat_live']));
    expect(seen.every((s) => s.host === SHOP)).toBe(true);
  });

  it('maps a variant: sale price from compare-at, stock, options, link and collections', async () => {
    const items = [];
    const errors = [];
    const { request } = await fakeShop({ pages: [[TENT, MUG]] });
    const parsed = await connector.readCatalog(
      { account: SHOP },
      { request, credentials: live(), config: CONFIG },
    );
    items.push(...parsed.items);
    errors.push(...parsed.errors);
    expect(errors).toEqual([]);
    const [green, orange, mug] = items;
    expect(green).toMatchObject({
      id: '11',
      itemGroupId: '1',
      title: 'Trail Tent - Green',
      description: 'Two-person tent.',
      link: 'https://acmeoutdoor.com/products/trail-tent',
      price: { amount: 249, currency: 'USD' },
      salePrice: { amount: 199, currency: 'USD' },
      sku: 'TT-G',
      gtin: '0123456789012',
      brand: 'Acme',
      color: 'Green',
      availability: 'in_stock',
      imageLink: 'https://cdn.shopify.com/tent.jpg',
      productTypes: ['Camping', 'Tents'],
    });
    expect(orange).toMatchObject({ availability: 'out_of_stock', salePrice: null });
    expect(mug).toMatchObject({
      title: 'Camp Mug',
      link: 'https://acmeoutdoor.com/products/camp-mug',
      price: { amount: 12.5, currency: 'USD' },
    });
  });

  it('refreshes a grant about to end, keeps the new pair, and reads with it', async () => {
    const forms = [];
    const { request, tokens } = await fakeShop({
      onToken: (req) => {
        forms.push(req.body);
        return {
          json: {
            access_token: 'shpat_new',
            refresh_token: 'shprt_new',
            expires_in: 3600,
            refresh_token_expires_in: 7776000,
            scope: 'read_products',
          },
        };
      },
    });
    const ending = { ...live(), expiresAt: new Date(Date.now() + 60_000).toISOString() };
    const result = await runSync(connector, { account: SHOP }, { credentials: ending, request });
    expect(result.outcome.status).toBe('ok');
    expect(forms).toEqual([
      'client_id=key&client_secret=secret&grant_type=refresh_token&refresh_token=shprt_live',
    ]);
    expect(new Set(tokens)).toEqual(new Set(['shpat_new']));
    const row = result.fake.rows('catalog_sources')[0];
    expect(await readCredentials(row.id, { db: result.fake.db })).toMatchObject({
      accessToken: 'shpat_new',
      refreshToken: 'shprt_new',
    });
  });

  it('says to reconnect when Shopify refuses the grant', async () => {
    const { request } = await fakeShop({
      onToken: () => ({ status: 401, json: { error: 'invalid_grant' } }),
    });
    const expired = { ...live(), expiresAt: '' };
    const result = await runSync(connector, { account: SHOP }, { credentials: expired, request });
    expect(result.outcome).toEqual({
      status: 'auth_failed',
      error: 'Shopify refused Ansvisor’s access. Reconnect the store to read its products again.',
    });
  });

  it('reads a large store through a bulk operation, never sending the token to the file', async () => {
    const asked = [];
    let polls = 0;
    const { request, seen } = await fakeShop({
      count: BULK_FROM + 1,
      bulk: ({ query, variables }) => {
        asked.push(query.includes('mutation') ? 'start' : 'current');
        if (query.includes('mutation')) {
          expect(variables.query).toBe(BULK_QUERY);
          return {
            json: {
              data: {
                bulkOperationRunQuery: {
                  bulkOperation: { id: 'gid://shopify/BulkOperation/7', status: 'CREATED' },
                  userErrors: [],
                },
              },
            },
          };
        }
        polls++;
        const done = asked.includes('start') && polls > 2;
        return {
          json: {
            data: {
              currentBulkOperation: asked.includes('start')
                ? {
                    id: 'gid://shopify/BulkOperation/7',
                    status: done ? 'COMPLETED' : 'RUNNING',
                    url: done ? 'https://storage.example.com/exports/catalog.jsonl?sig=x' : null,
                    query: BULK_QUERY,
                  }
                : null,
            },
          },
        };
      },
    });
    const parsed = await connector.readCatalog(
      { account: SHOP },
      { request, credentials: live(), config: CONFIG, sleep: async () => {} },
    );
    expect(asked).toEqual(['current', 'start', 'current', 'current']);
    expect(parsed.items.map((i) => i.id)).toEqual(['11', '12', '21']);
    expect(parsed.items[0].productTypes).toEqual(['Camping', 'Tents']);
    const file = seen.find((s) => s.host === 'storage.example.com');
    expect(file).toEqual({ host: 'storage.example.com', token: undefined });
  });

  it('waits for the export a read before it started, instead of starting another', async () => {
    const asked = [];
    const { request } = await fakeShop({
      count: BULK_FROM + 1,
      bulk: ({ query }) => {
        asked.push(query.includes('mutation') ? 'start' : 'current');
        const done = asked.length > 1;
        return {
          json: {
            data: {
              currentBulkOperation: {
                id: 'gid://shopify/BulkOperation/6',
                status: done ? 'COMPLETED' : 'RUNNING',
                url: done ? 'https://storage.example.com/exports/catalog.jsonl' : null,
                query: BULK_QUERY,
              },
            },
          },
        };
      },
    });
    const parsed = await connector.readCatalog(
      { account: SHOP },
      { request, credentials: live(), config: CONFIG, sleep: async () => {} },
    );
    expect(asked).toEqual(['current', 'current']);
    expect(parsed.items).toHaveLength(3);
  });

  it('stops waiting after a while, so the next sync picks the export up', async () => {
    let clock = 0;
    const { request } = await fakeShop({
      count: BULK_FROM + 1,
      bulk: () => ({
        json: {
          data: {
            currentBulkOperation: {
              id: 'gid://shopify/BulkOperation/6',
              status: 'RUNNING',
              query: BULK_QUERY,
            },
          },
        },
      }),
    });
    await expect(
      connector.readCatalog(
        { account: SHOP },
        {
          request,
          credentials: live(),
          config: CONFIG,
          now: () => clock,
          sleep: async (ms) => {
            clock += ms;
          },
        },
      ),
    ).rejects.toThrow('The next sync picks it up');
  });
});

describe('productsFromJsonl', () => {
  it('joins each line to its product, and refuses a broken file', () => {
    const [tent] = productsFromJsonl(bulkFile());
    expect(tent).toMatchObject({
      id: TENT.id,
      images: ['https://cdn.shopify.com/tent.jpg'],
      collections: ['Camping'],
    });
    expect(tent.variants).toHaveLength(2);
    expect(() => productsFromJsonl('{"id":')).toThrow('couldn’t be read');
  });
});

describe('removing a Shopify store', () => {
  it('gives the grant back to Shopify, which removes the app', async () => {
    const calls = [];
    const request = async (url, options) => {
      calls.push({ url, method: options.method, token: options.headers['X-Shopify-Access-Token'] });
      return { status: 200, data: {} };
    };
    await connector.disconnect({ account: SHOP }, { request, credentials: live(), config: CONFIG });
    expect(calls).toEqual([
      {
        url: `https://${SHOP}/admin/api_permissions/current.json`,
        method: 'DELETE',
        token: 'shpat_live',
      },
    ]);
  });

  it('says the app was removed, and stays so, when a read finds no grant', async () => {
    const result = await runSync(connector, { account: SHOP }, { request: async () => {} });
    expect(result.outcome).toEqual({
      status: 'disconnected',
      error:
        'The Ansvisor app was removed from this Shopify store. Connect it again to read its products.',
    });
  });
});
