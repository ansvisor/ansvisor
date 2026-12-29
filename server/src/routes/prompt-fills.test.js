import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/prompt-fills (00785): the split to start from, a fill started and its
 * review noted, for the brand's admins and managers only.
 */

const BRAND = '9b2c1e40-0000-4000-8000-000000000001';
const RUN = '9b2c1e40-0000-4000-8000-000000000002';
const startFill = vi.fn();
const reviewFill = vi.fn(async () => true);
const readFillPlan = vi.fn(async () => ({ total: 40, sources: [] }));
const assertBrandAccess = vi.fn();
const assertRole = vi.fn();

vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess: (...a) => assertBrandAccess(...a),
  assertRole: (...a) => assertRole(...a),
}));
vi.mock('../lib/plan-guard.js', () => ({
  getOrgPlan: async () => ({ id: 'growth' }),
  requireFeature: () => (_req, _res, next) => next(),
}));
vi.mock('../lib/prompt-fill.js', () => ({
  readFillPlan: (...a) => readFillPlan(...a),
  reviewFill: (...a) => reviewFill(...a),
  startFill: (...a) => startFill(...a),
}));

const { default: router } = await import('./prompt-fills.js');

async function call(method, path, body) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn() };
    next();
  });
  app.use('/', router);
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  assertBrandAccess.mockResolvedValue({ brand: { id: BRAND, organization_id: 'o1' } });
  assertRole.mockResolvedValue(undefined);
  startFill.mockResolvedValue({ fill: { run_id: RUN }, written: Promise.resolve() });
});

describe('/api/prompt-fills', () => {
  it('gives the split for the free slots', async () => {
    expect((await call('GET', `/${BRAND}/plan?free=40`)).body.total).toBe(40);
    expect(readFillPlan).toHaveBeenCalledWith(BRAND, { free: 40, plan: { id: 'growth' } });
    expect((await call('GET', `/${BRAND}/plan?free=x`)).status).toBe(400);
  });

  it("starts a fill for the brand's workspace", async () => {
    const res = await call('POST', `/${BRAND}`, {
      mix: { keywords: 30, fanout: 10 },
      later: ['fanout'],
    });
    expect(res).toEqual({ status: 202, body: { runId: RUN } });
    expect(startFill).toHaveBeenCalledWith(
      BRAND,
      expect.objectContaining({ orgId: 'o1', userId: 'u1', later: ['fanout'], own: [] }),
    );
  });

  it('refuses an empty split, one past 250, an unknown source and a source that is never late', async () => {
    for (const body of [
      { mix: {} },
      { mix: { keywords: 200, own: 51 } },
      { mix: { web: 5 } },
      { mix: { keywords: 5 }, later: ['keywords'] },
    ]) {
      expect((await call('POST', `/${BRAND}`, body)).status).toBe(400);
    }
    expect(startFill).not.toHaveBeenCalled();
  });

  it('refuses a brand or a role that may not', async () => {
    assertBrandAccess.mockRejectedValueOnce(Object.assign(new Error('no'), { status: 403 }));
    expect((await call('POST', `/${BRAND}`, { mix: { keywords: 5 } })).status).toBe(403);
    assertRole.mockRejectedValue(Object.assign(new Error('no'), { status: 403 }));
    expect((await call('POST', `/${BRAND}`, { mix: { keywords: 5 } })).status).toBe(403);
    expect((await call('POST', `/${BRAND}/reviewed`, { runId: RUN })).status).toBe(403);
    expect(reviewFill).not.toHaveBeenCalled();
  });

  it('notes a review', async () => {
    expect((await call('POST', `/${BRAND}/reviewed`, { runId: RUN })).body).toEqual({ ok: true });
    expect((await call('POST', `/${BRAND}/reviewed`, { runId: 'x' })).status).toBe(400);
  });
});
