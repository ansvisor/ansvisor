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
const logStore = vi.hoisted(() => vi.fn());
vi.mock('../lib/activity-log.js', () => ({ logStore }));
vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('../lib/shopify/config.js', async (importOriginal) => ({
  ...(await importOriginal()),
  shopifyConfig: () => setup,
}));
const handleWebhook = vi.fn();
const startInstall = vi.fn();
const completeInstall = vi.fn();
vi.mock('../lib/shopify/install.js', async () => {
  const real = await vi.importActual('../lib/shopify/install.js');
  return {
    INSTALL_COOKIE: real.INSTALL_COOKIE,
    INSTALL_COOKIE_MAX_AGE_S: real.INSTALL_COOKIE_MAX_AGE_S,
    installCookie: real.installCookie,
    matchesInstallCookie: real.matchesInstallCookie,
    startInstall: (...a) => startInstall(...a),
    completeInstall: (...a) => completeInstall(...a),
  };
});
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
  startInstall.mockReset();
  completeInstall.mockReset();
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
    completeConnect.mockResolvedValue({
      brandId: 'b1',
      source: SOURCE,
      organizationId: 'org-1',
      userId: 'u1',
    });
    const res = await back();
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(
      'https://app.example.com/dashboard/settings/integrations?integration=shopify&shopify=connected&brand=b1',
    );
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(completeConnect.mock.calls[0][0]).toMatchObject({ code: 'secret-code', state: 's' });
    await vi.waitFor(() => expect(matchBrandLater).toHaveBeenCalledWith('b1'));
    expect(syncSource).toHaveBeenCalledWith(SOURCE);
    // In the activity log, by whoever started it (#3891).
    expect(logStore).toHaveBeenCalledWith(SOURCE, {
      orgId: 'org-1',
      actorId: 'u1',
      change: 'connected',
    });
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

describe('an install from Shopify', () => {
  const SHOP = 'acme.myshopify.com';

  it('sends a new store to Shopify with its nonce in a cookie for /shopify', async () => {
    startInstall.mockResolvedValue({
      url: 'https://acme.myshopify.com/admin/oauth/authorize?x',
      nonce: 'n1',
    });
    const res = await fetch(`${base}/install?shop=${SHOP}&hmac=h`, { redirect: 'manual' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://acme.myshopify.com/admin/oauth/authorize?x');
    const cookie = res.headers.get('set-cookie');
    expect(cookie).toContain(`shopify_install=${encodeURIComponent(`n1.${SHOP}`)}`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\/shopify/);
  });

  it('opens Ansvisor for a store a brand has', async () => {
    startInstall.mockResolvedValue({ connectedTo: 'b1' });
    const res = await fetch(`${base}/install?shop=${SHOP}&hmac=h`, { redirect: 'manual' });
    expect(res.headers.get('location')).toBe(
      'https://app.example.com/dashboard/settings/integrations?integration=shopify&shopify=opened&brand=b1',
    );
  });

  it('takes a callback with this browser’s nonce as an install, to its claim page', async () => {
    completeInstall.mockResolvedValue({ claim: 'claim-token' });
    const res = await fetch(`${base}/callback?shop=${SHOP}&code=c&state=n1&hmac=h`, {
      redirect: 'manual',
      headers: { cookie: `shopify_install=${encodeURIComponent(`n1.${SHOP}`)}` },
    });
    expect(res.headers.get('location')).toBe(
      'https://app.example.com/dashboard/shopify/connect?claim=claim-token',
    );
    expect(res.headers.get('set-cookie')).toMatch(/shopify_install=;/);
    expect(completeConnect).not.toHaveBeenCalled();
  });

  it('takes a callback whose nonce isn’t this browser’s as a connect started in Ansvisor', async () => {
    completeConnect.mockRejectedValue(new ShopifyConnectError(400, 'expired', 'Start again.'));
    await fetch(`${base}/callback?shop=${SHOP}&code=c&state=n1&hmac=h`, {
      redirect: 'manual',
      headers: { cookie: `shopify_install=${encodeURIComponent(`n2.${SHOP}`)}` },
    });
    expect(completeInstall).not.toHaveBeenCalled();
    expect(completeConnect).toHaveBeenCalled();
  });
});
