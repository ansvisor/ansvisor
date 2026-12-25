import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /public/agent-readiness (#3833): Cloud only, the web app's origins
 * only, and the visitor is the address our front end saw. What a check is
 * answered with is lib/public-readiness/check.test.js's.
 */

const check = vi.fn();
vi.mock('../lib/public-readiness/check.js', () => ({ checkSite: (...args) => check(...args) }));

const { default: router } = await import('./public-agent-readiness.js');

const APP = 'https://app.example';
let server;
let base;

beforeAll(async () => {
  const app = express();
  // As server.js sets it.
  app.set('trust proxy', 1);
  app.use('/public/agent-readiness', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/public/agent-readiness`;
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});
beforeEach(() => {
  vi.stubEnv('IS_CLOUD', 'true');
  vi.stubEnv('ALLOWED_ORIGINS', APP);
  check.mockReset();
  check.mockResolvedValue({ status: 200, body: { code: 'ready' } });
});

const post = (body, headers = {}) =>
  fetch(base, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: APP,
      'X-Forwarded-For': '198.51.100.1',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('POST /public/agent-readiness', () => {
  it('answers the app, and nothing keeps the answer', async () => {
    const res = await post({ domain: 'brewline.example' });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(APP);
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(check).toHaveBeenCalledWith('brewline.example', { ip: '198.51.100.1' });
  });

  it('takes the address the front end added, whatever the request claims', async () => {
    // The front end appends the address it saw to what the request sent.
    for (const forged of ['1.1.1.1', '2.2.2.2, 3.3.3.3', '127.0.0.1', 'nonsense']) {
      await post(
        { domain: 'brewline.example' },
        {
          'X-Forwarded-For': `${forged}, 198.51.100.9`,
          'X-Real-IP': '4.4.4.4',
          Forwarded: 'for=5.5.5.5',
          'CF-Connecting-IP': '6.6.6.6',
          'True-Client-IP': '7.7.7.7',
        },
      );
    }
    expect(check.mock.calls.map(([, { ip }]) => ip)).toEqual(Array(4).fill('198.51.100.9'));
  });

  it('refuses another site’s page', async () => {
    const res = await post({ domain: 'brewline.example' }, { Origin: 'https://evil.example' });
    expect(res.status).toBe(403);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it('refuses a body that isn’t JSON or is too large', async () => {
    expect((await post('{')).status).toBe(422);
    expect((await post({ domain: 'a'.repeat(3000) })).status).toBe(422);
    expect(check).not.toHaveBeenCalled();
  });

  it('is not there on a self-hosted install', async () => {
    vi.stubEnv('IS_CLOUD', 'false');
    expect((await post({ domain: 'brewline.example' })).status).toBe(404);
  });

  it('says nothing of an error', async () => {
    check.mockRejectedValue(new Error('db secret'));
    const res = await post({ domain: 'brewline.example' });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ code: 'error' });
  });

  it('keeps a flood from one address off the check', async () => {
    const ip = { 'X-Forwarded-For': '198.51.100.77' };
    for (let i = 0; i < 60; i += 1) await post({ domain: 'brewline.example' }, ip);
    check.mockClear();
    expect((await post({ domain: 'brewline.example' }, ip)).status).toBe(429);
    expect(check).not.toHaveBeenCalled();
  });
});
