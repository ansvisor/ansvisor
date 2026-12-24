import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
process.env.CONNECTOR_CREDENTIALS_KEY ??= randomBytes(32).toString('base64');

const { fakeDb } = await import('../catalog/__fixtures__/fake-db.js');
const { readCredentials } = await import('../catalog/credentials.js');
const { signedMessage } = await import('./hmac.js');
const { hashToken } = await import('./oauth-state.js');
const { completeConnect, keepShopSource, landingUrl, startConnect } = await import('./connect.js');

/**
 * Connecting a Shopify store from Ansvisor (#1266): the approve address
 * carries a one-time state; the callback is checked (signature, state, shop,
 * role, scopes) before the grant is kept as the brand's one Shopify source.
 */

const CONFIG = {
  apiKey: 'key',
  apiSecret: 'secret',
  serverUrl: 'https://api.example.com',
  appUrl: 'https://app.example.com',
  allowedOrgs: [],
};
const SHOP = 'acme-outdoor.myshopify.com';
const NOW = new Date('2026-12-24T12:00:00Z');
const WHO = { brandId: 'b1', organizationId: 'o1', userId: 'u1' };
const GRANT = {
  access_token: 'shpat_x',
  refresh_token: 'shprt_x',
  expires_in: 3600,
  refresh_token_expires_in: 7776000,
  scope: 'read_products',
};

function signed(query) {
  const full = { ...query, timestamp: String(NOW.getTime() / 1000) };
  return {
    ...full,
    hmac: createHmac('sha256', CONFIG.apiSecret).update(signedMessage(full)).digest('hex'),
  };
}

async function started(fake, shop = SHOP) {
  const { url } = await startConnect({ ...WHO, shop }, { config: CONFIG, db: fake.db, now: NOW });
  return new URL(url).searchParams.get('state');
}

const okRequest = vi.fn(async () => ({ status: 200, data: GRANT }));
const allowed = async () => {};

describe('startConnect', () => {
  it('sends the person to the shop to approve read_products, with a one-time state', async () => {
    const fake = fakeDb();
    const { url, shop } = await startConnect(
      { ...WHO, shop: 'Acme-Outdoor' },
      { config: CONFIG, db: fake.db, now: NOW },
    );
    const parsed = new URL(url);
    expect(shop).toBe(SHOP);
    expect(parsed.origin + parsed.pathname).toBe(`https://${SHOP}/admin/oauth/authorize`);
    expect(Object.fromEntries(parsed.searchParams)).toMatchObject({
      client_id: 'key',
      scope: 'read_products',
      redirect_uri: 'https://api.example.com/shopify/callback',
    });
    const state = parsed.searchParams.get('state');
    expect(fake.rows('shopify_oauth_states')).toMatchObject([
      { state_hash: hashToken(state), brand_id: 'b1', user_id: 'u1', shop: SHOP },
    ]);
  });

  it('refuses without a setup, outside the allowed workspaces, or with no shop', async () => {
    const db = fakeDb().db;
    await expect(startConnect({ ...WHO, shop: SHOP }, { config: null, db })).rejects.toMatchObject({
      code: 'not_configured',
    });
    await expect(
      startConnect({ ...WHO, shop: SHOP }, { config: { ...CONFIG, allowedOrgs: ['o9'] }, db }),
    ).rejects.toMatchObject({ code: 'not_allowed' });
    await expect(
      startConnect({ ...WHO, shop: 'acme.com' }, { config: CONFIG, db }),
    ).rejects.toMatchObject({ code: 'invalid_shop', status: 400 });
  });

  it('refuses a shop another brand has', async () => {
    const fake = fakeDb();
    fake.rows('catalog_sources').push({ id: 's9', brand_id: 'b9', kind: 'shopify', account: SHOP });
    await fake.db.from('shopify_installs').upsert({ shop: SHOP, source_id: 's9' });
    await expect(
      startConnect({ ...WHO, shop: SHOP }, { config: CONFIG, db: fake.db }),
    ).rejects.toMatchObject({ code: 'shop_taken', status: 409 });
  });
});

describe('completeConnect', () => {
  it('keeps the grant as the brand’s Shopify source and records the install', async () => {
    const fake = fakeDb();
    const state = await started(fake);
    const { brandId, source } = await completeConnect(signed({ shop: SHOP, code: 'c', state }), {
      config: CONFIG,
      checkWriter: allowed,
      db: fake.db,
      request: okRequest,
      now: NOW,
    });
    expect(brandId).toBe('b1');
    expect(source).toMatchObject({ brand_id: 'b1', kind: 'shopify', account: SHOP });
    expect(await readCredentials(source.id, { db: fake.db })).toMatchObject({
      accessToken: 'shpat_x',
      refreshToken: 'shprt_x',
    });
    expect(fake.rows('shopify_installs')).toMatchObject([
      { shop: SHOP, source_id: source.id, scopes: 'read_products', secret: null },
    ]);
    // The state works once.
    await expect(
      completeConnect(signed({ shop: SHOP, code: 'c', state }), {
        config: CONFIG,
        checkWriter: allowed,
        db: fake.db,
        request: okRequest,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: 'expired' });
  });

  it('reconnects the same source instead of adding another', async () => {
    const fake = fakeDb();
    const first = await completeConnect(
      signed({ shop: SHOP, code: 'c', state: await started(fake) }),
      { config: CONFIG, checkWriter: allowed, db: fake.db, request: okRequest, now: NOW },
    );
    fake.rows('catalog_sources')[0].last_status = 'disconnected';
    const again = await completeConnect(
      signed({ shop: SHOP, code: 'c2', state: await started(fake) }),
      { config: CONFIG, checkWriter: allowed, db: fake.db, request: okRequest, now: NOW },
    );
    expect(again.source.id).toBe(first.source.id);
    expect(fake.rows('catalog_sources')).toHaveLength(1);
    expect(fake.rows('catalog_sources')[0].last_status).toBeNull();
  });

  it('refuses a forged signature before anything else', async () => {
    const fake = fakeDb();
    const state = await started(fake);
    const query = { ...signed({ shop: SHOP, code: 'c', state }), code: 'other' };
    await expect(
      completeConnect(query, { config: CONFIG, checkWriter: allowed, db: fake.db, now: NOW }),
    ).rejects.toMatchObject({ code: 'invalid' });
    expect(fake.rows('shopify_oauth_states')).toHaveLength(1);
  });

  it('refuses a state made for another shop', async () => {
    const fake = fakeDb();
    const state = await started(fake, 'other-shop');
    await expect(
      completeConnect(signed({ shop: SHOP, code: 'c', state }), {
        config: CONFIG,
        checkWriter: allowed,
        db: fake.db,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: 'expired' });
  });

  it('refuses a person no longer allowed, and keeps nothing', async () => {
    const fake = fakeDb();
    const state = await started(fake);
    const request = vi.fn();
    await expect(
      completeConnect(signed({ shop: SHOP, code: 'c', state }), {
        config: CONFIG,
        checkWriter: async () => {
          throw Object.assign(new Error('no'), { status: 403 });
        },
        db: fake.db,
        request,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(request).not.toHaveBeenCalled();
    expect(fake.rows('catalog_sources')).toHaveLength(0);
  });

  it('refuses a grant with other scopes than read_products', async () => {
    const fake = fakeDb();
    const state = await started(fake);
    const wide = vi.fn(async () => ({
      status: 200,
      data: { ...GRANT, scope: 'read_products,write_products' },
    }));
    await expect(
      completeConnect(signed({ shop: SHOP, code: 'c', state }), {
        config: CONFIG,
        checkWriter: allowed,
        db: fake.db,
        request: wide,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: 'scopes' });
    expect(fake.rows('catalog_sources')).toHaveLength(0);
  });
});

describe('keepShopSource', () => {
  it('never moves a shop from another brand', async () => {
    const fake = fakeDb();
    fake.rows('catalog_sources').push({ id: 's9', brand_id: 'b9', kind: 'shopify', account: SHOP });
    await fake.db.from('shopify_installs').upsert({ shop: SHOP, source_id: 's9' });
    await expect(
      keepShopSource(
        { brandId: 'b1', shop: SHOP, userId: 'u1', credentials: { accessToken: 'a' } },
        { db: fake.db },
      ),
    ).rejects.toMatchObject({ code: 'shop_taken' });
  });
});

describe('landingUrl', () => {
  it('opens the Shopify panel with how it went, and nothing of the grant', () => {
    expect(landingUrl(CONFIG, { result: 'connected', brandId: 'b1' })).toBe(
      'https://app.example.com/dashboard/settings/integrations?integration=shopify&shopify=connected&brand=b1',
    );
  });
});
