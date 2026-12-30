import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * The web app's ask, once it has saved prompts: their keyword analysis
 * within minutes. Answers before the run, with the shared cron secret only.
 */

const queueNewPromptVolumes = vi.fn();
vi.mock('../lib/new-prompt-volumes.js', () => ({
  queueNewPromptVolumes: (...args) => queueNewPromptVolumes(...args),
}));
const queueFirstPicks = vi.fn();
vi.mock('../lib/first-picks.js', () => ({
  queueFirstPicks: (...args) => queueFirstPicks(...args),
}));
const runTrackingJob = vi.fn();
vi.mock('../lib/job-runner.js', () => ({
  runTrackingJob: (...args) => runTrackingJob(...args),
}));

const { default: router } = await import('./internal-new-prompt-volumes.js');

const BRAND = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const log = { error: vi.fn() };
let server;
let url;

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', 'secret');
  queueNewPromptVolumes.mockReset().mockResolvedValue({ queued: true });
  queueFirstPicks.mockReset();
  runTrackingJob.mockReset();
  log.error.mockReset();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => ((req.log = log), next()));
  app.use('/api/internal/new-prompt-volumes', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/api/internal/new-prompt-volumes`;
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

describe('POST /api/internal/new-prompt-volumes', () => {
  it('queues the brand’s analysis and answers 202 before it runs', async () => {
    const res = await post({ brandId: BRAND });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ success: true, queued: true });
    expect(queueNewPromptVolumes).toHaveBeenCalledWith(BRAND);
  });

  it('asks a first day’s picks too, only when told they are picks', async () => {
    await post({ brandId: BRAND });
    expect(queueFirstPicks).not.toHaveBeenCalled();
    // Whatever the analysis says: the picks are asked anyway.
    queueNewPromptVolumes.mockResolvedValue({ queued: false, reason: 'off' });
    await post({ brandId: BRAND, firstPicks: true });
    expect(queueFirstPicks).toHaveBeenCalledWith(BRAND, { run: expect.any(Function) });
    queueFirstPicks.mock.calls[0][1].run('job1', { priority: true });
    expect(runTrackingJob).toHaveBeenCalledWith('job1', undefined, { priority: true });
  });

  it('passes on that they count toward the first 25', async () => {
    await post({ brandId: BRAND, firstPicks: true, untilGoal: true });
    expect(queueFirstPicks).toHaveBeenCalledWith(BRAND, {
      run: expect.any(Function),
      untilGoal: true,
    });
  });

  it('says why nothing was queued', async () => {
    queueNewPromptVolumes.mockResolvedValue({ queued: false, reason: 'brand_paused' });
    const res = await post({ brandId: BRAND });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ success: true, queued: false, reason: 'brand_paused' });
  });

  it('refuses a caller without the secret, and a brand id that isn’t one', async () => {
    expect((await post({ brandId: BRAND }, 'wrong')).status).toBe(401);
    expect((await post({ brandId: BRAND }, null)).status).toBe(401);
    expect((await post({ brandId: 'b1' })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect(queueNewPromptVolumes).not.toHaveBeenCalled();
  });

  it('answers 500 when the brand can’t be read', async () => {
    queueNewPromptVolumes.mockRejectedValue(new Error('brands read: down'));
    const res = await post({ brandId: BRAND });
    expect(res.status).toBe(500);
    expect(log.error).toHaveBeenCalled();
  });
});
