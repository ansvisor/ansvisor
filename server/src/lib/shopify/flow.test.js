import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
process.env.CONNECTOR_CREDENTIALS_KEY ??= randomBytes(32).toString('base64');

const { fakeDb } = await import('../catalog/__fixtures__/fake-db.js');
const { saveCredentials } = await import('../catalog/credentials.js');
const { sourceKey } = await import('../catalog/sources.js');
const { ConnectorHttpError } = await import('../../connectors/http.js');
const { DROP_TRIGGER_HANDLE, dropPayload, findDrops, sendShopDrops } = await import('./flow.js');

/**
 * Shopify Flow's "Product dropped from AI shopping cards" (#3812): a product
 * on a card in the last 7 days that every shelf it was on has since shown
 * without. Each drop is sent once; a failed send is tried again.
 */

const SHOP = 'acme-outdoor.myshopify.com';
const NOW = new Date('2026-12-25T12:00:00Z');
const CONFIG = {
  apiKey: 'k',
  apiSecret: 's',
  serverUrl: 'https://api.example.com',
  appUrl: 'https://app.example.com',
  allowedOrgs: [],
};
const WITH_SHOPPING = async () => ({ limits: { features: ['shopping_analytics'] } });

/** A run's cards: one per product listed, null for a rival's card. */
const run = (id, platform, at, products) =>
  products.map((productId, i) => ({
    id: `${id}-${i}`,
    prompt_result_id: id,
    catalog_product_id: productId,
    platform,
    created_at: at,
  }));

describe('findDrops', () => {
  const promptOf = new Map([
    ['r1', 'q1'],
    ['r2', 'q1'],
    ['r3', 'q2'],
    ['r4', 'q2'],
  ]);

  it('finds a product the latest run of its shelf showed without', () => {
    const cards = [
      ...run('r1', 'chatgpt-shopping', '2026-12-22T03:00:00Z', ['p1', null]),
      ...run('r2', 'chatgpt-shopping', '2026-12-24T03:00:00Z', [null, null]),
    ];
    expect(findDrops(cards, promptOf)).toEqual([
      { productId: 'p1', lastSeenAt: '2026-12-22T03:00:00Z', platforms: ['chatgpt-shopping'] },
    ]);
  });

  it('keeps a product still on one of its shelves', () => {
    const cards = [
      ...run('r1', 'chatgpt-shopping', '2026-12-22T03:00:00Z', ['p1']),
      ...run('r2', 'chatgpt-shopping', '2026-12-24T03:00:00Z', [null]),
      ...run('r3', 'chatgpt-shopping', '2026-12-22T03:00:00Z', [null]),
      ...run('r4', 'chatgpt-shopping', '2026-12-24T03:00:00Z', ['p1']),
    ];
    expect(findDrops(cards, promptOf)).toEqual([]);
  });

  it('keeps a product whose shelf has no run since', () => {
    const cards = run('r1', 'chatgpt-shopping', '2026-12-22T03:00:00Z', ['p1']);
    expect(findDrops(cards, promptOf)).toEqual([]);
  });

  it('tells shelves apart by platform', () => {
    const cards = [
      ...run('r1', 'chatgpt-shopping', '2026-12-22T03:00:00Z', ['p1']),
      // The same question on another platform, later, without it: not its shelf.
      ...run('r2', 'google-aimode', '2026-12-24T03:00:00Z', [null]),
    ];
    expect(findDrops(cards, promptOf)).toEqual([]);
  });
});

describe('dropPayload', () => {
  it('names the product for Flow and lists the platforms by name', () => {
    expect(
      dropPayload(
        { lastSeenAt: '2026-12-22T03:00:00Z', platforms: ['chatgpt-shopping', 'google-aimode'] },
        { id: 'p1', external_id: '123', title: 'Trail runner' },
        CONFIG,
      ),
    ).toEqual({
      product_id: 123,
      'Product title': 'Trail runner',
      'Last seen on AI shopping cards': '2026-12-22T03:00:00Z',
      'AI platforms': 'ChatGPT Shopping, Google AI Mode',
      'Ansvisor product URL': 'https://app.example.com/dashboard/shopping/products/p1',
    });
  });
});

async function connected() {
  const fake = fakeDb();
  fake
    .rows('shopify_installs')
    .push({ id: 'i1', shop: SHOP, source_id: 's1', uninstalled_at: null });
  fake.rows('catalog_sources').push({ id: 's1', brand_id: 'b1', kind: 'shopify' });
  fake.rows('brands').push({ id: 'b1', organization_id: 'o1' });
  fake.rows('catalog_products').push(
    {
      id: 'p1',
      brand_id: 'b1',
      source: sourceKey('s1'),
      external_id: '123',
      title: 'Trail runner',
      removed_at: null,
    },
    // Another source of the brand: a feed, not the store.
    {
      id: 'p2',
      brand_id: 'b1',
      source: sourceKey('s2'),
      external_id: 'SKU-9',
      title: 'Cap',
      removed_at: null,
    },
  );
  fake
    .rows('prompt_results')
    .push(
      { id: 'r1', brand_id: 'b1', prompt_id: 'q1' },
      { id: 'r2', brand_id: 'b1', prompt_id: 'q1' },
    );
  for (const card of [
    ...run('r1', 'chatgpt-shopping', '2026-12-22T03:00:00Z', ['p1', 'p2']),
    ...run('r2', 'chatgpt-shopping', '2026-12-24T03:00:00Z', [null]),
  ]) {
    fake.rows('prompt_result_shopping_cards').push({ ...card, brand_id: 'b1' });
  }
  await saveCredentials(
    's1',
    { accessToken: 'shpat_x', refreshToken: 'r', expiresAt: '2026-12-25T13:00:00Z' },
    { db: fake.db },
  );
  return fake;
}

function shopify({ fail = null } = {}) {
  const calls = [];
  const request = vi.fn(async (address, opts) => {
    calls.push({ address, opts });
    if (fail) throw fail;
    return { data: { data: { flowTriggerReceive: { userErrors: [] } } } };
  });
  return { request, calls };
}

const pass = (fake, request, now = NOW) =>
  sendShopDrops(
    { shop: SHOP },
    { config: CONFIG, db: fake.db, now, request, planOf: WITH_SHOPPING },
  );

describe('sendShopDrops', () => {
  it('sends the store’s drop once, with the shop’s token', async () => {
    const fake = await connected();
    const { request, calls } = shopify();
    expect(await pass(fake, request)).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].address).toBe(`https://${SHOP}/admin/api/2026-10/graphql.json`);
    expect(calls[0].opts.headers).toEqual({ 'X-Shopify-Access-Token': 'shpat_x' });
    expect(calls[0].opts.body.variables).toMatchObject({
      handle: DROP_TRIGGER_HANDLE,
      payload: { product_id: 123 },
    });
    expect(fake.rows('shopify_flow_drops')).toHaveLength(1);
    expect(fake.rows('shopify_flow_drops')[0].sent_at).toBeTruthy();
    // The next hour: the same drop isn't sent again.
    expect(await pass(fake, request, new Date('2026-12-25T13:00:00Z'))).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it('forgets a drop whose send failed, so the next pass tries again', async () => {
    const fake = await connected();
    const failing = shopify({ fail: new ConnectorHttpError('auth', 'refused') });
    expect(await pass(fake, failing.request)).toBe(0);
    expect(fake.rows('shopify_flow_drops')).toHaveLength(0);
    const { request } = shopify();
    expect(await pass(fake, request)).toBe(1);
  });

  it('sends nothing without Product Visibility in the plan', async () => {
    const fake = await connected();
    const { request } = shopify();
    expect(
      await sendShopDrops(
        { shop: SHOP },
        {
          config: CONFIG,
          db: fake.db,
          now: NOW,
          request,
          planOf: async () => ({ limits: { features: [] } }),
        },
      ),
    ).toBe(0);
    expect(request).not.toHaveBeenCalled();
  });

  it('sends nothing for a removed app', async () => {
    const fake = await connected();
    fake.rows('shopify_installs')[0].uninstalled_at = NOW.toISOString();
    const { request } = shopify();
    expect(await pass(fake, request)).toBe(0);
    expect(request).not.toHaveBeenCalled();
  });
});
