import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A tracking run in webhook mode gives its slot back once only its answers
 * are left to wait for (2026-12-15), and waits for them as one of at most
 * TRACKING_DRAINING_MAX draining runs. One slot and two draining places
 * here, so every step is visible.
 */

const manager = vi.hoisted(() => ({
  cancelClaimedJob: vi.fn(),
  cancelWaitingJob: vi.fn(),
  claimWaitingJob: vi.fn(),
  listWaitingJobs: vi.fn(),
  getJob: vi.fn(),
  completeJob: vi.fn(),
  failJob: vi.fn(),
  updateJobProgress: vi.fn(),
  registerActiveJob: vi.fn(),
  unregisterActiveJob: vi.fn(),
}));
const processTrackingJob = vi.hoisted(() => vi.fn());

vi.mock('./job-manager.js', () => manager);
// A retry sets its job back to waiting itself.
vi.mock('../config/supabase.js', () => ({
  default: { from: () => ({ update: () => ({ eq: async () => ({ error: null }) }) }) },
}));
vi.mock('./active-subscriptions.js', () => ({
  PAUSED_BRAND_REASON: 'brand_paused',
  brandStopReasons: vi.fn(async () => () => null),
  brandStopReason: vi.fn(async () => null),
}));
vi.mock('../workers/tracking-worker.js', () => ({ processTrackingJob }));
vi.mock('../workers/content-worker.js', () => ({ processContentJob: vi.fn() }));
vi.mock('./pulse/engine.js', () => ({ generatePulseForBrand: vi.fn() }));
vi.mock('./slack/drops.js', () => ({ runSlackDrops: vi.fn() }));
vi.mock('./signals/pass.js', () => ({ runFirstSignalPass: vi.fn(), runSignalPass: vi.fn() }));
vi.mock('./first-results-email.js', () => ({ sendFirstResultsEmail: vi.fn() }));
vi.mock('./core-loop-events.js', () => ({ captureWorkspaceEvent: vi.fn() }));
vi.mock('./socket-rooms.js', () => ({ emitToBrand: vi.fn() }));
vi.mock('./logger.js', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.stubEnv('TRACKING_CONCURRENCY', '1');
vi.stubEnv('TRACKING_DRAINING_MAX', '2');
const { runTrackingJob, recoverWaitingJobs, trackingSlotCounts } = await import('./job-runner.js');

/** The runs in flight, by brand: each finishes, fails or gives its slot back when told. */
let runs;

const flush = () => vi.advanceTimersByTimeAsync(0);
const started = () => processTrackingJob.mock.calls.map(([opts]) => opts.brandId);
const run = (id) => runs.get(`brand-${id}`);

/** Finish every run, the ones still waiting for a slot included. */
async function finishAll() {
  for (let i = 0; i < 10; i++) {
    for (const { finish } of runs.values()) finish();
    await vi.advanceTimersByTimeAsync(5000);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const fn of Object.values(manager)) fn.mockReset();
  runs = new Map();
  processTrackingJob.mockReset().mockImplementation(
    ({ brandId, job }) =>
      new Promise((resolve, reject) => {
        runs.set(brandId, {
          job,
          finish: () => resolve({ resultCount: 0, stamped: false }),
          fail: (err) => reject(err),
        });
      }),
  );
  manager.claimWaitingJob.mockImplementation(async (id) => {
    await Promise.resolve();
    return {
      id,
      attempts: 1,
      max_attempts: 3,
      data: { brandId: `brand-${id}`, ...(id.startsWith('paid') ? { afterPayment: true } : {}) },
    };
  });
});

// Every test ends with nothing held, or the next one starts with slots taken.
afterEach(async () => {
  await finishAll();
  expect(trackingSlotCounts()).toEqual({ active: 0, draining: 0, waitingToDrain: 0 });
  vi.useRealTimers();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('a tracking run that gives its slot back', () => {
  it('frees the slot once it has only answers to wait for, and the next brand starts', async () => {
    runTrackingJob('a');
    runTrackingJob('b');
    await flush();
    expect(started()).toEqual(['brand-a']);
    expect(trackingSlotCounts()).toEqual({ active: 1, draining: 0, waitingToDrain: 0 });

    run('a').job.releaseSlot();
    expect(trackingSlotCounts()).toEqual({ active: 0, draining: 1, waitingToDrain: 0 });

    // b starts while a still waits for its answers.
    await vi.advanceTimersByTimeAsync(5000);
    expect(started()).toEqual(['brand-a', 'brand-b']);
    expect(trackingSlotCounts()).toEqual({ active: 1, draining: 1, waitingToDrain: 0 });

    run('a').finish();
    await flush();
    expect(trackingSlotCounts()).toEqual({ active: 1, draining: 0, waitingToDrain: 0 });
  });

  it('keeps the slot to the end when it never gives it back, as a polling run does', async () => {
    runTrackingJob('poll');
    runTrackingJob('next');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(started()).toEqual(['brand-poll']);

    run('poll').finish();
    await vi.advanceTimersByTimeAsync(5000);
    expect(started()).toEqual(['brand-poll', 'brand-next']);
  });

  it('gives it back once, however often it is asked to, and not again after the run', async () => {
    runTrackingJob('twice');
    await flush();
    run('twice').job.releaseSlot();
    run('twice').job.releaseSlot();
    expect(trackingSlotCounts()).toEqual({ active: 0, draining: 1, waitingToDrain: 0 });

    run('twice').finish();
    await flush();
    run('twice').job.releaseSlot();
    expect(trackingSlotCounts()).toEqual({ active: 0, draining: 0, waitingToDrain: 0 });
  });

  it('gives its draining place back when it fails, and its retry takes a new slot', async () => {
    manager.getJob.mockResolvedValue({ attempts: 1, max_attempts: 3 });
    runTrackingJob('fails');
    await flush();
    run('fails').job.releaseSlot();
    run('fails').fail(new Error('database down'));
    await vi.waitFor(() =>
      expect(trackingSlotCounts()).toEqual({ active: 0, draining: 0, waitingToDrain: 0 }),
    );
    expect(manager.failJob).toHaveBeenCalledWith('fails', 'database down');

    // The retry waits attempts × 30 s, then runs in a slot of its own.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(started()).toEqual(['brand-fails', 'brand-fails']);
    expect(trackingSlotCounts()).toEqual({ active: 1, draining: 0, waitingToDrain: 0 });
  });

  it('gives its draining place back when it fails for good', async () => {
    manager.getJob.mockResolvedValue({ attempts: 3, max_attempts: 3 });
    runTrackingJob('last-try');
    await flush();
    run('last-try').job.releaseSlot();
    run('last-try').fail(new Error('database down'));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(started()).toEqual(['brand-last-try']);
    expect(trackingSlotCounts()).toEqual({ active: 0, draining: 0, waitingToDrain: 0 });
  });

  it('gives its draining place back when it is cancelled', async () => {
    runTrackingJob('cancelled');
    await flush();
    run('cancelled').job.releaseSlot();
    const [[, controller]] = manager.registerActiveJob.mock.calls;
    controller.abort();
    run('cancelled').fail(new Error('aborted'));
    await flush();

    expect(manager.failJob).not.toHaveBeenCalled();
    expect(trackingSlotCounts()).toEqual({ active: 0, draining: 0, waitingToDrain: 0 });
  });

  it('keeps its run chain while it drains, so the recovery sweep does not start it again', async () => {
    runTrackingJob('draining');
    await flush();
    run('draining').job.releaseSlot();

    manager.listWaitingJobs.mockResolvedValue([
      { id: 'draining', type: 'tracking', brand_id: 'brand-draining', data: {} },
    ]);
    expect(await recoverWaitingJobs()).toBe(0);
    expect(manager.claimWaitingJob).toHaveBeenCalledTimes(1);
  });
});

describe('the draining cap (TRACKING_DRAINING_MAX)', () => {
  it('keeps a run in its slot while every draining place is taken, until one frees', async () => {
    for (const id of ['a', 'b', 'c', 'd']) runTrackingJob(id);
    await flush();
    run('a').job.releaseSlot();
    await vi.advanceTimersByTimeAsync(5000);
    run('b').job.releaseSlot();
    await vi.advanceTimersByTimeAsync(5000);
    expect(started()).toEqual(['brand-a', 'brand-b', 'brand-c']);

    // Both places taken: c is ready to wait, but keeps its slot, and d waits.
    run('c').job.releaseSlot();
    expect(trackingSlotCounts()).toEqual({ active: 1, draining: 2, waitingToDrain: 1 });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(started()).not.toContain('brand-d');

    // a's answers are in: c takes its place, and d its slot.
    run('a').finish();
    await flush();
    expect(trackingSlotCounts()).toEqual({ active: 0, draining: 2, waitingToDrain: 0 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(started()).toContain('brand-d');
  });

  it('gives the slot back when a run ends while it waits for a draining place', async () => {
    for (const id of ['a', 'b', 'c']) runTrackingJob(id);
    await flush();
    run('a').job.releaseSlot();
    await vi.advanceTimersByTimeAsync(5000);
    run('b').job.releaseSlot();
    await vi.advanceTimersByTimeAsync(5000);
    run('c').job.releaseSlot();
    expect(trackingSlotCounts()).toEqual({ active: 1, draining: 2, waitingToDrain: 1 });

    run('c').finish();
    await flush();
    expect(trackingSlotCounts()).toEqual({ active: 0, draining: 2, waitingToDrain: 0 });

    // A place that frees later goes to no one.
    run('a').finish();
    await flush();
    expect(trackingSlotCounts()).toEqual({ active: 0, draining: 1, waitingToDrain: 0 });
  });
});

describe('the first run after a payment, beside draining runs', () => {
  it('still takes a freed slot ahead of the regular runs', async () => {
    // night-1 holds the one slot, paid-1 its extra slot; paid-2 and night-2 wait.
    runTrackingJob('night-1');
    await flush();
    runTrackingJob('paid-1', undefined, { priority: true });
    await flush();
    runTrackingJob('night-2');
    runTrackingJob('paid-2', undefined, { priority: true });
    await flush();
    expect(started()).toEqual(['brand-night-1', 'brand-paid-1']);

    // night-1 waits for its answers outside its slot: paid-2 takes it, and
    // night-2 steps aside while a first run waits.
    run('night-1').job.releaseSlot();
    await vi.advanceTimersByTimeAsync(1000);
    expect(started()).toEqual(['brand-night-1', 'brand-paid-1', 'brand-paid-2']);
    expect(processTrackingJob.mock.calls.at(-1)[0].lane).toEqual({
      priority: true,
      key: 'paid-2',
    });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(started()).not.toContain('brand-night-2');
  });
});
