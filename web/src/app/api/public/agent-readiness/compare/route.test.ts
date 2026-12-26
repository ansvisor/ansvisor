// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './[id]/route';
import { GET as IMAGE } from './[id]/image/route';
import { POST } from './route';

const ID = '8d6f0f3e-6f5b-4f0e-9f0a-2f4f1d3c5b7a';
const upstream = vi.fn();

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', '');
  vi.stubEnv('CRON_SECRET', 'web-secret');
  vi.stubGlobal('fetch', upstream);
  upstream.mockImplementation(async () => Response.json({ code: 'ready' }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const BASE = 'https://app.example/api/public/agent-readiness/compare';
const headers = { 'Content-Type': 'application/json', 'x-real-ip': '198.51.100.9' };
const post = (body: unknown, more: Record<string, string> = {}) =>
  POST(
    new Request(BASE, {
      method: 'POST',
      headers: { ...headers, ...more },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const at = (route: typeof GET, id: string) =>
  route(new Request(`${BASE}/x`, { headers }), { params: Promise.resolve({ id }) });
const pair = { site: 'brewline.example', rival: 'northbound.example' };

describe('POST …/compare', () => {
  it('asks the API for the visitor our edge saw, and passes nothing else on', async () => {
    const res = await post({ ...pair, visitor: '1.1.1.1', id: 'x' }, { 'x-client-ip': '4.4.4.4' });
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'no-store']);
    const [url, init] = upstream.mock.calls[0];
    expect(url).toMatch(/\/internal\/agent-readiness\/compare$/);
    expect(JSON.parse(init.body)).toEqual({ ...pair, visitor: '198.51.100.9' });
  });

  it('refuses what isn’t two domains in JSON before asking the API', async () => {
    for (const body of ['{', {}, { site: 'a.example' }, { ...pair, rival: 'a'.repeat(301) }]) {
      expect((await post(body)).status).toBe(422);
    }
    expect((await post({ ...pair, site: { a: 1 } })).status).toBe(422);
    expect((await post(pair, { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('GET …/compare/<id>', () => {
  it('opens a kept one, for ids only, and lets nothing keep the answer', async () => {
    const res = await at(GET, ID);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(upstream.mock.calls[0][0]).toMatch(/\/internal\/agent-readiness\/comparison$/);
    expect(JSON.parse(upstream.mock.calls[0][1].body).id).toBe(ID);
    upstream.mockClear();
    for (const route of [GET, IMAGE]) expect((await at(route, '../x')).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('draws its picture, kept an hour at most, with one site unread or a long name', async () => {
    const levels = ['reachable', 'findable', 'readable', 'usable', 'buyable'].map((key, i) => ({
      key,
      status: i < 3 ? 'done' : 'open',
    }));
    const checkedAt = '2026-12-25T10:00:00Z';
    upstream.mockResolvedValue(
      Response.json({
        code: 'ready',
        id: ID,
        site: { domain: `${'long-name-'.repeat(9)}.example`, checkedAt, level: 3, of: 5, levels },
        rival: { domain: 'northbound.example', checkedAt, reason: 'timeout' },
      }),
    );
    const res = await at(IMAGE, ID);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=3600');
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(5000);
  }, 30_000);

  it('has no picture for one that is gone', async () => {
    upstream.mockResolvedValue(Response.json({ code: 'gone' }, { status: 404 }));
    expect((await at(IMAGE, ID)).status).toBe(404);
  });

  it('is not there on a self-hosted install', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect((await post(pair)).status).toBe(404);
    for (const route of [GET, IMAGE]) expect((await at(route, ID)).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });
});
