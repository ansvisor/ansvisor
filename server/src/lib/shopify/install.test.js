import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
process.env.CONNECTOR_CREDENTIALS_KEY ??= randomBytes(32).toString('base64');

const { fakeDb } = await import('../catalog/__fixtures__/fake-db.js');
const { readCredentials, saveCredentials } = await import('../catalog/credentials.js');
const { signedMessage } = await import('./hmac.js');
const {
  CLAIM_TTL_MS,
  claimInstall,
  completeInstall,
  installCookie,
  matchesInstallCookie,
  readClaim,
  startInstall,
} = await import('./install.js');

/**
 * The app installed from Shopify (#1266): a store no brand has is held for
 * a one-time claim link, sealed; a store a brand has gets its grant back.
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
const GRANT = {
  access_token: 'shpat_x',
  refresh_token: 'shprt_x',
  expires_in: 3600,
  refresh_token_expires_in: 7776000,
  scope: 'read_products',
};
const request = vi.fn(async () => ({ status: 200, data: GRANT }));

function signed(query) {
  const full = { shop: SHOP, ...query, timestamp: String(NOW.getTime() / 1000) };
  return {
    ...full,
    hmac: createHmac('sha256', CONFIG.apiSecret).update(signedMessage(full)).digest('hex'),
  };
}

const install = (fake, query = { code: 'c', state: 'n' }) =>
  completeInstall(signed(query), { config: CONFIG, db: fake.db, request, now: NOW });

describe('startInstall', () => {
  it('sends a store no brand has to Shopify with a fresh nonce', async () => {
    const fake = fakeDb();
    const started = await startInstall(signed({ host: 'x' }), {
      config: CONFIG,
      db: fake.db,
      now: NOW,
    });
    const url = new URL(started.url);
    expect(url.searchParams.get('state')).toBe(started.nonce);
    expect(url.searchParams.get('scope')).toBe('read_products');
    expect(url.searchParams.get('redirect_uri')).toBe('https://api.example.com/shopify/callback');
  });

  it('opens Ansvisor for a store a brand has, and refuses an unsigned request', async () => {
    const fake = fakeDb();
    fake.rows('catalog_sources').push({ id: 's1', brand_id: 'b1', kind: 'shopify', account: SHOP });
    await fake.db.from('shopify_installs').upsert({ shop: SHOP, source_id: 's1' });
    await saveCredentials('s1', { accessToken: 'a' }, { db: fake.db });
    expect(await startInstall(signed({}), { config: CONFIG, db: fake.db, now: NOW })).toEqual({
      connectedTo: 'b1',
    });
    await expect(
      startInstall({ shop: SHOP, hmac: 'x' }, { config: CONFIG, db: fake.db, now: NOW }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('matchesInstallCookie', () => {
  it('matches only this browser’s nonce for this shop', () => {
    const cookie = installCookie('nonce', SHOP);
    expect(matchesInstallCookie(cookie, 'nonce', SHOP)).toBe(true);
    expect(matchesInstallCookie(cookie, 'other', SHOP)).toBe(false);
    expect(matchesInstallCookie(cookie, 'nonce', 'other.myshopify.com')).toBe(false);
    expect(matchesInstallCookie(null, 'nonce', SHOP)).toBe(false);
  });
});

describe('an install held for a claim link', () => {
  it('seals the grant and returns a one-time link that connects it once', async () => {
    const fake = fakeDb();
    const { claim } = await install(fake);
    const [row] = fake.rows('shopify_installs');
    expect(row.secret).not.toContain('shpat_x');
    expect(row.claim_hash).not.toBe(claim);
    expect(row.claim_expires_at).toBe(new Date(NOW.getTime() + CLAIM_TTL_MS).toISOString());
    const details = vi.fn(async (url, options) => {
      expect(url).toBe(`https://${SHOP}/admin/api/2026-10/graphql.json`);
      expect(options.headers['X-Shopify-Access-Token']).toBe('shpat_x');
      return {
        status: 200,
        data: {
          data: { shop: { name: 'Acme Outdoor', primaryDomain: { url: 'https://acme.com' } } },
        },
      };
    });
    expect(await readClaim(claim, { db: fake.db, now: NOW, request: details })).toEqual({
      shop: SHOP,
      name: 'Acme Outdoor',
      domain: 'acme.com',
    });
    const down = vi.fn(async () => {
      throw new Error('unreachable');
    });
    expect(await readClaim(claim, { db: fake.db, now: NOW, request: down })).toEqual({
      shop: SHOP,
      name: null,
      domain: null,
    });

    const source = await claimInstall(
      { claim, brandId: 'b1', userId: 'u1' },
      { db: fake.db, now: NOW },
    );
    expect(source).toMatchObject({ brand_id: 'b1', kind: 'shopify', account: SHOP });
    expect(await readCredentials(source.id, { db: fake.db })).toMatchObject({
      accessToken: 'shpat_x',
    });
    expect(fake.rows('shopify_installs')[0]).toMatchObject({
      source_id: source.id,
      secret: null,
      claim_hash: null,
    });
    await expect(
      claimInstall({ claim, brandId: 'b2', userId: 'u1' }, { db: fake.db, now: NOW }),
    ).rejects.toMatchObject({ code: 'expired' });
  });

  it('expires after 30 minutes', async () => {
    const fake = fakeDb();
    const { claim } = await install(fake);
    const later = new Date(NOW.getTime() + CLAIM_TTL_MS + 1);
    await expect(readClaim(claim, { db: fake.db, now: later })).rejects.toMatchObject({
      code: 'expired',
      status: 410,
    });
    await expect(
      claimInstall({ claim, brandId: 'b1', userId: 'u1' }, { db: fake.db, now: later }),
    ).rejects.toMatchObject({ code: 'expired' });
  });

  it('gives a store a brand has its grant back instead', async () => {
    const fake = fakeDb();
    fake.rows('catalog_sources').push({
      id: 's1',
      brand_id: 'b1',
      kind: 'shopify',
      account: SHOP,
      last_status: 'disconnected',
    });
    await fake.db.from('shopify_installs').upsert({ shop: SHOP, source_id: 's1' });
    const done = await install(fake);
    expect(done.brandId).toBe('b1');
    expect(await readCredentials('s1', { db: fake.db })).toMatchObject({ accessToken: 'shpat_x' });
    expect(fake.rows('catalog_sources')[0].last_status).toBeNull();
  });

  it('refuses a forged callback, and other scopes', async () => {
    const fake = fakeDb();
    await expect(
      completeInstall(
        { ...signed({ code: 'c', state: 'n' }), code: 'x' },
        { config: CONFIG, db: fake.db, request, now: NOW },
      ),
    ).rejects.toMatchObject({ code: 'invalid' });
    const wide = vi.fn(async () => ({
      status: 200,
      data: { ...GRANT, scope: 'read_products,read_customers' },
    }));
    await expect(
      completeInstall(signed({ code: 'c', state: 'n' }), {
        config: CONFIG,
        db: fake.db,
        request: wide,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: 'scopes' });
    expect(fake.rows('shopify_installs')).toHaveLength(0);
  });
});
