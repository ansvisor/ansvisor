import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { fakeDb } = await import('../catalog/__fixtures__/fake-db.js');
const { sourceKey } = await import('../catalog/sources.js');
const { PlanLimitError } = await import('../plan-guard.js');
const { READINESS_POINTS, productReadiness, readProductReadiness, shopifyProductId } =
  await import('./readiness.js');

/**
 * A product's AI shopping readiness in the Shopify admin (#3812): the
 * Products table's feed checks, the page's structured data from its latest
 * audit and its AI shopping cards. A check that can't be made is left out
 * of the score. Every read stays within the brand the shop is connected to.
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

const READY = {
  title: 'Trail runner',
  description: `Trail running shoe with a grippy sole. ${'word '.repeat(30)}`,
  productType: 'Trail running shoe',
  category: 'Shoes',
  brand: 'Acme',
  image: 'https://cdn.example.com/a.jpg',
  price: 120,
  inStock: true,
  hasGtin: true,
};
const SHOWN = {
  shown: 3,
  platforms: ['chatgpt-shopping'],
  lastSeenAt: NOW.toISOString(),
  tracked: true,
};
const statusOf = (result, key) => result.checks.find((check) => check.key === key);

describe('productReadiness', () => {
  it('scores 100 when every check passes', () => {
    const result = productReadiness(READY, {
      structuredData: { status: 'pass' },
      cards: SHOWN,
    });
    expect(result.score).toBe(100);
    expect(result.checks.every((check) => check.status === 'pass')).toBe(true);
    expect(statusOf(result, 'aiCards').detail).toMatchObject({ shown: 3 });
  });

  it('names each missing check with what it costs', () => {
    const result = productReadiness(
      { ...READY, hasGtin: false, image: null },
      { structuredData: { status: 'pass' }, cards: SHOWN },
    );
    const total = Object.values(READINESS_POINTS).reduce((a, b) => a + b, 0);
    expect(statusOf(result, 'gtin')).toMatchObject({
      status: 'missing',
      points: Math.round((100 * 20) / total),
    });
    expect(statusOf(result, 'image').status).toBe('missing');
    expect(result.score).toBe(Math.round((100 * (total - 35)) / total));
  });

  it('leaves out of the score the checks it can’t make', () => {
    const result = productReadiness(
      { ...READY, productType: null, category: null, hasGtin: false },
      {
        structuredData: null,
        cards: { shown: 0, platforms: [], lastSeenAt: null, tracked: false },
      },
    );
    for (const key of ['typeFirst', 'structuredData', 'aiCards']) {
      expect(statusOf(result, key)).toMatchObject({ status: 'unknown', points: 0 });
    }
    // Checked: 100 + 0 + 0 less the type check's 10 = 90; missing GTIN (20) and category (10).
    expect(result.score).toBe(Math.round((100 * 60) / 90));
  });

  it('says which Product fields the page lacks, or that it has no Product schema', () => {
    const lacking = productReadiness(READY, {
      structuredData: { status: 'warn', evidence: { missing: ['identifier', 'brand'] } },
      cards: SHOWN,
    });
    expect(statusOf(lacking, 'structuredData')).toMatchObject({
      status: 'missing',
      detail: { fields: ['identifier', 'brand'], noSchema: false },
    });
    const none = productReadiness(READY, { structuredData: { status: 'na' }, cards: SHOWN });
    expect(statusOf(none, 'structuredData').detail).toEqual({ fields: [], noSchema: true });
  });

  it('counts the cards missing only when the brand tracks shopping answers', () => {
    const result = productReadiness(READY, {
      structuredData: { status: 'pass' },
      cards: { shown: 0, platforms: [], lastSeenAt: null, tracked: true },
    });
    expect(statusOf(result, 'aiCards').status).toBe('missing');
  });
});

describe('shopifyProductId', () => {
  it('reads a GID or a number, nothing else', () => {
    expect(shopifyProductId('gid://shopify/Product/123')).toBe('123');
    expect(shopifyProductId('123')).toBe('123');
    expect(shopifyProductId('gid://shopify/ProductVariant/1')).toBeNull();
    expect(shopifyProductId('1 or 1=1')).toBeNull();
  });
});

function store({ organizationId = 'o1', uninstalled = false } = {}) {
  const fake = fakeDb();
  fake.rows('shopify_installs').push({
    id: 'i1',
    shop: SHOP,
    source_id: 's1',
    uninstalled_at: uninstalled ? NOW.toISOString() : null,
  });
  fake.rows('catalog_sources').push({ id: 's1', brand_id: 'b1', kind: 'shopify' });
  fake
    .rows('brands')
    .push({ id: 'b1', organization_id: organizationId }, { id: 'b2', organization_id: 'o2' });
  const product = (id, brandId, source, externalId) => ({
    id,
    brand_id: brandId,
    source,
    external_id: externalId,
    title: 'Trail runner',
    url: 'https://www.acme.example/products/trail-runner?variant=1',
    product_type: 'Trail running shoe',
    product_brand: 'Acme',
    description: READY.description,
    removed_at: null,
  });
  fake.rows('catalog_products').push(
    product('p1', 'b1', sourceKey('s1'), '123'),
    // Another workspace's brand with the same Shopify product number.
    product('p2', 'b2', sourceKey('s9'), '456'),
  );
  fake.rows('catalog_variants').push({
    brand_id: 'b1',
    product_id: 'p1',
    gtin: null,
    price: 120,
    sale_price: null,
    availability: 'in_stock',
    removed_at: null,
  });
  fake
    .rows('catalog_images')
    .push({ brand_id: 'b1', product_id: 'p1', url: 'https://c/a.jpg', position: 0 });
  fake.rows('catalog_product_categories').push({
    brand_id: 'b1',
    product_id: 'p1',
    category_id: 'c1',
    category: { name: 'Shoes' },
  });
  return fake;
}

const read = (fake, productId = '123', options = {}) =>
  readProductReadiness(
    { shop: SHOP, productId },
    { config: CONFIG, db: fake.db, now: NOW, planOf: WITH_SHOPPING, ...options },
  );

describe('readProductReadiness', () => {
  it('reads the product’s checks, its page’s audit and its cards', async () => {
    const fake = store();
    fake.rows('site_audits').push(
      {
        id: 'a-old',
        brand_id: 'b1',
        page_key: 'acme.example/products/trail-runner',
        status: 'completed',
        completed_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'a-new',
        brand_id: 'b1',
        page_key: 'acme.example/products/trail-runner',
        status: 'completed',
        completed_at: '2026-12-20T00:00:00Z',
      },
    );
    fake.rows('audit_signal_results').push(
      { audit_id: 'a-old', signal_key: 'product-structured-data', status: 'pass' },
      {
        audit_id: 'a-new',
        signal_key: 'product-structured-data',
        status: 'warn',
        evidence: { missing: ['identifier'] },
      },
    );
    fake.rows('prompt_result_shopping_cards').push(
      {
        id: 'c1',
        brand_id: 'b1',
        catalog_product_id: 'p1',
        platform: 'chatgpt-shopping',
        created_at: '2026-12-24T03:00:00Z',
      },
      {
        id: 'c2',
        brand_id: 'b1',
        catalog_product_id: 'p1',
        platform: 'google-aimode',
        created_at: '2026-12-23T03:00:00Z',
      },
      // Older than the window.
      {
        id: 'c3',
        brand_id: 'b1',
        catalog_product_id: 'p1',
        platform: 'gemini-web',
        created_at: '2026-10-01T03:00:00Z',
      },
    );
    const result = await read(fake);
    expect(result.status).toBe('ok');
    expect(result.product).toEqual({
      title: 'Trail runner',
      ansvisorUrl: 'https://app.example.com/dashboard/shopping/products/p1',
    });
    expect(statusOf(result, 'gtin').status).toBe('missing');
    expect(statusOf(result, 'category').status).toBe('pass');
    expect(statusOf(result, 'structuredData').detail.fields).toEqual(['identifier']);
    expect(statusOf(result, 'aiCards').detail).toEqual({
      shown: 2,
      platforms: ['chatgpt-shopping', 'google-aimode'],
      lastSeenAt: '2026-12-24T03:00:00Z',
    });
  });

  it('finds only the connected brand’s products', async () => {
    expect(await read(store(), '456')).toEqual({ status: 'not_found' });
  });

  it('says not connected for a removed app, an unknown shop or a workspace not allowed', async () => {
    expect(await read(store({ uninstalled: true }))).toEqual({ status: 'not_connected' });
    expect(await read(fakeDb())).toEqual({ status: 'not_connected' });
    expect(
      await read(store(), '123', { config: { ...CONFIG, allowedOrgs: ['someone-else'] } }),
    ).toEqual({ status: 'not_connected' });
  });

  it('says no plan without Product Visibility or a subscription', async () => {
    expect(
      await read(store(), '123', { planOf: async () => ({ limits: { features: [] } }) }),
    ).toEqual({ status: 'no_plan' });
    expect(
      await read(store(), '123', {
        planOf: async () => {
          throw new PlanLimitError('no subscription', 402);
        },
      }),
    ).toEqual({ status: 'no_plan' });
  });
});
