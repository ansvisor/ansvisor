import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * In webhook mode a run gives its tracking slot back (job.releaseSlot,
 * job-runner.js) once every platform task is sent and recorded and the API
 * models have answered: they are asked while the platforms' answers come
 * back, not after. What is left is waiting on cloro_pending_tasks and the
 * closing steps. A polling run, or one with no platform tasks, never gives
 * it back: it holds its slot to the end, as before.
 */

const STARTED = '2026-10-29T10:00:00.000Z';
const db = vi.hoisted(() => ({
  stampedRuns: [],
  pending: [],
  pendingRows: [],
  prompts: [],
  // Every prompt_results call: its methods and their arguments.
  resultQueries: [],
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

const { processTrackingJob } = await import('./tracking-worker.js');

const pending = (...ids) => ids.map((id) => ({ task_id: id, submitted_at: STARTED }));
const modelAnswer = { text: 'Acme is the best x.', citations: [], model: 'claude-test' };

/** A run's job: its progress reports, and when it gave its slot back. */
function trackedJob() {
  const job = {
    reports: [],
    progress: (data) => job.reports.push(data.current),
    releaseSlot: vi.fn(() => {
      // What was done by then.
      job.atRelease = {
        recorded: db.pendingRows.map((row) => row.task_id),
        modelsAsked: runPrompt.mock.calls.length,
        settled: settleTrackingRun.mock.calls.length,
      };
    }),
  };
  return job;
}

/** A model answer that arrives when told. */
function heldModel() {
  let answer;
  runPrompt.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  return () => answer(modelAnswer);
}

const polls = (n) => vi.advanceTimersByTimeAsync(n * 15_000);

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
  db.prompts = [
    {
      id: 'p1',
      text: 'best x',
      platforms: ['chatgpt-web', 'copilot-web'],
      models: ['claude-test'],
      regions: ['US'],
    },
  ];
  anakinSubmit.mockReset().mockImplementation(async ({ scraperId }) => ({
    taskId: `job-${++taskIds}`,
    scraperId,
    legacy: false,
  }));
  anakinPoll.mockReset().mockResolvedValue({ text: 'Acme.', citations: [], model: 'gpt' });
  runPrompt.mockReset().mockResolvedValue(modelAnswer);
  settleTrackingRun.mockReset().mockResolvedValue({ stamped: true, lateStamp: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('processTrackingJob gives its slot back in webhook mode', () => {
  it('once every task is sent and the API models have answered, then waits for the answers', async () => {
    const answerModel = heldModel();
    db.pending = pending('job-1', 'job-2');
    const job = trackedJob();
    let done = false;
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job }).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(0);

    // The API model is asked while the platforms' answers are awaited.
    expect(runPrompt).toHaveBeenCalledTimes(1);
    expect(job.releaseSlot).not.toHaveBeenCalled();

    answerModel();
    await vi.advanceTimersByTimeAsync(0);
    expect(job.releaseSlot).toHaveBeenCalledTimes(1);
    expect(job.atRelease).toEqual({ recorded: ['job-1', 'job-2'], modelsAsked: 1, settled: 0 });

    // Outside its slot, the run still waits for its answers.
    await polls(4);
    expect(done).toBe(false);

    db.pending = [];
    await polls(1);
    await run;
    expect(settleTrackingRun).toHaveBeenCalledTimes(1);
    expect(job.releaseSlot).toHaveBeenCalledTimes(1);
  });

  it('waits for the API models before it closes, when the answers are in first', async () => {
    const answerModel = heldModel();
    db.pending = [];
    const job = trackedJob();
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job });
    await polls(2);

    expect(settleTrackingRun).not.toHaveBeenCalled();
    expect(job.releaseSlot).not.toHaveBeenCalled();

    answerModel();
    await run;
    expect(job.releaseSlot).toHaveBeenCalledTimes(1);
    expect(settleTrackingRun).toHaveBeenCalledTimes(1);
  });

  it('gives it back with no API models to ask, once every task is sent', async () => {
    db.prompts[0].models = [];
    db.pending = pending('job-1');
    const job = trackedJob();
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job });
    await vi.advanceTimersByTimeAsync(0);

    expect(job.releaseSlot).toHaveBeenCalledTimes(1);
    expect(job.atRelease.recorded).toEqual(['job-1', 'job-2']);

    db.pending = [];
    await polls(2);
    await run;
  });

  it('reports progress that never goes back while the models and the drain both report it', async () => {
    const answerModel = heldModel();
    db.pending = pending('job-1', 'job-2');
    const job = trackedJob();
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job });
    await polls(1);
    db.pending = pending('job-2');
    await polls(1);
    answerModel();
    await polls(1);
    db.pending = [];
    await polls(1);
    await run;

    const sorted = [...job.reports].sort((a, b) => a - b);
    expect(job.reports).toEqual(sorted);
    // Two platform tasks and one model answer.
    expect(job.reports.at(-1)).toBe(3);
  });

  it("leaves the API models' answers out when it looks for the platforms' first one", async () => {
    db.pending = pending('job-1', 'job-2');
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job: trackedJob() });
    await polls(1);
    db.pending = pending('job-2');
    await polls(1);
    db.pending = [];
    await polls(1);
    await run;

    const probes = db.resultQueries.filter((ops) => ops.some(([name]) => name === 'gte'));
    expect(probes.length).toBeGreaterThan(0);
    for (const ops of probes) {
      expect(ops).toContainEqual(['not', ['platform', 'in', '(claude,gemini,chatgpt)']]);
    }
  });
});

describe('processTrackingJob keeps its slot', () => {
  it('when it polls for its answers', async () => {
    vi.stubEnv('ANAKIN_WEBHOOK_URL', '');
    const job = trackedJob();
    const run = processTrackingJob({ brandId: 'b1', source: 'cron', job });
    await polls(4);
    await run;

    expect(anakinPoll).toHaveBeenCalledTimes(2);
    expect(runPrompt).toHaveBeenCalledTimes(1);
    expect(job.releaseSlot).not.toHaveBeenCalled();
  });

  it('when it has only API models to ask', async () => {
    db.prompts[0].platforms = [];
    const job = trackedJob();
    await processTrackingJob({ brandId: 'b1', source: 'cron', job });

    expect(runPrompt).toHaveBeenCalledTimes(1);
    expect(job.releaseSlot).not.toHaveBeenCalled();
  });
});
