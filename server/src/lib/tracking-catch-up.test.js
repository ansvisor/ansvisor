import { describe, expect, it, vi } from 'vitest';

/**
 * Missing answers caught up the same day (00692): failed jobs asked again
 * about 20 minutes later, at most twice, and the day's run once more a
 * couple of hours after it finished, never a cell that has an answer or a
 * search with no AI Overview.
 */

vi.mock('../config/supabase.js', () => ({ default: {} }));

const { catchUpEnabled, catchUpSkips, missKey, runCatchUpPass, runRetryPass, CATCH_UP_AFTER_MS } =
  await import('./tracking-catch-up.js');
const { answerKey } = await import('./answered-today.js');
const { missReasonOf } = await import('./tracking-misses.js');

const key = (promptId, platform, region = null) => answerKey({ promptId, platform, region });

describe('which cells a catch-up run leaves out', () => {
  it('a retry asks its own cells only', () => {
    const skip = catchUpSkips({ kind: 'retry', cells: [key('p1', 'gemini-web', 'TR')] }, []);
    expect(skip(key('p1', 'gemini-web', 'TR'))).toBe(false);
    expect(skip(key('p1', 'chatgpt-web', 'TR'))).toBe(true);
    expect(skip(key('p2', 'gemini-web', 'TR'))).toBe(true);
  });

  it('the day pass never asks a result again: no AI Overview, another country', () => {
    const skip = catchUpSkips({ kind: 'day' }, [
      { prompt_id: 'p1', platform: 'google-aio', region: '', reason: 'no_overview' },
      { prompt_id: 'p2', platform: 'gemini-web', region: 'DE', reason: 'wrong_location' },
      { prompt_id: 'p3', platform: 'chatgpt-web', region: '', reason: 'failed' },
    ]);
    expect(skip(key('p1', 'google-aio'))).toBe(true);
    expect(skip(key('p2', 'gemini-web', 'DE'))).toBe(true);
    expect(skip(key('p3', 'chatgpt-web'))).toBe(false);
    // An empty cell nothing was kept for (it never came back) is asked.
    expect(skip(key('p4', 'google-aimode', 'US'))).toBe(false);
  });

  it('asks an AI Overviews cell again only when its job failed', () => {
    const skip = catchUpSkips({ kind: 'day' }, [
      { prompt_id: 'p1', platform: 'google-aio', region: 'US', reason: 'failed' },
    ]);
    expect(skip(key('p1', 'google-aio', 'US'))).toBe(false);
    // Cloro sends nothing back when there is no overview: not asked.
    expect(skip(key('p2', 'google-aio', 'US'))).toBe(true);
  });

  it('keys a kept cell as the worker keys today’s answers', () => {
    expect(missKey({ prompt_id: 'p1', platform: 'gemini-web', region: '' })).toBe(
      key('p1', 'gemini-web', null),
    );
    expect(missKey({ prompt_id: 'p1', platform: 'gemini-web', region: 'TR~ISTANBUL' })).toBe(
      key('p1', 'gemini-web', 'TR~ISTANBUL'),
    );
  });
});

describe('why a cell stayed empty', () => {
  it('reads the provider’s errors', () => {
    expect(missReasonOf(Object.assign(new Error('no overview'), { noAnswer: true }))).toBe(
      'no_overview',
    );
    expect(missReasonOf(Object.assign(new Error('DE'), { wrongLocation: true }))).toBe(
      'wrong_location',
    );
    expect(missReasonOf(Object.assign(new Error('x'), { taskFailed: true }))).toBe('failed');
    expect(missReasonOf(new Error('timed out'))).toBe('failed');
  });
});

describe('the retry pass', () => {
  const now = new Date('2026-12-24T03:30:00Z');
  const cells = [
    { prompt_id: 'p1', platform: 'gemini-web', region: 'TR' },
    { prompt_id: 'p1', platform: 'google-aimode', region: 'TR' },
    { prompt_id: 'p2', platform: 'chatgpt-web', region: '' },
  ];

  it('queues one job a brand with its failed cells and their prompts', async () => {
    const queue = vi.fn(async () => {});
    const claim = vi.fn(async () => cells);
    const stats = await runRetryPass({
      now,
      queue,
      listBrands: async () => ['b1'],
      claim,
      state: async () => 'go',
    });
    expect(claim).toHaveBeenCalledWith('b1', now);
    expect(queue).toHaveBeenCalledWith(
      'b1',
      {
        kind: 'retry',
        cells: [
          key('p1', 'gemini-web', 'TR'),
          key('p1', 'google-aimode', 'TR'),
          key('p2', 'chatgpt-web'),
        ],
      },
      ['p1', 'p2'],
    );
    expect(stats).toMatchObject({ brands: 1, queued: 1, cells: 3 });
  });

  it('leaves a busy brand’s retries for the next pass', async () => {
    const queue = vi.fn();
    const claim = vi.fn();
    const stats = await runRetryPass({
      now,
      queue,
      listBrands: async () => ['b1'],
      claim,
      state: async () => 'busy',
    });
    expect(claim).not.toHaveBeenCalled();
    expect(queue).not.toHaveBeenCalled();
    expect(stats.busy).toBe(1);
  });

  it('drops the retries of a brand that isn’t tracked (paused, unpaid)', async () => {
    const queue = vi.fn();
    const claim = vi.fn(async () => cells);
    const stats = await runRetryPass({
      now,
      queue,
      listBrands: async () => ['b1'],
      claim,
      state: async () => 'stop',
    });
    expect(claim).toHaveBeenCalled();
    expect(queue).not.toHaveBeenCalled();
    expect(stats.stopped).toBe(1);
  });

  it('goes on to the next brand when one fails', async () => {
    const queue = vi.fn(async () => {});
    const stats = await runRetryPass({
      now,
      queue,
      listBrands: async () => ['b1', 'b2'],
      claim: async (brandId) => {
        if (brandId === 'b1') throw new Error('boom');
        return cells.slice(0, 1);
      },
      state: async () => 'go',
    });
    expect(queue).toHaveBeenCalledOnce();
    expect(stats).toMatchObject({ failed: 1, queued: 1 });
  });
});

describe('the day’s catch-up pass', () => {
  const run = {
    id: 'r1',
    brand_id: 'b1',
    started_at: '2026-12-24T03:00:00.000+00:00',
    completed_at: '2026-12-24T04:00:00.000+00:00',
  };

  it('asks the day’s run once more, as that run read its prompts', async () => {
    const queue = vi.fn(async () => {});
    const claimRun = vi.fn(async () => true);
    const stats = await runCatchUpPass({
      now: new Date('2026-12-24T06:40:00Z'),
      queue,
      listRuns: async () => [run],
      claimRun,
      state: async () => 'go',
    });
    expect(queue).toHaveBeenCalledWith('b1', { kind: 'day', askedBefore: run.started_at });
    expect(stats).toMatchObject({ runs: 1, queued: 1 });
  });

  it('queues a run once: a run another pass took is left', async () => {
    const queue = vi.fn();
    await runCatchUpPass({
      now: new Date('2026-12-24T06:40:00Z'),
      queue,
      listRuns: async () => [run],
      claimRun: async () => false,
      state: async () => 'go',
    });
    expect(queue).not.toHaveBeenCalled();
  });

  it('waits while the brand has a run going, and marks a stopped brand’s run done', async () => {
    const queue = vi.fn();
    const claimRun = vi.fn(async () => true);
    const busy = await runCatchUpPass({
      now: new Date('2026-12-24T06:40:00Z'),
      queue,
      listRuns: async () => [run],
      claimRun,
      state: async () => 'busy',
    });
    expect(claimRun).not.toHaveBeenCalled();
    expect(busy.busy).toBe(1);
    const stopped = await runCatchUpPass({
      now: new Date('2026-12-24T06:40:00Z'),
      queue,
      listRuns: async () => [run],
      claimRun,
      state: async () => 'stop',
    });
    expect(claimRun).toHaveBeenCalledOnce();
    expect(queue).not.toHaveBeenCalled();
    expect(stopped.stopped).toBe(1);
  });

  it('never runs in the three UTC hours before midnight', async () => {
    const listRuns = vi.fn(async () => [run]);
    const stats = await runCatchUpPass({
      now: new Date('2026-12-24T22:40:00Z'),
      queue: vi.fn(),
      listRuns,
    });
    expect(listRuns).not.toHaveBeenCalled();
    expect(stats.runs).toBe(0);
  });

  it('waits two hours after the run, so its retries are done first', () => {
    expect(CATCH_UP_AFTER_MS).toBe(2 * 60 * 60_000);
  });
});

describe('TRACKING_CATCH_UP', () => {
  it('is on unless set to off', () => {
    expect(catchUpEnabled({})).toBe(true);
    expect(catchUpEnabled({ TRACKING_CATCH_UP: '' })).toBe(true);
    expect(catchUpEnabled({ TRACKING_CATCH_UP: ' OFF ' })).toBe(false);
  });
});
