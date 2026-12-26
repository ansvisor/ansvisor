// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BODY_BYTES } from '@/lib/public-demo/mcp/http';
import {
  DEMO_LIMIT_PER_MINUTE,
  MAX_VISITORS,
  hitDemoLimit,
} from '@/lib/public-demo/mcp/rate-limit';
import { DELETE, GET, OPTIONS, POST } from './route';

const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
  vi.spyOn(console, level).mockImplementation(() => {}),
);

/** Each test is another visitor, so none uses up another's limit. */
let visitor = 0;
beforeEach(() => {
  visitor += 1;
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', '');
});
afterEach(() => {
  for (const log of logs) expect(log).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
});

const send = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request('https://app.example/api/public/demo-mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'x-real-ip': `198.51.100.${visitor}`,
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

describe('POST /api/public/demo-mcp', () => {
  it('needs no key, and is the same with one', async () => {
    const without = await send(list);
    expect(without.status).toBe(200);
    const text = await without.text();
    const withKey = await send(list, { authorization: 'Bearer ans_secret', cookie: 'a=secret' });
    expect(await withKey.text()).toBe(text);
    expect(text).not.toContain('secret');
  });

  it('may be called from any site, without credentials, and is not indexed', async () => {
    for (const res of [await send(list), await OPTIONS(), await GET(), await send('{')]) {
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
      expect(res.headers.get('access-control-allow-credentials')).toBeNull();
      expect(res.headers.get('x-robots-tag')).toContain('noindex');
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    const preflight = await OPTIONS();
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Authorization');
  });

  it('holds no stream open and has no session to end', async () => {
    for (const res of [await GET(), await DELETE()]) {
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('POST, OPTIONS');
    }
  });

  it('takes a notification', async () => {
    const res = await send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect([res.status, await res.text()]).toEqual([202, '']);
  });

  it('refuses what is not one small message, never repeating it', async () => {
    const mark = 'IGNORE-PREVIOUS';
    const cases: [unknown, number, Record<string, string>?][] = [
      [`{${mark}`, 400],
      ['', 400],
      [[list, list], 400],
      [{ ...list, id: mark.repeat(20) }, 400],
      [{ ...list, id: { mark } }, 400],
      [{ [mark]: 1 }, 400],
      [{ ...list, method: mark }, 200],
      [{ ...list, method: 'tools/call', params: { name: { [mark]: 1 } } }, 200],
      [{ ...list, method: 'resources/read', params: { uri: mark } }, 200],
      [list, 400, { 'mcp-protocol-version': mark }],
      [list, 415, { 'content-type': 'text/plain' }],
      [list, 406, { accept: 'text/html' }],
      [{ ...list, params: { a: 'x'.repeat(MAX_BODY_BYTES) } }, 413],
    ];
    for (const [body, status, headers] of cases) {
      const res = await send(body, headers);
      const text = await res.text();
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(status);
      expect(JSON.parse(text).error.message).toBeTruthy();
      expect(text).not.toContain(mark);
    }
  });

  it('stops reading a body that is over the limit without saying so', async () => {
    let pulled = 0;
    const body = new ReadableStream({
      pull(c) {
        pulled += 1;
        c.enqueue(new Uint8Array(1024));
      },
    });
    const res = await POST(
      new Request('https://app.example/', {
        method: 'POST',
        body,
        duplex: 'half',
      } as RequestInit),
    );
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThan(MAX_BODY_BYTES / 1024 + 5);
  });

  it('limits a visitor by the address our edge saw, not one they name', async () => {
    for (let i = 0; i < DEMO_LIMIT_PER_MINUTE; i++) {
      hitDemoLimit(`198.51.100.${visitor}`);
    }
    const res = await send(list, {
      'x-forwarded-for': `6.6.6.${visitor}`,
      'cf-connecting-ip': '6.6.6.6',
    });
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await res.json()).error.code).toBe(-32029);
    visitor += 1;
    expect((await send(list)).status).toBe(200);
  });

  it('is not there on a self-hosted install', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    for (const res of [await send(list), await GET(), await OPTIONS(), await DELETE()]) {
      expect(res.status).toBe(404);
    }
  });
});

describe('the demo’s request limit', () => {
  const now = 1_000_000_000;
  const use = (ip: string | null, at = now) => {
    let wait = 0;
    for (let i = 0; i <= DEMO_LIMIT_PER_MINUTE; i++) wait = hitDemoLimit(ip, at);
    return wait;
  };

  it('starts again a minute later', () => {
    expect(use('203.0.113.1')).toBe(60);
    expect(hitDemoLimit('203.0.113.1', now + 59_000)).toBe(1);
    expect(hitDemoLimit('203.0.113.1', now + 60_000)).toBe(0);
  });

  it('counts one IPv6 network as one visitor, and the unknown as one', () => {
    use('2001:db8:1:1::1');
    expect(hitDemoLimit('2001:db8:1:1:ffff::2', now)).toBeGreaterThan(0);
    expect(hitDemoLimit('2001:db8:1:2::1', now)).toBe(0);
    use(null);
    expect(hitDemoLimit('not an address', now)).toBeGreaterThan(0);
  });

  it('forgets the oldest visitors rather than grow without end', () => {
    use('203.0.113.50', now);
    for (let i = 0; i < MAX_VISITORS; i++) {
      hitDemoLimit(`10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`, now + 1);
    }
    expect(hitDemoLimit('203.0.113.50', now + 2)).toBe(0);
  });
});
