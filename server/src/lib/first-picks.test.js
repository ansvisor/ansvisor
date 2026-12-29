import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));

const {
  FIRST_PICKS_DELAY_MS,
  FIRST_PICKS_GOAL,
  FIRST_PICKS_GOAL_RUNS,
  FIRST_PICKS_RUNS,
  queueFirstPicks,
  runFirstPicks,
} = await import('./first-picks.js');

const CREATED = '2026-12-27T09:00:00.000Z';
let deps;
beforeEach(() => {
  deps = {
    stopReasons: vi.fn(async () => () => null),
    isFirstDay: vi.fn(async () => true),
    activePromptIds: vi.fn(async () => ['p1', 'p2']),
    withoutAnswers: vi.fn(async () => ['p2']),
    laterRuns: vi.fn(async () => 0),
    brandCreatedAt: vi.fn(async () => CREATED),
    startFirstRun: vi.fn(async () => ({ job: { id: 'first' }, created: true })),
    createJob: vi.fn(async () => ({ id: 'later' })),
  };
});

describe('runFirstPicks', () => {
  it("starts the brand's first run, ahead of the queue, with its first picks", async () => {
    expect(await runFirstPicks('b1', deps)).toEqual({ jobId: 'first', priority: true });
    expect(deps.startFirstRun).toHaveBeenCalledWith({ brandId: 'b1', since: CREATED });
    expect(deps.createJob).not.toHaveBeenCalled();
  });

  it('asks only the prompts without answers once the first run was started', async () => {
    deps.startFirstRun.mockResolvedValue({ job: { id: 'first' }, created: false });
    expect(await runFirstPicks('b1', deps)).toEqual({ jobId: 'later', priority: false });
    expect(deps.createJob).toHaveBeenCalledWith({
      type: 'tracking',
      brandId: 'b1',
      data: { brandId: 'b1', promptIds: ['p2'], immediate: true, firstPicks: true },
      maxAttempts: 3,
    });
  });

  it('starts nothing with every prompt answered, or the day’s runs used', async () => {
    deps.startFirstRun.mockResolvedValue({ job: { id: 'first' }, created: false });
    deps.laterRuns.mockResolvedValue(FIRST_PICKS_RUNS);
    expect(await runFirstPicks('b1', deps)).toEqual({ skipped: 'enough_runs' });
    deps.withoutAnswers.mockResolvedValue([]);
    expect(await runFirstPicks('b1', deps)).toEqual({ skipped: 'answered' });
    expect(deps.createJob).not.toHaveBeenCalled();
  });

  it('starts nothing for a stopped brand, after the first day, or with no prompt left', async () => {
    deps.stopReasons.mockResolvedValueOnce(() => 'brand_paused');
    expect(await runFirstPicks('b1', deps)).toEqual({ skipped: 'brand_paused' });
    deps.isFirstDay.mockResolvedValueOnce(false);
    expect(await runFirstPicks('b1', deps)).toEqual({ skipped: 'not_first_day' });
    // A run of nothing would pass for the first one, and hold it back.
    deps.activePromptIds.mockResolvedValueOnce([]);
    expect(await runFirstPicks('b1', deps)).toEqual({ skipped: 'no_prompts' });
    expect(deps.startFirstRun).not.toHaveBeenCalled();
  });
});

describe('runFirstPicks after the first day, toward the first 25', () => {
  const day = (n) => ({ untilGoal: true, now: Date.parse(CREATED) + n * 24 * 60 * 60 * 1000 });
  beforeEach(() => {
    deps.isFirstDay.mockResolvedValue(false);
    deps.startFirstRun.mockResolvedValue({ job: { id: 'first' }, created: false });
  });

  it('asks the new ones for two weeks', async () => {
    expect(await runFirstPicks('b1', deps, day(3))).toEqual({ jobId: 'later', priority: false });
    expect(deps.createJob.mock.calls[0][0].data.promptIds).toEqual(['p2']);
    expect(await runFirstPicks('b1', deps, day(14))).toEqual({ skipped: 'not_new' });
  });

  it('leaves them to the night past 25 prompts, or once its runs are used', async () => {
    const ids = (n) => Array.from({ length: n }, (_, i) => `p${i}`);
    deps.activePromptIds.mockResolvedValue(ids(FIRST_PICKS_GOAL + 1));
    expect(await runFirstPicks('b1', deps, day(1))).toEqual({ skipped: 'past_goal' });
    deps.activePromptIds.mockResolvedValue(ids(FIRST_PICKS_GOAL));
    deps.laterRuns.mockResolvedValue(FIRST_PICKS_RUNS);
    expect(await runFirstPicks('b1', deps, day(1))).toEqual({ jobId: 'later', priority: false });
    deps.laterRuns.mockResolvedValue(FIRST_PICKS_GOAL_RUNS);
    expect(await runFirstPicks('b1', deps, day(1))).toEqual({ skipped: 'enough_runs' });
  });
});

describe('queueFirstPicks', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('takes the picks made close together in one run', async () => {
    const run = vi.fn();
    queueFirstPicks('b1', { run, deps });
    await vi.advanceTimersByTimeAsync(FIRST_PICKS_DELAY_MS - 1);
    queueFirstPicks('b1', { run, deps });
    await vi.advanceTimersByTimeAsync(FIRST_PICKS_DELAY_MS - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('first', { priority: true });
  });

  it('keeps a pick toward the first 25 when another add follows it', async () => {
    deps.isFirstDay.mockResolvedValue(false);
    deps.brandCreatedAt.mockResolvedValue(new Date().toISOString());
    const run = vi.fn();
    queueFirstPicks('b1', { run, deps, untilGoal: true });
    queueFirstPicks('b1', { run, deps });
    await vi.advanceTimersByTimeAsync(FIRST_PICKS_DELAY_MS);
    expect(run).toHaveBeenCalledTimes(1);
    // The next ask starts over.
    queueFirstPicks('b1', { run, deps });
    await vi.advanceTimersByTimeAsync(FIRST_PICKS_DELAY_MS);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs nothing when there is nothing to ask, or a read fails', async () => {
    const run = vi.fn();
    deps.activePromptIds.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('down'));
    for (const brand of ['b1', 'b2']) queueFirstPicks(brand, { run, deps });
    await vi.advanceTimersByTimeAsync(FIRST_PICKS_DELAY_MS);
    expect(run).not.toHaveBeenCalled();
  });
});
