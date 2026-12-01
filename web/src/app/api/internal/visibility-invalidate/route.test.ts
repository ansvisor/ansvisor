// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Dropping a brand's cached Visibility results for the API server, after a recount. */

const invalidateVisibilityCache = vi.fn(async (brandId: string) => {
  void brandId;
});
vi.mock('@/lib/visibility-cache/invalidate', () => ({
  invalidateVisibilityCache: (brandId: string) => invalidateVisibilityCache(brandId),
}));

const { POST } = await import('./route');

const BRAND = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';

const call = (body: unknown, auth: string | null = 'Bearer cron-secret') =>
  POST(
    new Request('http://localhost/api/internal/visibility-invalidate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'cron-secret');
  invalidateVisibilityCache.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/internal/visibility-invalidate', () => {
  it("drops the brand's cached results for the server", async () => {
    const res = await call({ brandId: BRAND });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(invalidateVisibilityCache).toHaveBeenCalledWith(BRAND);
  });

  it('refuses a caller without the secret, or when none is set here', async () => {
    expect((await call({ brandId: BRAND }, null)).status).toBe(401);
    expect((await call({ brandId: BRAND }, 'Bearer wrong')).status).toBe(401);
    vi.stubEnv('CRON_SECRET', '');
    expect((await call({ brandId: BRAND })).status).toBe(401);
    expect(invalidateVisibilityCache).not.toHaveBeenCalled();
  });

  it('answers 422 for a body it cannot read', async () => {
    expect((await call({ brandId: 'not-a-uuid' })).status).toBe(422);
    expect(invalidateVisibilityCache).not.toHaveBeenCalled();
  });
});
