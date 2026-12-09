import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

afterEach(() => vi.unstubAllEnvs());

describe('GET /api/public/plans', () => {
  it('gives the plan facts to any site, kept at the edge for an hour', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('cache-control')).toContain('s-maxage=3600');
    const body = await res.json();
    expect(body.plans.growth.priceMonthly).toBe(249);
    expect(body.trial.days).toBe(7);
  });

  it('has none on a self-hosted instance', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(GET().status).toBe(404);
  });
});
