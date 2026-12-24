import { describe, expect, it } from 'vitest';
import { normalizeShop } from './shop.js';
import { shopifyAllowedFor, shopifyConfig } from './config.js';

describe('normalizeShop', () => {
  it.each([
    ['acme-outdoor', 'acme-outdoor.myshopify.com'],
    ['  Acme-Outdoor.myshopify.com ', 'acme-outdoor.myshopify.com'],
    ['https://acme-outdoor.myshopify.com/admin/products', 'acme-outdoor.myshopify.com'],
    ['admin.shopify.com/store/acme-outdoor/products', 'acme-outdoor.myshopify.com'],
    ['https://admin.shopify.com/store/acme-outdoor', 'acme-outdoor.myshopify.com'],
  ])('reads %s as the shop', (input, shop) => {
    expect(normalizeShop(input)).toBe(shop);
  });

  it.each([
    [''],
    ['acmeoutdoor.com'],
    ['acme.myshopify.com.evil.com'],
    ['-acme.myshopify.com'],
    ['acme_outdoor'],
    [null],
    [42],
  ])('refuses %s', (input) => {
    expect(normalizeShop(input)).toBeNull();
  });
});

describe('shopifyConfig', () => {
  const env = {
    SHOPIFY_API_KEY: 'key',
    SHOPIFY_API_SECRET: 'secret',
    PUBLIC_SERVER_URL: 'https://api.example.com/',
    PUBLIC_APP_URL: 'https://app.example.com',
    CONNECTOR_CREDENTIALS_KEY: Buffer.alloc(32, 1).toString('base64'),
  };

  it('is the setup when every part is there', () => {
    expect(shopifyConfig(env)).toEqual({
      apiKey: 'key',
      apiSecret: 'secret',
      serverUrl: 'https://api.example.com',
      appUrl: 'https://app.example.com',
      allowedOrgs: [],
    });
  });

  it('is off without a part, or with an http server address', () => {
    expect(shopifyConfig({ ...env, SHOPIFY_API_SECRET: '' })).toBeNull();
    expect(shopifyConfig({ ...env, CONNECTOR_CREDENTIALS_KEY: '' })).toBeNull();
    expect(shopifyConfig({ ...env, PUBLIC_SERVER_URL: 'http://api.example.com' })).toBeNull();
  });

  it('keeps the store to the listed workspaces until the listing is approved', () => {
    const config = shopifyConfig({ ...env, SHOPIFY_ALLOWED_ORGS: 'o1, o2' });
    expect(shopifyAllowedFor(config, 'o1')).toBe(true);
    expect(shopifyAllowedFor(config, 'o3')).toBe(false);
    expect(shopifyAllowedFor(shopifyConfig(env), 'o3')).toBe(true);
    expect(shopifyAllowedFor(null, 'o1')).toBe(false);
  });
});
