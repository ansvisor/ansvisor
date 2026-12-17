import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the few PostgREST chains run-settlement uses. Each table
// answers from `db`, which a test rewrites between polls.
const db = { results: 0, pending: 0, rowExists: true, stamped: null, deleted: false };

function builder(table) {
  const q = { table, op: 'select' };
  const chain = {
    select: () => chain,
    eq: () => chain,
    gte: () => chain,
    is: () => chain,
    update: (values) => {
      q.op = 'update';
      q.values = values;
      return chain;
    },
    delete: () => {
      q.op = 'delete';
      return chain;
    },
    then: (resolve) => resolve(answer(q)),
  };
  return chain;
}

function answer(q) {
  if (q.table === 'prompt_results') return { count: db.results, error: null };
  if (q.table === 'cloro_pending_tasks') return { count: db.pending, error: null };
  if (q.table === 'tracking_runs' && q.op === 'update') {
    if (!db.rowExists) return { data: [], error: null };
    db.stamped = q.values;
    return { data: [{ id: 'run-1', source: 'cron' }], error: null };
  }
  if (q.table === 'tracking_runs' && q.op === 'delete') {
    db.deleted = true;
    return { error: null };
  }
  throw new Error(`unexpected query on ${q.table}`);
}

vi.mock('../config/supabase.js', () => ({ default: { from: (t) => builder(t) } }));
// The order the stamp's follow-ups ran in, across the two mocks below.
const order = [];
const refreshForCompletedRun = vi.fn(async () => {
  order.push('refresh');
  return { ok: true, rollups: true, perception: Promise.resolve(true) };
});
vi.mock('./insights-rollups.js', () => ({
  refreshForCompletedRun: (...a) => refreshForCompletedRun(...a),
}));
const requestVisibilityPrewarm = vi.fn(() => {
  order.push('prewarm');
  return Promise.resolve();
});
vi.mock('./visibility-prewarm.js', () => ({
  requestVisibilityPrewarm: (...a) => requestVisibilityPrewarm(...a),
}));
const sendTrackingRunWebhook = vi.fn(() => Promise.resolve({ sent: 1, failed: 0 }));
vi.mock('./tracking-run-webhook.js', () => ({
  sendTrackingRunWebhook: (...a) => sendTrackingRunWebhook(...a),
}));
vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { settleDecision, settleTrackingRun } = await import('./run-settlement.js');
const { logger } = await import('./logger.js');
const { noteSentimentResult, resetSentimentFailures } = await import('./sentiment-failures.js');

const run = { brandId: 'b1', runId: 'run-1', startedAt: '2026-09-30T03:09:50Z', plannedTasks: 100 };
const fast = { pollMs: 1, waitMs: 50 };

beforeEach(() => {
  Object.assign(db, { results: 0, pending: 0, rowExists: true, stamped: null, deleted: false });
  order.length = 0;
  refreshForCompletedRun.mockClear();
  requestVisibilityPrewarm.mockClear();
  sendTrackingRunWebhook.mockClear();
});

describe('settleDecision', () => {
  it('stamps a complete run', () => {
    expect(settleDecision({ resultCount: 95, plannedTasks: 100, final: false })).toBe('stamp');
  });

  it('waits on a run that is only half in', () => {
    expect(settleDecision({ resultCount: 54, plannedTasks: 100, final: false })).toBe('wait');
  });

  it('stamps a half-in run once waiting cannot help', () => {
    expect(settleDecision({ resultCount: 54, plannedTasks: 100, final: true })).toBe('stamp');
  });

  it('discards a near-empty run once waiting cannot help', () => {
    expect(settleDecision({ resultCount: 30, plannedTasks: 100, final: true })).toBe('discard');
    expect(settleDecision({ resultCount: 0, plannedTasks: 100, final: true })).toBe('discard');
  });

  it('waits on a run with nothing in yet while answers are pending', () => {
    expect(settleDecision({ resultCount: 0, plannedTasks: 100, final: false })).toBe('wait');
  });

  it('stamps any results when nothing was planned', () => {
    expect(settleDecision({ resultCount: 3, plannedTasks: 0, final: false })).toBe('stamp');
  });
});

describe('settleTrackingRun and failed sentiment analyses', () => {
  const failed = { sentiment: 'neutral', reason: 'Analysis failed', failed: true };

  beforeEach(() => {
    resetSentimentFailures();
    logger.error.mockClear();
  });

  it("logs the brand's answers saved neutral by a failed analysis, once per run", async () => {
    db.results = 98;
    noteSentimentResult('b1', failed);
    noteSentimentResult('b1', { sentiment: 'positive' });
    noteSentimentResult('b1', failed);

    await settleTrackingRun(run, fast);

    const reports = logger.error.mock.calls.filter(([fields]) => fields?.failed !== undefined);
    expect(reports).toHaveLength(1);
    expect(reports[0][0]).toEqual({ brandId: 'b1', runId: 'run-1', failed: 2, lastError: null });
    // Counted again from zero for the next run.
    logger.error.mockClear();
    await settleTrackingRun(run, fast);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs them for a run removed below the stamp ratio too', async () => {
    db.results = 20;
    noteSentimentResult('b1', failed);

    await settleTrackingRun(run, fast);

    expect(db.deleted).toBe(true);
    expect(logger.error).toHaveBeenCalledWith(
      { brandId: 'b1', runId: 'run-1', failed: 1, lastError: null },
      expect.stringContaining('saved as neutral'),
    );
  });
});

describe('settleTrackingRun', () => {
  it('stamps at once when the run is complete', async () => {
    db.results = 98;
    db.pending = 2;
    const out = await settleTrackingRun(run, fast);
    expect(out).toEqual({ stamped: true, lateStamp: null, resultCount: 98 });
    expect(db.stamped.result_count).toBe(98);
  });

  it('tells the brand’s webhooks the data is ready once it stamps', async () => {
    db.results = 98;
    db.pending = 2;
    await settleTrackingRun(run, fast);
    expect(sendTrackingRunWebhook).toHaveBeenCalledWith({
      brandId: 'b1',
      runId: 'run-1',
      source: 'cron',
      startedAt: run.startedAt,
      completedAt: db.stamped.completed_at,
      resultCount: 98,
    });
  });

  it('holds a short run and stamps it once the late answers arrive', async () => {
    db.results = 54;
    db.pending = 46;
    const out = await settleTrackingRun(run, { pollMs: 5, waitMs: 1000 });
    expect(out.stamped).toBe(false);
    // What is in so far, for the person waiting on it.
    expect(out.resultCount).toBe(54);
    expect(db.stamped).toBeNull();

    db.results = 97;
    db.pending = 3;
    await expect(out.lateStamp).resolves.toBe(true);
    expect(db.stamped.result_count).toBe(97);
  });

  it('stamps a short run early when nothing is pending any more', async () => {
    db.results = 80;
    db.pending = 20;
    const out = await settleTrackingRun(run, { pollMs: 5, waitMs: 60_000 });
    db.pending = 0;
    await expect(out.lateStamp).resolves.toBe(true);
    expect(db.stamped.result_count).toBe(80);
  });

  it('stamps what arrived at the deadline when it clears the minimum', async () => {
    db.results = 60;
    db.pending = 40;
    const out = await settleTrackingRun(run, fast);
    await expect(out.lateStamp).resolves.toBe(true);
    expect(db.stamped.result_count).toBe(60);
  });

  it('removes the row at the deadline when too little arrived', async () => {
    db.results = 20;
    db.pending = 80;
    const out = await settleTrackingRun(run, fast);
    await expect(out.lateStamp).resolves.toBe(false);
    expect(db.deleted).toBe(true);
    expect(db.stamped).toBeNull();
    expect(sendTrackingRunWebhook).not.toHaveBeenCalled();
  });

  it('does not stamp a run whose row a later run already cleared', async () => {
    db.results = 54;
    db.pending = 46;
    const out = await settleTrackingRun(run, { pollMs: 5, waitMs: 1000 });
    db.rowExists = false;
    db.results = 99;
    await expect(out.lateStamp).resolves.toBe(false);
    expect(sendTrackingRunWebhook).not.toHaveBeenCalled();
  });
});

/**
 * A brand's first run hands over its rollup refresher (first-run-rollups.js):
 * the stamp, which refreshes the same days, waits for it, and a run that waits
 * for late answers keeps the rollups moving meanwhile.
 */
describe('settleTrackingRun with a first run refresher', () => {
  /** A refresher whose running refresh ends only when released. */
  function refresher() {
    let release;
    const busy = new Promise((resolve) => {
      release = resolve;
    });
    const calls = [];
    return {
      calls,
      release: () => release(),
      note: vi.fn((landed) => calls.push(['note', landed])),
      idle: vi.fn(async () => {
        calls.push(['idle']);
        await busy;
      }),
      flush: vi.fn(async (landed) => {
        calls.push(['flush', landed]);
      }),
    };
  }
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  it('stamps only once the refresh still running is done', async () => {
    db.results = 98;
    db.pending = 2;
    const rollups = refresher();

    const settling = settleTrackingRun(run, { ...fast, rollups });
    await tick();
    expect(db.stamped).toBeNull();

    rollups.release();
    expect(await settling).toEqual({ stamped: true, lateStamp: null, resultCount: 98 });
    expect(db.stamped.result_count).toBe(98);
    // A run that stamps at once needs no refresh of its own: the stamp's covers it.
    expect(rollups.flush).not.toHaveBeenCalled();
  });

  it('refreshes once when it has to wait, follows the late answers, and stamps once idle', async () => {
    db.results = 54;
    db.pending = 46;
    const rollups = refresher();

    const out = await settleTrackingRun(run, { pollMs: 5, waitMs: 1000, rollups });
    expect(out.stamped).toBe(false);
    await tick();
    db.results = 70;
    await tick();
    db.results = 97;
    db.pending = 3;
    await tick();
    // Complete now, but a refresh is still running.
    expect(db.stamped).toBeNull();

    rollups.release();
    await expect(out.lateStamp).resolves.toBe(true);
    expect(db.stamped.result_count).toBe(97);
    expect(rollups.calls[0]).toEqual(['flush', 54]);
    expect(rollups.calls).toContainEqual(['note', 70]);
    expect(rollups.calls.at(-1)).toEqual(['idle']);
  });
});

/**
 * After the stamp's rollup refresh, the web app is asked to pre-warm the
 * Visibility cache (visibility-prewarm.js), without the stamp waiting on it.
 */
describe('settleTrackingRun and the Visibility pre-warm', () => {
  it('asks for it once the rollups are refreshed, with the stamp it wrote', async () => {
    db.results = 98;
    const out = await settleTrackingRun(run, fast);
    expect(out.stamped).toBe(true);
    expect(order).toEqual(['refresh', 'prewarm']);
    expect(refreshForCompletedRun).toHaveBeenCalledWith('b1', run.startedAt);
    const [request] = requestVisibilityPrewarm.mock.calls[0];
    expect(request).toMatchObject({
      brandId: 'b1',
      runId: 'run-1',
      completedAt: db.stamped.completed_at,
      rollups: true,
    });
    await expect(request.perception).resolves.toBe(true);
  });

  it('passes on rollups that did not all refresh', async () => {
    db.results = 98;
    refreshForCompletedRun.mockImplementationOnce(async () => ({
      ok: true,
      rollups: false,
      perception: Promise.resolve(false),
    }));
    await settleTrackingRun(run, fast);
    expect(requestVisibilityPrewarm.mock.calls[0][0]).toMatchObject({ rollups: false });
  });

  it('asks after a late stamp too', async () => {
    db.results = 54;
    db.pending = 46;
    const out = await settleTrackingRun(run, { pollMs: 5, waitMs: 1000 });
    expect(requestVisibilityPrewarm).not.toHaveBeenCalled();
    db.results = 97;
    db.pending = 0;
    await expect(out.lateStamp).resolves.toBe(true);
    expect(order).toEqual(['refresh', 'prewarm']);
  });

  it('never asks for a run that did not stamp', async () => {
    db.results = 20;
    db.pending = 0;
    await settleTrackingRun(run, fast);
    db.results = 98;
    db.rowExists = false;
    await settleTrackingRun(run, fast);
    expect(db.deleted).toBe(true);
    expect(requestVisibilityPrewarm).not.toHaveBeenCalled();
  });

  it('never waits on the web: the stamp settles while the pre-warm is still running', async () => {
    db.results = 98;
    requestVisibilityPrewarm.mockImplementationOnce(() => new Promise(() => {}));
    await expect(settleTrackingRun(run, fast)).resolves.toMatchObject({ stamped: true });
  });
});
