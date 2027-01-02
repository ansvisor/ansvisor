import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/** The web app's ask once staff opened the simulation for a workspace: with the shared cron secret only. */

const sendAccessOpened = vi.fn();
vi.mock('../lib/access-opened-email.js', () => ({
  sendAccessOpened: (...args) => sendAccessOpened(...args),
}));

const { default: router } = await import('./internal-access-opened.js');

const REQUEST = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const log = { error: vi.fn() };
let server;
let url;

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  sendAccessOpened.mockReset().mockResolvedValue('sent');
  log.error.mockReset();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => ((req.log = log), next()));
  app.use('/api/internal/access-opened', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/internal/access-opened`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const post = (body, secret = 'secret') =>
  fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(secret ? { authorization: `Bearer ${secret}` } : {}),
    },
    body: JSON.stringify(body),
  });

describe('POST /api/internal/access-opened', () => {
  it('sends the e-mail and says so', async () => {
    const res = await post({ requestId: REQUEST });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, sent: true, status: 'sent' });
    expect(sendAccessOpened).toHaveBeenCalledWith(REQUEST);
  });

  it('says when nothing went out', async () => {
    sendAccessOpened.mockResolvedValue('not_found');
    const res = await post({ requestId: REQUEST });
    expect(await res.json()).toEqual({ success: true, sent: false, status: 'not_found' });
  });

  it('refuses a caller without the secret, and a bad id', async () => {
    expect((await post({ requestId: REQUEST }, 'wrong')).status).toBe(401);
    expect((await post({ requestId: REQUEST }, null)).status).toBe(401);
    expect((await post({ requestId: 'nope' })).status).toBe(400);
    expect(sendAccessOpened).not.toHaveBeenCalled();
  });

  it('answers 500 when sending throws', async () => {
    sendAccessOpened.mockRejectedValue(new Error('db down'));
    expect((await post({ requestId: REQUEST })).status).toBe(500);
    expect(log.error).toHaveBeenCalled();
  });
});
