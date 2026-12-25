import { createHmac } from 'node:crypto';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The readiness block's API (#3812): Shopify's admin calls it from its own
 * origin with its session token. No token, or another app's, is refused;
 * the shop the token names is the only one read.
 */

let setup;
const readProductReadiness = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('../lib/shopify/config.js', async (importOriginal) => ({
  ...(await importOriginal()),
  shopifyConfig: () => setup,
}));
vi.mock('../lib/shopify/readiness.js', async () => {
  const real = await vi.importActual('../lib/shopify/readiness.js');
  return {
    shopifyProductId: real.shopifyProductId,
    readProductReadiness: (...a) => readProductReadiness(...a),
  };
});

const { default: router } = await import('./shopify-admin.js');

const SETUP = { apiKey: 'client-id', apiSecret: 'secret', appUrl: 'https://app.example.com' };
const SHOP = 'acme-outdoor.myshopify.com';

function token(secret = SETUP.apiSecret) {
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ dest: `https://${SHOP}`, aud: SETUP.apiKey, exp: now + 60, nbf: now - 1 });
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

let server;
let base;
beforeEach(async () => {
  setup = SETUP;
  readProductReadiness.mockReset().mockResolvedValue({ status: 'ok', score: 80, checks: [] });
  const app = express();
  app.use('/shopify/admin', router);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/shopify/admin`;
});
afterEach(() => server.close());

const get = (path, auth) =>
  fetch(`${base}${path}`, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });

describe('GET /shopify/admin/products/:id/readiness', () => {
  it('reads the product for the shop the token names', async () => {
    const res = await get('/products/gid%3A%2F%2Fshopify%2FProduct%2F123/readiness', token());
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toMatchObject({ status: 'ok', score: 80 });
    expect(readProductReadiness).toHaveBeenCalledWith(
      { shop: SHOP, productId: '123' },
      { config: SETUP },
    );
  });

  it('refuses a request without a valid token', async () => {
    expect((await get('/products/123/readiness')).status).toBe(401);
    expect((await get('/products/123/readiness', token('other'))).status).toBe(401);
    expect(readProductReadiness).not.toHaveBeenCalled();
  });

  it('refuses what isn’t a product', async () => {
    expect((await get('/products/abc/readiness', token())).status).toBe(400);
  });

  it('is off without the app’s setup', async () => {
    setup = null;
    expect((await get('/products/123/readiness', token())).status).toBe(404);
  });

  it('answers the preflight for any origin', async () => {
    const res = await fetch(`${base}/products/123/readiness`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://extensions.shopifycdn.com',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization',
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-headers')).toContain('Authorization');
  });
});
