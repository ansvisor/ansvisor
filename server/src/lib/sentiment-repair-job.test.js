import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The sentiment repair as a job in the server, started from the staff's
 * Sentiment page: a count or a run, one at a time, kept in memory with its
 * totals and lines, the next run carrying on from the last one's progress.
 */

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./brand-aliases-read.js', () => ({ readBrandAliases: vi.fn() }));
vi.mock('./insights-rollups.js', () => ({ refreshBrandDays: vi.fn() }));
vi.mock('./sentiment.js', () => ({
  analyzeSentimentStrict: vi.fn(),
  failureReason: (err) => String(err?.message ?? err).split('\n')[0],
}));

const { JOBS_KEPT, KEPT_LINES, sentimentRepairJobs } = await import('./sentiment-repair-job.js');

const NOW = Date.parse('2026-12-14T10:00:00Z');

/**
 * A run() that marks the progress it was handed, says a line, and waits
 * until released; then saves and returns `result`, or throws it.
 */
function heldRun(result = { checked: 2, positive: 1, unchanged: 1, stopped: null }) {
  // A release before the run waits lets it through when it gets there.
  const waiting = [];
  let released = 0;
  const gate = () => {
    if (released > 0) {
      released--;
      return Promise.resolve();
    }
    return new Promise((resolve) => waiting.push(resolve));
  };
  const runRepair = vi.fn(async (opts, deps) => {
    const state = await deps.progress.load();
    state.brands.b1 ??= { done: [] };
    state.brands.b1.done.push(`${opts.from}:${opts.dryRun ? 'count' : 'run'}`);
    deps.log('Re-analysing…');
    await deps.progress.save(state, { checked: 1 });
    await gate();
    if (result instanceof Error) throw result;
    deps.log('Done.');
    return result;
  });
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else released++;
  };
  return { runRepair, release };
}

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const range = (extra = {}) => ({
  from: '2026-12-12',
  to: '2026-12-14',
  maxCalls: 2000,
  startedBy: 'staff@example.com',
  ...extra,
});
const jobsOver = (runRepair) =>
  sentimentRepairJobs({
    runRepair,
    store: { name: 'store' },
    analyze: vi.fn(),
    now: () => NOW,
    log,
  });

/** Lets the job's awaits run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  log.info.mockClear();
  log.error.mockClear();
});

describe('sentimentRepairJobs', () => {
  it("keeps what a run's analyses cost, per model", async () => {
    const analyze = vi.fn(async (_text, _brand, { onUsage }) => {
      onUsage({
        model: 'google/gemini-3-flash-preview',
        inputTokens: 1000,
        outputTokens: 200,
        costUsd: 0.0011,
      });
      return { sentiment: 'positive', confidence: 0.9, reason: '' };
    });
    const runRepair = vi.fn(async (_opts, deps) => {
      await deps.analyze('first', { brandName: 'Acme' });
      await deps.analyze('second', { brandName: 'Acme' });
      return { checked: 2, positive: 2, stopped: null };
    });
    const jobs = sentimentRepairJobs({ runRepair, store: {}, analyze, now: () => NOW, log });

    jobs.start('run', range());
    await jobs.running();

    expect(jobs.jobs()[0].usage).toEqual({
      'google/gemini-3-flash-preview': {
        analyses: 2,
        inputTokens: 2000,
        outputTokens: 400,
        costUsd: expect.closeTo(0.0022, 10),
      },
    });
    expect(analyze).toHaveBeenCalledWith(
      'first',
      { brandName: 'Acme' },
      { onUsage: expect.any(Function) },
    );
  });

  it('starts a run in the background and logs who started it with the summary', async () => {
    const { runRepair, release } = heldRun();
    const jobs = jobsOver(runRepair);

    const { started, job } = jobs.start('run', range());

    expect(started).toBe(true);
    expect(job).toMatchObject({
      kind: 'run',
      status: 'running',
      startedBy: 'staff@example.com',
      from: '2026-12-12',
      to: '2026-12-14',
      maxCalls: 2000,
      startedAt: new Date(NOW).toISOString(),
    });
    expect(runRepair).toHaveBeenCalledWith(
      { from: '2026-12-12', to: '2026-12-14', brandId: null, dryRun: false, maxCalls: 2000 },
      expect.objectContaining({ store: { name: 'store' } }),
    );
    await settle();
    // While it runs: the totals so far and its lines.
    expect(jobs.jobs()[0]).toMatchObject({ totals: { checked: 1 }, lines: ['Re-analysing…'] });

    const running = jobs.running();
    release();
    await running;

    expect(jobs.jobs()[0]).toMatchObject({
      id: job.id,
      status: 'done',
      totals: { checked: 2, positive: 1, unchanged: 1, stopped: null },
      lines: ['Re-analysing…', 'Done.'],
      finishedAt: new Date(NOW).toISOString(),
    });
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: job.id, startedBy: 'staff@example.com', checked: 2 }),
      '[sentiment-repair] finished',
    );
    expect(jobs.running()).toBeNull();
  });

  it('never starts a second job, of either kind, while one runs', async () => {
    const { runRepair, release } = heldRun();
    const jobs = jobsOver(runRepair);

    const first = jobs.start('run', range());
    const second = jobs.start('run', range());
    const third = jobs.start('count', range());

    expect(second).toEqual({ started: false, job: first.job });
    expect(third.started).toBe(false);
    expect(runRepair).toHaveBeenCalledTimes(1);

    const running = jobs.running();
    release();
    await running;
    expect(jobs.start('count', range()).started).toBe(true);
  });

  it('carries the runs’ progress on to the next run, and a count reads it without keeping its own', async () => {
    const { runRepair, release } = heldRun();
    const jobs = jobsOver(runRepair);
    const finish = async () => {
      const running = jobs.running();
      release();
      await running;
    };

    jobs.start('run', range());
    await finish();
    jobs.start('count', range({ from: '2026-12-13' }));
    await finish();
    jobs.start('run', range({ from: '2026-12-14' }));
    await settle();

    // The third job was handed what the first run kept, and nothing of the count.
    const [, deps] = runRepair.mock.calls[2];
    expect(await deps.progress.load()).toEqual({
      brands: { b1: { done: ['2026-12-12:run', '2026-12-14:run'] } },
    });
    expect(runRepair.mock.calls[1][0]).toMatchObject({ dryRun: true });
    await finish();
  });

  it('marks the job failed, with the reason, when the run throws', async () => {
    const { runRepair, release } = heldRun(new Error('connection reset\n  at x.js:1'));
    const jobs = jobsOver(runRepair);

    jobs.start('run', range());
    const running = jobs.running();
    release();
    await running;

    expect(jobs.jobs()[0]).toMatchObject({
      status: 'failed',
      error: 'connection reset',
      lines: ['Re-analysing…', 'Failed: connection reset'],
    });
    expect(log.error).toHaveBeenCalled();
    expect(jobs.running()).toBeNull();
  });

  it(`keeps the last ${JOBS_KEPT} jobs, latest first, and the last ${KEPT_LINES} lines of each`, async () => {
    const runRepair = vi.fn(async (_opts, deps) => {
      for (let i = 1; i <= KEPT_LINES + 5; i++) deps.log(`line ${i}`);
      return { toCheck: 3 };
    });
    const jobs = jobsOver(runRepair);

    for (let i = 0; i < JOBS_KEPT + 2; i++) {
      jobs.start('count', range());
      await jobs.running();
    }

    const kept = jobs.jobs();
    expect(kept).toHaveLength(JOBS_KEPT);
    expect(kept[0].lines).toHaveLength(KEPT_LINES);
    expect(kept[0].lines[0]).toBe('line 6');
    expect(kept[0].lines.at(-1)).toBe(`line ${KEPT_LINES + 5}`);
  });

  it('hands out copies: the status read never changes a job', async () => {
    const { runRepair, release } = heldRun();
    const jobs = jobsOver(runRepair);
    const { job } = jobs.start('run', range());
    await settle();

    job.status = 'done';
    jobs.jobs()[0].lines.push('x');

    expect(jobs.jobs()[0].status).toBe('running');
    expect(jobs.jobs()[0].lines).toEqual(['Re-analysing…']);
    const running = jobs.running();
    release();
    await running;
  });
});
