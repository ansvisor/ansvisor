import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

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

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request('https://app.example/api/public/agent-readiness', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-real-ip': '198.51.100.9', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const sent = () => JSON.parse(upstream.mock.calls.at(-1)![1].body);

describe('POST /api/public/agent-readiness', () => {
  it('asks the API for the visitor our edge saw, and keeps the answer nowhere', async () => {
    const res = await post({ domain: 'brewline.example' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(sent()).toEqual({ domain: 'brewline.example', visitor: '198.51.100.9' });
    const [url, init] = upstream.mock.calls[0];
    expect(url).toMatch(/\/internal\/agent-readiness$/);
    expect(init.headers.Authorization).toBe('Bearer web-secret');
  });

  it('takes no address the visitor names themselves', async () => {
    await post(
      { domain: 'brewline.example', visitor: '1.1.1.1', ip: '1.1.1.1' },
      {
        'cf-connecting-ip': '2.2.2.2',
        'true-client-ip': '3.3.3.3',
        'x-client-ip': '4.4.4.4',
        forwarded: 'for=5.5.5.5',
        'x-forwarded-for': '6.6.6.6',
      },
    );
    expect(sent().visitor).toBe('198.51.100.9');
  });

  it('names no visitor where no trusted header does, so all share one limit', async () => {
    vi.stubEnv('VERCEL', '');
    await post({ domain: 'brewline.example' }, { 'x-forwarded-for': '6.6.6.6' });
    expect(sent().visitor).toBeNull();
  });

  it('refuses what isn’t a domain in JSON before asking the API', async () => {
    expect((await post('{')).status).toBe(422);
    expect((await post({ domain: 5 })).status).toBe(422);
    expect((await post({ domain: 'a'.repeat(301) })).status).toBe(422);
    expect((await post({ domain: 'a.example' }, { 'Content-Type': 'text/plain' })).status).toBe(
      415,
    );
    expect(upstream).not.toHaveBeenCalled();
  });

  it('passes a limit on, and says nothing of what went wrong behind it', async () => {
    upstream.mockResolvedValueOnce(
      Response.json({ code: 'visitor_limit', retryAfter: 60 }, { status: 429 }),
    );
    expect((await post({ domain: 'brewline.example' })).status).toBe(429);
    upstream.mockRejectedValueOnce(new Error('ECONNREFUSED 10.0.0.8'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await post({ domain: 'brewline.example' });
    expect([res.status, await res.json()]).toEqual([502, { code: 'error' }]);
  });

  it('is not there on a self-hosted install', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect((await post({ domain: 'brewline.example' })).status).toBe(404);
  });
});
