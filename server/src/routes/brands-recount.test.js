import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/brands/:id/recount (00575): the brand's answers counted again
 * after a rename, and its shopping cards matched again (00577), in the
 * background, for admins and managers of the brand.
 */

let role;
const assertBrandAccess = vi.fn();
const startBrandRecount = vi.fn();
const startShoppingCardRematch = vi.fn();

vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));
vi.mock('../lib/access.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    MANAGER_ROLES: actual.MANAGER_ROLES,
    assertBrandAccess: (...a) => assertBrandAccess(...a),
    // The real refusal, on the role this test gives.
    allowRole: async (res, _userId, roles, message) => {
      if (roles.includes(role)) return true;
      res.status(403).json({ success: false, error: message, message, code: 'forbidden' });
      return false;
    },
  };
});
vi.mock('../lib/brand-delete.js', () => ({ deleteBrand: vi.fn() }));
vi.mock('../lib/site-type-detect.js', () => ({ applySiteTypeDetection: vi.fn() }));
vi.mock('../lib/tracking-snippet-check.js', () => ({ checkTrackingSnippet: vi.fn() }));
vi.mock('../lib/brand-recount.js', () => ({
  RECOUNT_DAYS: 90,
  startBrandRecount: (...a) => startBrandRecount(...a),
}));

vi.mock('../lib/shopping-card-rematch.js', () => ({
  startShoppingCardRematch: (...a) => startShoppingCardRematch(...a),
}));

const { default: router } = await import('./brands.js');

let server;
let baseUrl;
beforeEach(async () => {
  role = 'admin';
  assertBrandAccess.mockReset().mockResolvedValue(undefined);
  startBrandRecount.mockReset().mockReturnValue({ started: true, done: Promise.resolve() });
  startShoppingCardRematch.mockReset().mockReturnValue({ started: true, done: Promise.resolve() });
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use('/api/brands', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
afterEach(() => new Promise((resolve) => server.close(resolve)));

const recount = (id = 'b1') => fetch(`${baseUrl}/api/brands/${id}/recount`, { method: 'POST' });

describe('POST /api/brands/:id/recount', () => {
  it('starts the recount and answers 202 at once, for an admin or a manager', async () => {
    for (const r of ['admin', 'manager']) {
      role = r;
      const res = await recount();
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ started: true, queued: false, days: 90 });
    }
    expect(assertBrandAccess).toHaveBeenCalledWith('b1', 'u1');
    expect(startBrandRecount).toHaveBeenCalledWith('b1');
    // The brand's shopping cards are matched again with its new names.
    expect(startShoppingCardRematch).toHaveBeenCalledWith('b1');
  });

  it('answers queued when one is already running', async () => {
    startBrandRecount.mockReturnValue({ started: false, done: Promise.resolve() });
    const res = await recount();
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ started: false, queued: true, days: 90 });
  });

  it('refuses a member, and starts nothing', async () => {
    role = 'member';
    const res = await recount();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('forbidden');
    expect(startBrandRecount).not.toHaveBeenCalled();
    expect(startShoppingCardRematch).not.toHaveBeenCalled();
  });

  it("answers the brand access check's refusal, and starts nothing", async () => {
    assertBrandAccess.mockRejectedValue(
      Object.assign(new Error("This brand isn't in your workspace"), { status: 403 }),
    );
    const res = await recount('other');
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("This brand isn't in your workspace");
    expect(startBrandRecount).not.toHaveBeenCalled();
  });
});
