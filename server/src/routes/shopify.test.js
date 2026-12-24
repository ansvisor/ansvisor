import { createHmac } from 'node:crypto';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Shopify app's callback (#1266): the person lands back on Settings ›
 * Integrations › Shopify, told how it went, and the store is read behind
 * the redirect. Nothing of the grant goes in the address.
 */

let setup;
const completeConnect = vi.fn();
const syncSource = vi.fn();
const matchBrandLater = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('../lib/shopify/config.js', () => ({
  shopifyConfig: () => setup,
  SHOP_DOMAIN: /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/,
}));
const handleWebhook = vi.fn();
vi.mock('../lib/shopify/webhooks.js', () => ({ handleWebhook: (...a) => handleWebhook(...a) }));
vi.mock('../lib/shopify/connect.js', async () => {
  const real = await vi.importActual('../lib/shopify/connect.js');
  return {
    ShopifyConnectError: real.ShopifyConnectError,
    landingUrl: real.landingUrl,
    completeConnect: (...args) => completeConnect(...args),
  };
});
vi.mock('../lib/catalog/sources.js', () => ({ syncSource: (...a) => syncSource(...a) }));
vi.mock('../lib/catalog/card-match.js', () => ({
  matchBrandLater: (...a) => matchBrandLater(...a),
}));
vi.mock('../middleware/rate-limiter.js', () => ({
  publicLimiter: (_q, _s, next) => next(),
  shopifyWebhookLimiter: (_q, _s, next) => next(),
}));
vi.mock('./catalog.js', () => ({ assertWriter: vi.fn() }));

const { default: router } = await import('./shopify.js');
const { ShopifyConnectError } = await import('../lib/shopify/connect.js');

const SETUP = { apiSecret: 'secret', appUrl: 'https://app.example.com' };
const SOURCE = { id: 's1', brand_id: 'b1' };
let server;
let base;
beforeEach(async () => {
  setup = SETUP;
  completeConnect.mockReset();
  handleWebhook.mockReset().mockResolvedValue({ status: 200 });
  syncSource.mockReset().mockResolvedValue({ status: 'ok' });
  matchBrandLater.mockReset();
  const app = express();
  app.use((req, _res, next) => {
    req.log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    next();
  });
  app.use('/shopify/webhooks', express.raw({ type: () => true }));
  app.use('/shopify', router);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/shopify`;
});
afterEach(() => server.close());

const back = (query = 'shop=acme.myshopify.com&code=secret-code&state=s&hmac=h') =>
  fetch(`${base}/callback?${query}`, { redirect: 'manual' });

describe('GET /shopify/callback', () => {
  it('keeps the store, reads it behind the redirect, and lands on its panel', async () => {
    completeConnect.mockResolvedValue({ brandId: 'b1', source: SOURCE });
    const res = await back();
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(
      'https://app.example.com/dashboard/settings/integrations?integration=shopify&shopify=connected&brand=b1',
    );
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(completeConnect.mock.calls[0][0]).toMatchObject({ code: 'secret-code', state: 's' });
    await vi.waitFor(() => expect(matchBrandLater).toHaveBeenCalledWith('b1'));
    expect(syncSource).toHaveBeenCalledWith(SOURCE);
  });

  it('lands with the refusal’s code, never the code Shopify sent', async () => {
    completeConnect.mockRejectedValue(new ShopifyConnectError(400, 'expired', 'Start again.'));
    const res = await back();
    expect(res.headers.get('location')).toBe(
      'https://app.example.com/dashboard/settings/integrations?integration=shopify&shopify=expired',
    );
    expect(syncSource).not.toHaveBeenCalled();

    completeConnect.mockRejectedValue(new Error('database down'));
    const failed = await back();
    expect(failed.headers.get('location')).toContain('shopify=failed');
    expect(failed.headers.get('location')).not.toContain('secret-code');
  });

  it('isn’t there where the server has no Shopify app', async () => {
    setup = null;
    expect((await back()).status).toBe(404);
    expect(completeConnect).not.toHaveBeenCalled();
  });
});

describe('POST /shopify/webhooks', () => {
  const BODY = JSON.stringify({ id: 1, title: 'Trail Tent' });
  const sign = (body, secret = SETUP.apiSecret) =>
    createHmac('sha256', secret).update(body).digest('base64');
  const send = (headers, body = BODY) =>
    fetch(`${base}/webhooks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Topic': 'products/update',
        'X-Shopify-Shop-Domain': 'acme-outdoor.myshopify.com',
        ...headers,
      },
      body,
    });

  it('hands a signed webhook to its handler', async () => {
    const res = await send({ 'X-Shopify-Hmac-Sha256': sign(BODY) });
    expect(res.status).toBe(200);
    expect(handleWebhook).toHaveBeenCalledWith({
      topic: 'products/update',
      shop: 'acme-outdoor.myshopify.com',
    });
  });

  it('answers 401 to a missing or wrong signature, and handles nothing', async () => {
    expect((await send({})).status).toBe(401);
    expect((await send({ 'X-Shopify-Hmac-Sha256': sign(BODY, 'other') })).status).toBe(401);
    // Signed over other bytes than those sent.
    expect((await send({ 'X-Shopify-Hmac-Sha256': sign(BODY) }, `${BODY} `)).status).toBe(401);
    expect(handleWebhook).not.toHaveBeenCalled();
  });

  it('refuses a shop that isn’t a myshopify one, and answers 500 for Shopify to send again', async () => {
    const signed = { 'X-Shopify-Hmac-Sha256': sign(BODY) };
    expect((await send({ ...signed, 'X-Shopify-Shop-Domain': 'acme.com' })).status).toBe(400);
    handleWebhook.mockRejectedValue(new Error('database down'));
    expect((await send(signed)).status).toBe(500);
  });
});
