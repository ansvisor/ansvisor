import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/** GET /api/brands/site-language: a website's own language, for setup's market step. */

const assertRole = vi.fn();
const siteLanguage = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess: vi.fn(),
  assertRole: (...a) => assertRole(...a),
}));
vi.mock('../lib/brand-delete.js', () => ({ deleteBrand: vi.fn() }));
vi.mock('../lib/site-language.js', () => ({ siteLanguage: (...a) => siteLanguage(...a) }));

const { default: router } = await import('./brands.js');

let server;
let baseUrl;
beforeEach(async () => {
  assertRole.mockReset().mockResolvedValue(undefined);
  siteLanguage.mockReset().mockResolvedValue('tr');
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

const ask = (query) => fetch(`${baseUrl}/api/brands/site-language${query}`);

describe('GET /api/brands/site-language', () => {
  it('answers with the language alone', async () => {
    const res = await ask('?website=owner.com');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ language: 'tr' });
    expect(siteLanguage).toHaveBeenCalledWith('owner.com');
  });

  it('reads nothing without a website, or for someone who may not add a brand', async () => {
    expect((await ask('')).status).toBe(400);
    expect((await ask(`?website=${'a'.repeat(301)}`)).status).toBe(400);
    assertRole.mockRejectedValue(Object.assign(new Error('Only admins'), { status: 403 }));
    expect((await ask('?website=owner.com')).status).toBe(403);
    expect(siteLanguage).not.toHaveBeenCalled();
  });
});
