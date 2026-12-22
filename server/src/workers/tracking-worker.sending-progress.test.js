import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A webhook run's progress moves while it is still sending its tasks: every
 * SENDING_PROGRESS_POLL_MS it counts the recorded tasks whose answers came
 * back. A large run takes minutes to send, and its progress read 0 until the
 * last task was sent though its answers were landing. A polling run, whose
 * answers are asked for once every task is sent, reads nothing meanwhile.
 */

const STARTED = '2026-10-29T10:00:00.000Z';
const db = vi.hoisted(() => ({
  stampedRuns: [],
  pending: [],
  pendingRows: [],
  prompts: [],
  // Every prompt_results call: its methods and their arguments.
  resultQueries: [],
  // Reads of cloro_pending_tasks, and whether they fail.
  pendingReads: 0,
  readsFail: false,
}));

vi.mock('../config/supabase.js', () => {
  const answer = (table, ops) => {
    const did = (op) => ops.some(([name]) => name === op);
    switch (table) {
      case 'brands':
        return {
          data: { id: 'b1', name: 'Acme', organization_id: 'o1', shopping_mode_enabled: false },
        };
      case 'brand_domains':
        return { data: [{ domain: 'acme.example' }] };
      case 'prompt_sets':
        return { data: [{ id: 's1' }] };
      case 'prompts':
        return { data: db.prompts, error: null };
      case 'tracking_runs':
        if (did('insert')) return { data: { id: 'r1', started_at: STARTED }, error: null };
        if (did('not')) return { data: db.stampedRuns, error: null };
        return { error: null };
      case 'cloro_pending_tasks':
        if (did('insert')) return { error: null };
        db.pendingReads++;
        if (db.readsFail) return { data: null, error: { message: 'connection reset' } };
        return { data: db.pending, error: null };
      case 'prompt_results':
        if (did('insert')) return { data: { id: 'model-1', created_at: STARTED }, error: null };
        return { data: [{ id: 'result-1' }], error: null };
      default:
        return { data: null, error: null };
    }
  };
  return {
    default: {
      from: (table) => {
        const ops = [];
        if (table === 'prompt_results') db.resultQueries.push(ops);
        const chain = new Proxy(
          {},
          {
            get: (_target, prop) => {
              if (prop === 'then')
                return (resolve, reject) =>
                  Promise.resolve(answer(table, ops)).then(resolve, reject);
              if (prop === 'single' || prop === 'maybeSingle')
                return async () => answer(table, ops);
              return (...args) => {
                ops.push([prop, args]);
                if (prop === 'insert' && table === 'cloro_pending_tasks')
                  db.pendingRows.push(...args[0]);
                return chain;
              };
            },
          },
        );
        return chain;
      },
    },
  };
});

let taskIds = 0;
vi.mock('../lib/cloro-scraper.js', () => ({
  UNAVAILABLE_PLATFORMS: [],
  submitPromptTask: vi.fn(),
  submitScraperTask: vi.fn(),
  isLegacyChatgptTask: vi.fn(() => false),
  pollScraperResult: vi.fn(),
  parseScraperResponse: vi.fn(),
}));
const anakinSubmit = vi.hoisted(() => vi.fn());
const anakinPoll = vi.hoisted(() => vi.fn());
vi.mock('../lib/anakin-scraper.js', () => ({
  UNAVAILABLE_PLATFORMS: [],
  GEMINI_COUNTRIES: [],
  submitPromptTask: anakinSubmit,
  submitScraperTask: vi.fn(),
  isLegacyChatgptTask: vi.fn(() => false),
  pollScraperResult: anakinPoll,
  parseScraperResponse: vi.fn(),
}));
const settleTrackingRun = vi.hoisted(() => vi.fn());
vi.mock('../lib/run-settlement.js', () => ({ settleTrackingRun }));
vi.mock('../lib/insights-rollups.js', () => ({ refreshRunDays: vi.fn(async () => true) }));
const runPrompt = vi.hoisted(() => vi.fn());
vi.mock('../lib/ai-tracker.js', () => ({
  runPrompt,
  analyzeSentimentAI: vi.fn(async () => ({ sentiment: 'positive', confidence: 1 })),
}));
vi.mock('../lib/fanout-intent-cache.js', () => ({ queueFanoutIntents: vi.fn() }));
vi.mock('../lib/opportunity-generator.js', () => ({ generateContentOpportunities: vi.fn() }));
vi.mock('../lib/prompt-clusters.js', () => ({ refreshPromptClusters: vi.fn() }));
vi.mock('../lib/site-pages.js', () => ({ refreshSitePages: vi.fn() }));
vi.mock('../lib/target-url-stats.js', () => ({ updateTargetUrlStats: vi.fn() }));
vi.mock('../lib/citation-rows.js', () => ({ persistCitationRows: vi.fn() }));

const { processTrackingJob, SENDING_PROGRESS_POLL_MS } = await import('./tracking-worker.js');

const pending = (...ids) => ids.map((id) => ({ task_id: id, submitted_at: STARTED }));

/** A run's job and what it reported. */
function trackedJob() {
  const job = { reports: [], progress: (data) => job.reports.push(data), releaseSlot: vi.fn() };
  return job;
}

/** The last task is sent only when told; the others at once. */
function heldLastTask(count) {
  let send;
  anakinSubmit.mockImplementation(async ({ scraperId }) => {
    const taskId = `job-${++taskIds}`;
    if (taskIds < count) return { taskId, scraperId, legacy: false };
    await new Promise((resolve) => (send = resolve));
    return { taskId, scraperId, legacy: false };
  });
  return () => send();
}

const tick = () => vi.advanceTimersByTimeAsync(SENDING_PROGRESS_POLL_MS);
const last = (job) => job.reports.at(-1);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('PLATFORM_PROVIDER', 'anakin');
  vi.stubEnv('ANAKIN_WEBHOOK_URL', 'https://api.example/anakin/callback');
  vi.stubEnv('ANAKIN_WEBHOOK_SECRET', 'whsec_test');
  taskIds = 0;
  db.stampedRuns = [{ id: 'yesterday' }];
  db.pending = [];
  db.pendingRows = [];
  db.resultQueries = [];
  db.pendingReads = 0;
  db.readsFail = false;
  db.prompts = ['p1', 'p2'].map((id) => ({
    id,
    text: `best x ${id}`,
    platforms: ['chatgpt-web', 'copilot-web'],
    models: [],
    regions: ['US'],
  }));
  anakinSubmit.mockReset();
  anakinPoll.mockReset().mockResolvedValue({ text: 'Acme.', citations: [], model: 'gpt' });
  runPrompt.mockReset();
  settleTrackingRun.mockReset().mockResolvedValue({ stamped: true, lateStamp: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('processTrackingJob counts answers while it sends', () => {
  it('reports the answers that came back before the last task is sent', async () => {
    const sendLast = heldLastTask(4);
    const job = trackedJob();
    let done = false;
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job }).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(db.pendingRows.map((r) => r.task_id)).toEqual(['job-1', 'job-2', 'job-3']);
    expect(last(job)).toMatchObject({ current: 0, total: 4 });

    // job-1 is answered while job-4 is still being sent.
    db.pending = pending('job-2', 'job-3');
    await tick();
    expect(last(job)).toMatchObject({
      current: 1,
      total: 4,
      promptText: 'Sending to AI platforms — 3 of 4 sent',
    });

    db.pending = pending('job-3');
    await tick();
    expect(last(job)).toMatchObject({ current: 2, total: 4 });

    // Once all are sent the drain counts, at once: no wait for the next count.
    db.pending = pending('job-3', 'job-4');
    const reads = db.pendingReads;
    sendLast();
    await vi.advanceTimersByTimeAsync(0);
    expect(db.pendingReads).toBe(reads + 1);
    expect(last(job)).toMatchObject({
      current: 2,
      total: 4,
      promptText: 'Receiving AI answers — 2 still in progress...',
    });

    db.pending = [];
    await tick();
    await run;
    expect(done).toBe(true);
    expect(last(job)).toMatchObject({ current: 4, total: 4 });
  });

  it('reads nothing while no task is recorded yet', async () => {
    let sendAll;
    const sent = new Promise((resolve) => (sendAll = resolve));
    anakinSubmit.mockImplementation(async ({ scraperId }) => {
      const taskId = `job-${++taskIds}`;
      await sent;
      return { taskId, scraperId, legacy: false };
    });
    const job = trackedJob();
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job });
    await vi.advanceTimersByTimeAsync(0);
    const reports = job.reports.length;
    await tick();
    await tick();
    expect(db.pendingReads).toBe(0);
    expect(job.reports).toHaveLength(reports);
    sendAll();
    await tick();
    await run;
  });

  it('keeps its count through a failed read, and counts again on the next', async () => {
    const sendLast = heldLastTask(4);
    const job = trackedJob();
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job });
    await vi.advanceTimersByTimeAsync(0);
    db.pending = pending('job-3');
    await tick();
    expect(last(job)).toMatchObject({ current: 2 });

    // A failed read isn't "nothing pending": it reports nothing.
    db.readsFail = true;
    const reports = job.reports.length;
    await tick();
    expect(job.reports).toHaveLength(reports);

    db.readsFail = false;
    db.pending = [];
    await tick();
    expect(last(job)).toMatchObject({ current: 3 });
    sendLast();
    await tick();
    await run;
  });

  it("doesn't count while a polling run sends: it asks for its answers after", async () => {
    vi.stubEnv('ANAKIN_WEBHOOK_URL', '');
    const sendLast = heldLastTask(4);
    const job = trackedJob();
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job });
    await vi.advanceTimersByTimeAsync(0);
    const reports = job.reports.length;
    await tick();
    await tick();
    expect(db.pendingReads).toBe(0);
    expect(job.reports).toHaveLength(reports);
    sendLast();
    await vi.advanceTimersByTimeAsync(60_000);
    await run;
  });
});
