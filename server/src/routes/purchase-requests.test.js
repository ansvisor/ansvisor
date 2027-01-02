import express from 'express';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const [assertBrandAccess, assertRole, requestPurchase, requestAccess] = Array.from(
  { length: 4 },
  () => vi.fn(),
);
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess,
  assertRole,
}));
vi.mock('../lib/purchase-requests.js', () => ({
  ACCESS_KINDS: ['simulation_access', 'ads_access'],
  MAX_AMOUNT: 1_000_000,
  MAX_NOTE: 1000,
  REQUEST_KINDS: ['simulation_questions'],
  REQUEST_PERIODS: ['month', 'year'],
  requestAccess,
  requestPurchase,
}));
const { default: router } = await import('./purchase-requests.js');

let server;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = { id: 'u1', email: 'ana@shop.test' };
    req.log = { error: vi.fn() };
    next();
  });
  app.use(router);
  server = await new Promise((done) => {
    const s = app.listen(0, '127.0.0.1', () => done(s));
  });
});
afterAll(() => server.close());
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('IS_CLOUD', 'true');
  vi.stubEnv('SIMULATION_ENABLED', 'true');
  assertBrandAccess.mockResolvedValue({ brand: { id: BRAND, name: 'Our Shop' }, orgId: 'o1' });
  requestPurchase.mockResolvedValue({ email: 'ana@shop.test' });
  requestAccess.mockResolvedValue({ email: 'ana@shop.test', kept: true });
});

const BRAND = '11111111-1111-4111-8111-111111111111';
const wants = { kind: 'simulation_questions', amount: 500, period: 'year' };
const post = async (body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return [res.status, await res.json()];
};

it('takes a request, asked as the person signed in', async () => {
  const body = { brandId: BRAND, ...wants, note: ' soon ', email: 'someone@else.test' };
  expect(await post(body)).toEqual([201, { email: 'ana@shop.test' }]);
  expect(requestPurchase).toHaveBeenCalledWith({
    brand: { id: BRAND, name: 'Our Shop' },
    orgId: 'o1',
    user: { id: 'u1', email: 'ana@shop.test' },
    wants: { ...wants, note: 'soon' },
  });
});

it('takes a wish to try an area, for managers and only while it is in early access', async () => {
  const ask = (kind) => post({ brandId: BRAND, kind });
  expect(await ask('simulation_access')).toEqual([201, { email: 'ana@shop.test' }]);
  expect(requestAccess).toHaveBeenCalledWith({
    brand: { id: BRAND, name: 'Our Shop' },
    orgId: 'o1',
    user: { id: 'u1', email: 'ana@shop.test' },
    kind: 'simulation_access',
  });
  requestAccess.mockResolvedValueOnce({ email: 'ana@shop.test', kept: false });
  expect((await ask('ads_access'))[0]).toBe(200);
  expect(requestPurchase).not.toHaveBeenCalled();

  requestAccess.mockClear();
  // Neither needs simulations switched on; Ads' ends once Ads is on.
  vi.stubEnv('SIMULATION_ENABLED', '');
  expect((await ask('simulation_access'))[0]).toBe(201);
  expect((await ask('ads_access'))[0]).toBe(201);
  vi.stubEnv('ADS_ENABLED', 'true');
  expect((await ask('ads_access'))[0]).toBe(404);
  vi.stubEnv('ADS_ENABLED', '');
  requestAccess.mockClear();
  assertRole.mockRejectedValueOnce(Object.assign(new Error('no'), { status: 403 }));
  expect((await ask('ads_access'))[0]).toBe(403);
  expect(requestAccess).not.toHaveBeenCalled();
});

it.each([
  ['self-hosted', 'IS_CLOUD'],
  ['with simulations off', 'SIMULATION_ENABLED'],
])('is not there %s', async (_, name) => {
  vi.stubEnv(name, '');
  expect((await post({ brandId: BRAND, ...wants }))[0]).toBe(404);
  expect(requestPurchase).not.toHaveBeenCalled();
});

it.each([
  ['no amount', { amount: 0 }],
  ['half a question', { amount: 1.5 }],
  ['another period', { period: 'week' }],
  ['something not for sale', { kind: 'moon' }],
])('refuses %s', async (_, over) => {
  expect((await post({ brandId: BRAND, ...wants, ...over }))[0]).toBe(400);
  expect(requestPurchase).not.toHaveBeenCalled();
});

it("refuses another organization's brand, a person who may not, and too many", async () => {
  const refused = (status, code) => Object.assign(new Error('no'), { status, code });
  assertBrandAccess.mockRejectedValueOnce(refused(403));
  expect((await post({ brandId: BRAND, ...wants }))[0]).toBe(403);
  assertRole.mockRejectedValueOnce(refused(403));
  expect((await post({ brandId: BRAND, ...wants }))[0]).toBe(403);
  expect(requestPurchase).not.toHaveBeenCalled();
  requestPurchase.mockRejectedValueOnce(refused(429, 'too_many'));
  expect(await post({ brandId: BRAND, ...wants })).toEqual([
    429,
    expect.objectContaining({ code: 'too_many' }),
  ]);
});
