import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /internal/agent-readiness (#3833): Cloud only, and only the web app,
 * which names the visitor. What a check is answered with is
 * lib/public-readiness/check.test.js's.
 */

const check = vi.fn();
vi.mock('../lib/public-readiness/check.js', () => ({ checkSite: (...args) => check(...args) }));

const { default: router } = await import('./internal-agent-readiness.js');

let server;
let base;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/internal/agent-readiness', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/internal/agent-readiness`;
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});
beforeEach(() => {
  vi.stubEnv('IS_CLOUD', 'true');
  vi.stubEnv('CRON_SECRET', 'web-secret');
  check.mockReset();
  check.mockResolvedValue({ status: 200, body: { code: 'ready' } });
});

const post = (body, headers = {}) =>
  fetch(base, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer web-secret',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const ask = { domain: 'brewline.example', visitor: '198.51.100.1' };

describe('POST /internal/agent-readiness', () => {
  it('checks the site for the visitor the web app names', async () => {
    const res = await post(ask);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(check).toHaveBeenCalledWith('brewline.example', { ip: '198.51.100.1' });
  });

  it('answers no one without the secret, or with none set', async () => {
    for (const Authorization of ['', 'Bearer ', 'Bearer other']) {
      expect((await post(ask, { Authorization })).status).toBe(401);
    }
    vi.stubEnv('CRON_SECRET', '');
    expect((await post(ask, { Authorization: 'Bearer ' })).status).toBe(401);
    expect(check).not.toHaveBeenCalled();
  });

  it('takes no address from the request’s headers, nor one that isn’t an address', async () => {
    const forged = { 'X-Forwarded-For': '1.1.1.1', 'X-Real-IP': '2.2.2.2' };
    await post(ask, forged);
    await post({ domain: 'brewline.example' }, forged);
    await post({ ...ask, visitor: 'someone-new' }, forged);
    await post({ ...ask, visitor: { toString: 1 } }, forged);
    expect(check.mock.calls.map(([, { ip }]) => ip)).toEqual([
      '198.51.100.1',
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('refuses a body that isn’t JSON or is too large', async () => {
    expect((await post('{')).status).toBe(422);
    expect((await post({ domain: 'a'.repeat(3000) })).status).toBe(422);
    expect(check).not.toHaveBeenCalled();
  });

  it('is not there on a self-hosted install', async () => {
    vi.stubEnv('IS_CLOUD', 'false');
    expect((await post(ask)).status).toBe(404);
  });

  it('says nothing of an error', async () => {
    check.mockRejectedValue(new Error('db secret'));
    const res = await post(ask);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ code: 'error' });
  });

  it('keeps a flood from one visitor off the database, and no one else', async () => {
    const flood = { ...ask, visitor: '198.51.100.77' };
    for (let i = 0; i < 60; i += 1) await post(flood);
    check.mockClear();
    expect((await post(flood)).status).toBe(429);
    expect(check).not.toHaveBeenCalled();
    expect((await post({ ...ask, visitor: '198.51.100.78' })).status).toBe(200);
  });
});
