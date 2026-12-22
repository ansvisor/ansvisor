import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/ads/early-access: Contact us on the cloud's Ads page while Ads is
 * off. Logged once per person and e-mailed to the team; never self-hosted,
 * with Ads on or on the demo brand.
 */

const BRAND = '22222222-2222-2222-2222-222222222222';

const assertBrandAccess = vi.fn();
const requestEarlyAccess = vi.fn();
const logError = vi.fn();

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('../lib/access.js', () => ({
  assertBrandAccess: (...a) => assertBrandAccess(...a),
}));
vi.mock('../lib/ads/early-access.js', () => ({
  requestEarlyAccess: (...a) => requestEarlyAccess(...a),
}));

let server;
let baseUrl;

beforeAll(async () => {
  const { default: router } = await import('./ads-early-access.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1', email: 'person@example.com' };
    req.log = { error: logError, warn: vi.fn() };
    next();
  });
  app.use('/api/ads/early-access', router);
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/ads/early-access`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));
afterEach(() => vi.unstubAllEnvs());

beforeEach(() => {
  vi.stubEnv('IS_CLOUD', 'true');
  vi.stubEnv('ADS_ENABLED', '');
  assertBrandAccess
    .mockReset()
    .mockResolvedValue({ brand: { id: BRAND, name: 'Northwind', is_demo: false }, orgId: 'o1' });
  requestEarlyAccess.mockReset().mockResolvedValue({ logged: true });
  logError.mockReset();
});

const ask = (body = { brandId: BRAND }) =>
  fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('POST /api/ads/early-access', () => {
  it('logs the first request and tells the team, with the brand and the person', async () => {
    const res = await ask();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ logged: true });
    expect(assertBrandAccess).toHaveBeenCalledWith(BRAND, 'u1', { columns: 'name' });
    expect(requestEarlyAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 'o1',
        brand: expect.objectContaining({ id: BRAND }),
        user: { id: 'u1', email: 'person@example.com' },
      }),
    );
  });

  it('answers 200 with nothing logged when the person asked before', async () => {
    requestEarlyAccess.mockResolvedValue({ logged: false });
    const res = await ask();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ logged: false });
  });

  it('is not found self-hosted or once Ads is on', async () => {
    vi.stubEnv('IS_CLOUD', 'false');
    expect((await ask()).status).toBe(404);
    vi.stubEnv('IS_CLOUD', 'true');
    vi.stubEnv('ADS_ENABLED', 'true');
    expect((await ask()).status).toBe(404);
    expect(requestEarlyAccess).not.toHaveBeenCalled();
  });

  it('refuses the demo brand and a body without a brand', async () => {
    assertBrandAccess.mockResolvedValue({ brand: { id: BRAND, is_demo: true }, orgId: 'o1' });
    const demo = await ask();
    expect(demo.status).toBe(402);
    expect((await demo.json()).code).toBe('demo_brand');
    expect((await ask({})).status).toBe(400);
    expect(requestEarlyAccess).not.toHaveBeenCalled();
  });

  it("answers another workspace's brand as its access check does", async () => {
    assertBrandAccess.mockRejectedValue(Object.assign(new Error('nope'), { status: 403 }));
    const res = await ask();
    expect(res.status).toBe(403);
    expect(requestEarlyAccess).not.toHaveBeenCalled();
  });
});
