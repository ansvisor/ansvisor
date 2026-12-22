import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * The staff Sentiment page's endpoints: the server's own memory of the
 * sentiment analysis and of the repair jobs, a count and a run; server to
 * server, behind CRON_SECRET; one job at a time.
 */

const start = vi.fn();
const jobs = vi.fn();
const sentimentTally = vi.fn();
vi.mock('../lib/sentiment-repair-job.js', () => ({
  sentimentRepair: () => ({ start: (...args) => start(...args), jobs: () => jobs() }),
}));
vi.mock('../lib/sentiment-failures.js', () => ({
  sentimentTally: (...args) => sentimentTally(...args),
}));

const { default: router, MAX_CALLS, MAX_DAYS } = await import('./internal-sentiment-repair.js');

const JOB = { id: 'job-1', kind: 'run', status: 'running' };
let server;
let base;

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  start.mockReset().mockReturnValue({ started: true, job: JOB });
  jobs.mockReset().mockReturnValue([JOB]);
  sentimentTally.mockReset().mockReturnValue({
    analysed: 194,
    failed: 194,
    hours: 24,
    lastError: 'chat model (openai/gpt-5-mini): 401 Incorrect API key provided',
    lastErrorAt: '2026-12-14T09:00:00.000Z',
    lastSteps: [],
  });
  const app = express();
  app.use(express.json());
  app.use('/api/internal/sentiment-repair', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api/internal/sentiment-repair`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const post = (path, payload, secret = 'secret') =>
  fetch(`${base}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
    body: JSON.stringify(payload),
  });

const range = (extra = {}) => ({
  from: '2026-12-12',
  to: '2026-12-14',
  startedBy: 'staff@example.com',
  ...extra,
});

describe('GET /api/internal/sentiment-repair/status', () => {
  it("answers the server's tally, when it started, and the jobs", async () => {
    const res = await fetch(`${base}/status`, { headers: { Authorization: 'Bearer secret' } });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ success: true, tally: sentimentTally(), jobs: [JOB] });
    expect(Date.parse(body.serverStartedAt)).toBeLessThanOrEqual(Date.now());
  });

  it('refuses without the secret', async () => {
    const res = await fetch(`${base}/status`, { headers: { Authorization: 'Bearer wrong' } });

    expect(res.status).toBe(401);
    expect(jobs).not.toHaveBeenCalled();
  });
});

describe('POST /api/internal/sentiment-repair/count and /run', () => {
  it('starts a count with who asked for it, and answers at once', async () => {
    const res = await post('count', range());

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ success: true, job: JOB });
    expect(start).toHaveBeenCalledWith('count', {
      from: '2026-12-12',
      to: '2026-12-14',
      startedBy: 'staff@example.com',
      maxCalls: 2000,
    });
  });

  it('starts a run with its cap', async () => {
    const res = await post('run', range({ maxCalls: 20_000 }));

    expect(res.status).toBe(202);
    expect(start).toHaveBeenCalledWith('run', {
      from: '2026-12-12',
      to: '2026-12-14',
      startedBy: 'staff@example.com',
      maxCalls: 20_000,
    });
  });

  it('says a job is running, and starts none', async () => {
    start.mockReturnValue({ started: false, job: { ...JOB, kind: 'count' } });

    const res = await post('run', range({ maxCalls: 10 }));

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      reason: 'running',
      job: { ...JOB, kind: 'count' },
    });
  });

  it('refuses without the secret', async () => {
    expect((await post('run', range({ maxCalls: 10 }), 'wrong')).status).toBe(401);
    expect((await post('count', range(), 'wrong')).status).toBe(401);
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses a bad range, a bad cap, a missing name and an unknown field', async () => {
    for (const [path, bad] of [
      ['count', range({ from: '2026-02-30' })],
      ['count', range({ from: '2026-12-14', to: '2026-12-12' })],
      ['count', range({ from: '2025-01-01' })],
      ['count', range({ startedBy: ' ' })],
      ['count', range({ maxCalls: 10 })],
      ['run', range()],
      ['run', range({ maxCalls: 0 })],
      ['run', range({ maxCalls: MAX_CALLS + 1 })],
      ['run', range({ maxCalls: 2.5 })],
      ['run', range({ maxCalls: 10, brandId: 'b1' })],
    ]) {
      const res = await post(path, bad);
      expect(res.status, `${path} ${JSON.stringify(bad)}`).toBe(400);
    }
    expect(start).not.toHaveBeenCalled();
  });

  it(`takes a range of up to ${MAX_DAYS} days`, async () => {
    expect((await post('count', range({ from: '2025-12-15', to: '2026-12-15' }))).status).toBe(202);
    expect((await post('count', range({ from: '2025-12-14', to: '2026-12-15' }))).status).toBe(400);
  });
});
