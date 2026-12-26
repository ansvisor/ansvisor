import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/cms/brands/:brandId/bing-webmaster (#2381, 00694): members read a
 * brand's Bing Webmaster Tools; admins and managers save its API key (Bing
 * checks it first) and turn it off. The key never comes back.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const API_KEY = 'abcdef0123456789abcdef0123456789';
let role;
const assertBrandAccess = vi.fn();
const saveBingWebmaster = vi.fn();
const removeBingWebmaster = vi.fn();
const READ = { siteUrl: 'https://www.acme.example/', quota: { daily: 97, monthly: 2000 } };

const logIntegration = vi.hoisted(() => vi.fn());
vi.mock('../lib/activity-log.js', () => ({ logIntegration }));
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess: (...args) => assertBrandAccess(...args),
  assertRole: async (_userId, roles, message) => {
    if (!roles.includes(role))
      throw Object.assign(new Error(message), { status: 403, code: 'forbidden' });
    return role;
  },
}));
vi.mock('../lib/bing-webmaster.js', () => ({
  readBingWebmaster: async () => ({ ...READ }),
  saveBingWebmaster: (...args) => saveBingWebmaster(...args),
  removeBingWebmaster: (...args) => removeBingWebmaster(...args),
}));
vi.mock('../middleware/rate-limiter.js', () => ({ cmsLimiter: (_req, _res, next) => next() }));
vi.mock('./cms.js', () => ({
  brandOf: (req, res) => {
    if (!/^[0-9a-f-]{36}$/.test(req.params.brandId)) {
      res.status(400).json({ code: 'invalid' });
      return null;
    }
    return req.params.brandId;
  },
}));

const { default: router } = await import('./cms-bing-webmaster.js');

let server;
let base;
let logged;
beforeEach(async () => {
  role = 'manager';
  logged = [];
  logIntegration.mockReset();
  assertBrandAccess.mockReset().mockResolvedValue({ orgId: 'o1' });
  saveBingWebmaster.mockReset().mockResolvedValue({ ok: true });
  removeBingWebmaster.mockReset().mockResolvedValue(undefined);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: (...args) => logged.push(args), warn: vi.fn(), info: vi.fn() };
    next();
  });
  app.use('/api/cms', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/cms/brands/${BRAND}/bing-webmaster`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const call = (method, body) =>
  fetch(base, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

describe('a brand’s Bing Webmaster Tools', () => {
  it('is read by any member of the brand', async () => {
    role = 'analyst';
    const res = await call('GET');
    expect(res.status).toBe(200);
    expect((await res.json()).bing).toEqual(READ);
    expect(assertBrandAccess).toHaveBeenCalledWith(BRAND, 'u1');
  });

  it('saves a key for an admin or a manager, and never answers it back', async () => {
    const res = await call('PUT', { apiKey: ` ${API_KEY} ` });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(API_KEY);
    expect(saveBingWebmaster).toHaveBeenCalledWith(BRAND, API_KEY, { setBy: 'u1' });
    // In the activity log, without the key (#3891).
    expect(logIntegration).toHaveBeenCalledExactlyOnceWith({
      orgId: 'o1',
      brandId: BRAND,
      actorId: 'u1',
      provider: 'bing-webmaster',
      change: 'connected',
    });
  });

  it('logs nothing for a key Bing refused', async () => {
    saveBingWebmaster.mockResolvedValue({ ok: false, code: 'unreachable' });
    await call('PUT', { apiKey: API_KEY });
    expect(logIntegration).not.toHaveBeenCalled();
  });

  it('refuses a member who isn’t an admin or a manager', async () => {
    role = 'analyst';
    expect((await call('PUT', { apiKey: API_KEY })).status).toBe(403);
    expect((await call('DELETE')).status).toBe(403);
    expect(saveBingWebmaster).not.toHaveBeenCalled();
    expect(removeBingWebmaster).not.toHaveBeenCalled();
  });

  it('refuses what isn’t a key before asking Bing', async () => {
    const res = await call('PUT', { apiKey: 'not a key!' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('invalid_key');
    expect(saveBingWebmaster).not.toHaveBeenCalled();
  });

  it('says why Bing refused it', async () => {
    for (const [code, status] of [
      ['key', 422],
      ['site', 422],
      ['no_domain', 409],
      ['not_configured', 409],
      ['unreachable', 502],
    ]) {
      saveBingWebmaster.mockResolvedValueOnce({ ok: false, code });
      const res = await call('PUT', { apiKey: API_KEY });
      expect(res.status).toBe(status);
      expect((await res.json()).code).toBe(code);
    }
  });

  it('is turned off by an admin or a manager', async () => {
    const res = await call('DELETE');
    expect(res.status).toBe(200);
    expect(removeBingWebmaster).toHaveBeenCalledWith(BRAND);
  });

  it('answers a failure without its details', async () => {
    saveBingWebmaster.mockRejectedValueOnce(new Error(`boom ${API_KEY}`));
    const res = await call('PUT', { apiKey: API_KEY });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain(API_KEY);
    expect(JSON.stringify(logged)).not.toContain(API_KEY);
  });
});
