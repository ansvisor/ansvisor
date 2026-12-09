import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * The first run after a payment, asked for by the Stripe return page and the
 * webhook: the run that starts it also starts the volume analysis.
 */

const startFirstRun = vi.fn();
const runTrackingJob = vi.fn();
const analyzeBrandVolumes = vi.fn();
const isDemoBrand = vi.fn();
vi.mock('../lib/first-run.js', () => ({ startFirstRun: (...args) => startFirstRun(...args) }));
vi.mock('../lib/job-runner.js', () => ({ runTrackingJob: (...args) => runTrackingJob(...args) }));
vi.mock('../lib/volume-analysis.js', () => ({
  analyzeBrandVolumes: (...args) => analyzeBrandVolumes(...args),
}));

vi.mock('../middleware/demo-brand.js', () => ({
  DEMO_BRAND: { code: 'demo_brand' },
  isDemoBrand: (...args) => isDemoBrand(...args),
}));

const { default: router } = await import('./internal-trigger-tracking.js');
const { claimVolumeAnalysis, liveVolumeAnalysis, releaseVolumeAnalysis } =
  await import('../lib/volume-claims.js');

const io = { emit: vi.fn() };
const log = { error: vi.fn() };
let server;
let url;

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  startFirstRun.mockReset().mockResolvedValue({ job: { id: 'job1' }, created: true });
  runTrackingJob.mockReset();
  analyzeBrandVolumes.mockReset().mockResolvedValue({});
  isDemoBrand.mockReset().mockResolvedValue(false);
  log.error.mockReset();
  const app = express();
  app.set('io', io);
  app.use(express.json());
  app.use((req, _res, next) => {
    req.log = log;
    next();
  });
  app.use('/api/internal/trigger-tracking', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/internal/trigger-tracking`;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const send = (body, secret = 'secret') =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
    body: JSON.stringify(body),
  });

describe('POST /api/internal/trigger-tracking', () => {
  it('starts the run it created, and the volume analysis with it', async () => {
    const since = '2026-10-29T10:00:00.000Z';
    const res = await send({ brandId: 'b1', since });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, jobId: 'job1', created: true });
    expect(startFirstRun).toHaveBeenCalledWith({ brandId: 'b1', since });
    // Ahead of the queue (job-runner.js).
    expect(runTrackingJob).toHaveBeenCalledWith('job1', io, { priority: true });
    expect(analyzeBrandVolumes).toHaveBeenCalledWith('b1', {
      onlyMissing: true,
      onProgress: expect.any(Function),
    });
  });

  it('claims the volume analysis, so the status read sees it going, until it ends', async () => {
    let finish;
    analyzeBrandVolumes.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await send({ brandId: 'b1' });

    expect(liveVolumeAnalysis('b1')).toEqual({ done: 0, total: 0 });
    analyzeBrandVolumes.mock.calls[0][1].onProgress({ done: 3, total: 15 });
    expect(liveVolumeAnalysis('b1')).toEqual({ done: 3, total: 15 });
    // A click on Analyze meanwhile finds it claimed.
    expect(claimVolumeAnalysis('b1')).toBe(false);

    finish([]);
    await vi.waitFor(() => expect(liveVolumeAnalysis('b1')).toBeUndefined());
  });

  it('starts no second volume analysis while one is going', async () => {
    expect(claimVolumeAnalysis('b2')).toBe(true);
    const res = await send({ brandId: 'b2' });

    expect(res.status).toBe(200);
    expect(runTrackingJob).toHaveBeenCalled();
    expect(analyzeBrandVolumes).not.toHaveBeenCalled();
    releaseVolumeAnalysis('b2');
  });

  it('hands back the run already started, and starts nothing more', async () => {
    startFirstRun.mockResolvedValue({ job: { id: 'job0' }, created: false });
    const res = await send({ brandId: 'b1' });

    expect(await res.json()).toEqual({ success: true, jobId: 'job0', created: false });
    expect(runTrackingJob).not.toHaveBeenCalled();
    expect(analyzeBrandVolumes).not.toHaveBeenCalled();
  });

  it('keeps the run when the volume analysis fails', async () => {
    analyzeBrandVolumes.mockRejectedValue(new Error('volumes down'));
    const res = await send({ brandId: 'b1' });

    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(log.error).toHaveBeenCalled());
  });

  it.each([
    ['no brand', {}],
    ['an empty brand', { brandId: '' }],
    ['a time that is not ISO', { brandId: 'b1', since: 'yesterday' }],
  ])('refuses %s with 400, starting nothing', async (_name, body) => {
    const res = await send(body);

    expect(res.status).toBe(400);
    expect(startFirstRun).not.toHaveBeenCalled();
  });

  it('refuses a demo brand with 402, starting nothing', async () => {
    isDemoBrand.mockResolvedValue(true);
    const res = await send({ brandId: 'demo' });

    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: 'demo_brand' });
    expect(isDemoBrand).toHaveBeenCalledWith('demo');
    expect(startFirstRun).not.toHaveBeenCalled();
    expect(analyzeBrandVolumes).not.toHaveBeenCalled();
  });

  it('refuses a caller without the secret', async () => {
    const res = await send({ brandId: 'b1' }, 'wrong');

    expect(res.status).toBe(401);
    expect(startFirstRun).not.toHaveBeenCalled();
  });

  it('answers 500 when the jobs cannot be read', async () => {
    startFirstRun.mockRejectedValue(new Error('Failed to read tracking jobs: timeout'));
    const res = await send({ brandId: 'b1' });

    expect(res.status).toBe(500);
    expect(runTrackingJob).not.toHaveBeenCalled();
  });

  it('checks the bearer secret in constant time', async () => {
    const spy = vi.spyOn(crypto, 'timingSafeEqual');
    try {
      expect((await send({ brandId: 'b1' }, 'secreu')).status).toBe(401);
      expect((await send({ brandId: 'b1' }, 'secret')).status).toBe(200);
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });

  it('no internal CRON_SECRET check compares with !==', () => {
    for (const file of [
      '../server.js',
      './internal-trigger-tracking.js',
      './internal-chat-pages.js',
    ]) {
      const src = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(src, file).not.toMatch(/!==\s*process\.env\.CRON_SECRET/);
    }
  });
});
