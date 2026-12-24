import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Answers outside a stamped run (Track now, a prompt analyzed when added, a
 * late answer): the brand's days refreshed within a minute, and at once when
 * the batch is in, never once per answer.
 */

const runs = vi.hoisted(() => ({ inProgress: [], error: null, reads: 0 }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => {
      let since = null;
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        gte: (_col, value) => {
          since = value;
          return chain;
        },
        limit: async () => {
          runs.reads++;
          const rows = runs.inProgress.filter(
            (r) => !since || !r.started_at || r.started_at >= since,
          );
          return { data: runs.error ? null : rows, error: runs.error };
        },
      };
      return chain;
    },
  },
}));
const refreshBrandDays = vi.fn();
vi.mock('./insights-rollups.js', async (importOriginal) => ({
  utcDay: (await importOriginal()).utcDay,
  refreshBrandDays: (...a) => refreshBrandDays(...a),
}));

const {
  OUT_OF_RUN_REFRESH_MS,
  flushOutOfRunRollups,
  noteAnswerOutsideRun,
  noteOutOfRunAnswer,
  resetOutOfRunRollups,
} = await import('./out-of-run-rollups.js');

const ALL = { insights: true, citations: true, mentions: true, perception: true };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
  resetOutOfRunRollups();
  runs.inProgress = [];
  runs.error = null;
  runs.reads = 0;
  refreshBrandDays.mockReset().mockResolvedValue(ALL);
});

afterEach(() => {
  resetOutOfRunRollups();
  vi.useRealTimers();
});

describe('out-of-run rollups', () => {
  it('refreshes a batch once when it is in, from its first day through today', async () => {
    noteOutOfRunAnswer('b1', '2026-12-01T09:58:00Z');
    noteOutOfRunAnswer('b1', '2026-11-30T23:59:00Z');
    noteOutOfRunAnswer('b1');

    expect(await flushOutOfRunRollups('b1')).toBe(true);
    expect(refreshBrandDays).toHaveBeenCalledTimes(1);
    expect(refreshBrandDays).toHaveBeenCalledWith('b1', '2026-11-30', '2026-12-01');

    // Nothing left: the minute's timer is gone, and a second flush has nothing to do.
    await vi.advanceTimersByTimeAsync(OUT_OF_RUN_REFRESH_MS * 2);
    expect(await flushOutOfRunRollups('b1')).toBe(false);
    expect(refreshBrandDays).toHaveBeenCalledTimes(1);
  });

  it('refreshes within a minute without a flush, at most once a minute while answers land', async () => {
    noteOutOfRunAnswer('b1');
    await vi.advanceTimersByTimeAsync(OUT_OF_RUN_REFRESH_MS - 1);
    expect(refreshBrandDays).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refreshBrandDays).toHaveBeenCalledTimes(1);

    // Ten answers over the next half minute: one more refresh, a minute after the first of them.
    for (let i = 0; i < 10; i++) {
      noteOutOfRunAnswer('b1');
      await vi.advanceTimersByTimeAsync(3_000);
    }
    expect(refreshBrandDays).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(OUT_OF_RUN_REFRESH_MS);
    expect(refreshBrandDays).toHaveBeenCalledTimes(2);
  });

  it('keeps brands apart', async () => {
    noteOutOfRunAnswer('b1');
    noteOutOfRunAnswer('b2');
    await flushOutOfRunRollups('b1');
    expect(refreshBrandDays.mock.calls.map(([brandId]) => brandId)).toEqual(['b1']);
    await vi.advanceTimersByTimeAsync(OUT_OF_RUN_REFRESH_MS);
    expect(refreshBrandDays.mock.calls.map(([brandId]) => brandId)).toEqual(['b1', 'b2']);
  });

  it('flushes after a refresh already running, with the answers noted meanwhile', async () => {
    let finish;
    refreshBrandDays.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(ALL);
        }),
    );
    noteOutOfRunAnswer('b1');
    await vi.advanceTimersByTimeAsync(OUT_OF_RUN_REFRESH_MS);
    expect(refreshBrandDays).toHaveBeenCalledTimes(1);

    noteOutOfRunAnswer('b1');
    const flushed = flushOutOfRunRollups('b1');
    finish();
    expect(await flushed).toBe(true);
    expect(refreshBrandDays).toHaveBeenCalledTimes(2);
  });

  it('never throws when a refresh fails, and says so', async () => {
    refreshBrandDays.mockRejectedValueOnce(new Error('timeout'));
    noteOutOfRunAnswer('b1');
    expect(await flushOutOfRunRollups('b1')).toBe(false);
    refreshBrandDays.mockResolvedValueOnce({ ...ALL, citations: false });
    noteOutOfRunAnswer('b1');
    expect(await flushOutOfRunRollups('b1')).toBe(false);
  });
});

describe('noteAnswerOutsideRun (a callback’s answer)', () => {
  it('notes the answer when no full run is in progress', async () => {
    await noteAnswerOutsideRun('b1', '2026-12-01T09:00:00Z');
    expect(await flushOutOfRunRollups('b1')).toBe(true);
    expect(refreshBrandDays).toHaveBeenCalledWith('b1', '2026-12-01', '2026-12-01');
  });

  it("leaves a full run's answers to its stamp, reading the run once for a burst", async () => {
    runs.inProgress = [{ id: 'run-1' }];
    for (let i = 0; i < 5; i++) await noteAnswerOutsideRun('b1');
    expect(runs.reads).toBe(1);
    expect(await flushOutOfRunRollups('b1')).toBe(false);
    await vi.advanceTimersByTimeAsync(OUT_OF_RUN_REFRESH_MS);
    expect(refreshBrandDays).not.toHaveBeenCalled();
  });

  it('notes the answer when the only unstamped run is a crashed one, hours old', async () => {
    runs.inProgress = [{ id: 'run-0', started_at: '2026-12-01T06:00:00.000Z' }];
    await noteAnswerOutsideRun('b1', '2026-12-01T09:00:00Z');
    expect(await flushOutOfRunRollups('b1')).toBe(true);
    expect(refreshBrandDays).toHaveBeenCalledWith('b1', '2026-12-01', '2026-12-01');
  });

  it('notes the answer when the run cannot be read', async () => {
    runs.error = { message: 'timeout' };
    await noteAnswerOutsideRun('b1');
    expect(await flushOutOfRunRollups('b1')).toBe(true);
  });
});
