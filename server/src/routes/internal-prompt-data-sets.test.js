import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/** The staff's Prompt data sets endpoint: server to server, one set at a time. */

const startDataSet = vi.hoisted(() => vi.fn());
vi.mock('../lib/prompt-data-sets.js', () => ({
  MAX_KEYWORDS: 3,
  cleanKeywords: (list) => list.filter((k) => k !== '!'),
  startDataSet,
}));
const { default: router } = await import('./internal-prompt-data-sets.js');

let server;
let url;
beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  startDataSet.mockReset().mockResolvedValue({ id: 'set-1' });
  const app = express();
  app.use(express.json());
  app.use('/api/internal/prompt-data-sets', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/internal/prompt-data-sets`;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const post = (extra = {}, secret = 'secret') =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
    body: JSON.stringify({
      industry: 'Education',
      language: 'en',
      keywords: ['a b', '!'],
      ...extra,
    }),
  });

describe('POST /api/internal/prompt-data-sets', () => {
  it('starts a set with the usable keywords', async () => {
    const res = await post();
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ success: true, id: 'set-1' });
    expect(startDataSet).toHaveBeenCalledWith({
      industry: 'Education',
      language: 'en',
      keywords: ['a b'],
    });
  });

  it('refuses anyone without the secret', async () => {
    expect((await post({}, 'wrong')).status).toBe(401);
    expect(startDataSet).not.toHaveBeenCalled();
  });

  it('refuses a bad list or language', async () => {
    expect((await post({ keywords: ['!'] })).status).toBe(400);
    expect((await post({ keywords: ['a', 'b', 'c', 'd'] })).status).toBe(400);
    expect((await post({ language: '??' })).status).toBe(400);
  });

  it('says when another set is being written', async () => {
    startDataSet.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ reason: 'running' });
  });
});
