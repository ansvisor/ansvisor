// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The Visibility pre-warm for the API server: its secret, the body, the pre-warm's report back. */

const prewarmVisibility = vi.fn(async (request: { brandId: string; runId: string | null }) => ({
  brandId: request.brandId,
  runId: request.runId,
  views: { 'insights:24h': { result: 'stored', ms: 12 } },
  totalMs: 20,
}));
vi.mock('@/lib/visibility-cache/prewarm', () => ({
  prewarmVisibility: (...args: unknown[]) =>
    prewarmVisibility(...(args as [{ brandId: string; runId: string | null }])),
}));

const { POST } = await import('./route');

const BRAND = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';
const STAMP = '2026-11-29T10:00:00.000Z';

const call = (body: unknown, auth: string | null = 'Bearer cron-secret') =>
  POST(
    new Request('http://localhost/api/internal/visibility-prewarm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 'cron-secret');
  prewarmVisibility.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/internal/visibility-prewarm', () => {
  it('warms the brand for the server and reports each view, no data', async () => {
    const res = await call({
      brandId: BRAND,
      runId: 'run-1',
      completedAt: STAMP,
      perception: true,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      ok: true,
      brandId: BRAND,
      runId: 'run-1',
      views: { 'insights:24h': { result: 'stored', ms: 12 } },
      totalMs: 20,
    });
    expect(prewarmVisibility).toHaveBeenCalledWith({
      brandId: BRAND,
      runId: 'run-1',
      completedAt: STAMP,
      perception: true,
    });
  });

  it('leaves Perception out unless the server says its snapshots are fresh', async () => {
    await call({ brandId: BRAND, completedAt: STAMP });
    expect(prewarmVisibility).toHaveBeenCalledWith({
      brandId: BRAND,
      runId: null,
      completedAt: STAMP,
      perception: false,
    });
  });

  it('refuses a call without the secret, with another, or with none configured', async () => {
    expect((await call({ brandId: BRAND, completedAt: STAMP }, null)).status).toBe(401);
    expect((await call({ brandId: BRAND, completedAt: STAMP }, 'Bearer wrong')).status).toBe(401);
    expect((await call({ brandId: BRAND, completedAt: STAMP }, 'cron-secret')).status).toBe(401);
    vi.stubEnv('CRON_SECRET', '');
    expect((await call({ brandId: BRAND, completedAt: STAMP }, 'Bearer ')).status).toBe(401);
    expect((await call({ brandId: BRAND, completedAt: STAMP })).status).toBe(401);
    expect(prewarmVisibility).not.toHaveBeenCalled();
  });

  it('refuses a body it cannot read', async () => {
    for (const body of [
      null,
      {},
      { brandId: 'not-a-brand', completedAt: STAMP },
      { brandId: BRAND },
      { brandId: BRAND, completedAt: 'yesterday' },
      { brandId: BRAND, completedAt: STAMP, perception: 'yes' },
    ]) {
      expect((await call(body)).status).toBe(422);
    }
    expect(prewarmVisibility).not.toHaveBeenCalled();
  });
});
