import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A brand's first run (no run of it ever stamped), end to end through the
 * worker in webhook mode: its rollups refresh while Cloro's answers land, and
 * the stamp gets its refresher and checks every 30 s. Another full run on the
 * brand's first day refreshes as it lands too. Later runs are as before.
 */

const STARTED = '2026-10-29T10:00:00.000Z';
const db = vi.hoisted(() => ({
  stampedRuns: [],
  stampedBeforeToday: null,
  pendingPolls: [],
  // The organization's members and row: none, so the opportunities step is skipped.
  profile: null,
}));

// The workspace's automatic job settings (automation-jobs.js, scale plan PR 6): every job on unless a test says so.
const automationJobBlocked = vi.hoisted(() => vi.fn(async () => null));
const recordJobUnits = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../lib/automation-jobs.js', () => ({ automationJobBlocked, recordJobUnits }));
vi.mock('../config/supabase.js', () => {
  const answer = (table, ops) => {
    const did = (op) => ops.includes(op);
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
        return {
          data: [{ id: 'p1', text: 'best x', platforms: ['chatgpt-web', 'copilot-web'] }],
          error: null,
        };
      case 'tracking_runs':
        if (did('insert')) return { data: { id: 'r1', started_at: STARTED }, error: null };
        // Stamped before today (isFirstDay), else stamped at all (isFirstRun).
        if (did('not') && did('lt')) {
          return { data: db.stampedBeforeToday ?? db.stampedRuns, error: null };
        }
        if (did('not')) return { data: db.stampedRuns, error: null };
        return { error: null };
      case 'cloro_pending_tasks':
        if (did('insert')) return { error: null };
        return { data: db.pendingPolls.shift() ?? [], error: null };
      case 'prompt_results':
        return { data: [{ id: 'result-1' }], error: null };
      case 'profiles':
        return { data: db.profile, error: null };
      case 'organizations':
        return db.profile
          ? { data: { plan: 'growth', subscription_status: 'trialing' }, error: null }
          : { data: null, error: null };
      default:
        return { data: null, error: null };
    }
  };
  return {
    default: {
      from: (table) => {
        const ops = [];
        const chain = new Proxy(
          {},
          {
            get: (_target, prop) => {
              if (prop === 'then')
                return (resolve, reject) =>
                  Promise.resolve(answer(table, ops)).then(resolve, reject);
              if (prop === 'single' || prop === 'maybeSingle')
                return async () => answer(table, ops);
              return () => {
                ops.push(prop);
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
  UNAVAILABLE_PLATFORMS: ['grok-web', 'copilot-web', 'perplexity-web'],
  submitPromptTask: vi.fn(async ({ scraperId, legacy = false }) => ({
    taskId: `t${++taskIds}`,
    scraperId,
    legacy,
  })),
  isLegacyChatgptTask: vi.fn(() => false),
  pollScraperResult: vi.fn(),
}));
vi.mock('../lib/cloro-countries.js', () => ({
  loadSupportedCountries: async () => new Map(),
  supportedLocations: (locations) => locations,
}));
const settleTrackingRun = vi.hoisted(() => vi.fn());
vi.mock('../lib/run-settlement.js', () => ({ settleTrackingRun }));
const refreshRunDays = vi.hoisted(() => vi.fn());
vi.mock('../lib/insights-rollups.js', () => ({ refreshRunDays }));
vi.mock('../lib/ai-tracker.js', () => ({ runPrompt: vi.fn(), analyzeSentimentAI: vi.fn() }));
const generateContentOpportunities = vi.hoisted(() => vi.fn());
vi.mock('../lib/opportunity-generator.js', () => ({ generateContentOpportunities }));
const refreshPromptClusters = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../lib/prompt-clusters.js', () => ({ refreshPromptClusters }));
const refreshSitePages = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../lib/site-pages.js', () => ({ refreshSitePages }));
// The workspace's AI budget, as the nightly run reads it (scale plan PR 7).
const aiBudgetSpent = vi.hoisted(() => vi.fn(async () => false));
vi.mock('../lib/plan-guard.js', async (importOriginal) => ({
  ...(await importOriginal()),
  aiBudgetSpent,
}));
const firstSuggestPrompts = vi.hoisted(() => vi.fn());
const autoSuggestPrompts = vi.hoisted(() => vi.fn());
vi.mock('../lib/auto-prompt-suggestions.js', () => ({ autoSuggestPrompts, firstSuggestPrompts }));
const firstTopicIdeas = vi.hoisted(() => vi.fn());
vi.mock('../lib/topic-ideas.js', () => ({ firstTopicIdeas }));
vi.mock('../lib/target-url-stats.js', () => ({ updateTargetUrlStats: vi.fn() }));
vi.mock('../lib/citation-rows.js', () => ({ persistCitationRows: vi.fn() }));

const { processTrackingJob } = await import('./tracking-worker.js');

const pending = (...ids) => ids.map((id) => ({ task_id: id, submitted_at: STARTED }));

/** A full run, its drain polled every 15 s. */
async function fullRun(source = 'manual') {
  const result = processTrackingJob({ brandId: 'b1', source, job: { progress() {} } });
  for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(15_000);
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('CLORO_WEBHOOK_URL', 'https://api.example/cloro/callback');
  taskIds = 0;
  db.stampedBeforeToday = null;
  db.profile = null;
  firstSuggestPrompts.mockReset().mockResolvedValue({ refreshed: false });
  firstTopicIdeas.mockReset().mockResolvedValue({ written: false });
  autoSuggestPrompts.mockReset().mockResolvedValue({ refreshed: false });
  generateContentOpportunities.mockReset().mockResolvedValue({ generated: 0 });
  refreshPromptClusters.mockClear();
  refreshSitePages.mockClear();
  aiBudgetSpent.mockReset().mockResolvedValue(false);
  automationJobBlocked.mockReset().mockResolvedValue(null);
  recordJobUnits.mockReset();
  settleTrackingRun.mockReset().mockResolvedValue({ stamped: true, lateStamp: null });
  refreshRunDays.mockReset().mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('processTrackingJob, a brand’s first run', () => {
  it('refreshes the rollups as answers land, and hands the stamp its refresher', async () => {
    db.stampedRuns = [];
    // Two tasks submitted; one answered by the second poll, both by the third.
    db.pendingPolls = [pending('t1', 't2'), pending('t2'), []];

    // Its stamp e-mails "Your first results are ready" (job-runner.js).
    expect(await fullRun()).toMatchObject({ firstRun: true });

    expect(refreshRunDays).toHaveBeenCalledWith('b1', STARTED);
    const [, options] = settleTrackingRun.mock.calls[0];
    expect(options.pollMs).toBe(30_000);
    expect(options.rollups).toEqual(
      expect.objectContaining({
        note: expect.any(Function),
        idle: expect.any(Function),
        flush: expect.any(Function),
      }),
    );
  });

  it("refreshes another run on the brand's first day as it lands, with the usual stamp checks", async () => {
    db.stampedRuns = [{ id: 'this-morning' }];
    db.stampedBeforeToday = [];
    db.pendingPolls = [pending('t1', 't2'), pending('t2'), []];

    expect(await fullRun()).toMatchObject({ firstRun: false });

    expect(refreshRunDays).toHaveBeenCalledWith('b1', STARTED);
    const [, options] = settleTrackingRun.mock.calls[0];
    expect(options.pollMs).toBeUndefined();
    expect(options.rollups).toEqual(expect.objectContaining({ idle: expect.any(Function) }));
  });

  it('leaves a later run as it was: no refresh mid-run, the usual stamp', async () => {
    db.stampedRuns = [{ id: 'yesterday' }];
    db.pendingPolls = [pending('t1', 't2'), pending('t2'), []];

    expect(await fullRun()).toMatchObject({ firstRun: false });

    expect(refreshRunDays).not.toHaveBeenCalled();
    expect(settleTrackingRun.mock.calls[0][1]).toBeUndefined();
  });
});

describe('processTrackingJob, the first prompt suggestions', () => {
  beforeEach(() => {
    db.stampedRuns = [];
    db.pendingPolls = [pending('t1', 't2'), []];
    db.profile = { organization_id: 'o1' };
  });

  it("writes them once a full run's answers are in, with the plan and subscription", async () => {
    await fullRun();
    expect(firstSuggestPrompts).toHaveBeenCalledExactlyOnceWith(
      'b1',
      expect.objectContaining({ orgId: 'o1', subscriptionStatus: 'trialing' }),
    );
    const [, { plan }] = firstSuggestPrompts.mock.calls[0];
    expect(plan.limits.features).toContain('prompt_suggestions');
  });

  it('writes the first topic ideas then too', async () => {
    await fullRun();
    expect(firstTopicIdeas).toHaveBeenCalledExactlyOnceWith(
      'b1',
      expect.objectContaining({ subscriptionStatus: 'trialing' }),
    );
    const [, { plan }] = firstTopicIdeas.mock.calls[0];
    expect(plan.limits.features).toContain('topic_suggestions');
  });

  it('leaves them to the nightly check on a cron run', async () => {
    await fullRun('cron');
    expect(firstSuggestPrompts).not.toHaveBeenCalled();
    expect(firstTopicIdeas).not.toHaveBeenCalled();
  });
});

describe('processTrackingJob, the nightly opportunities and suggestions', () => {
  beforeEach(() => {
    db.stampedRuns = [{ id: 'yesterday' }];
    db.pendingPolls = [pending('t1', 't2'), []];
    db.profile = { organization_id: 'o1' };
  });

  it('runs them on a cron run while the AI budget has room', async () => {
    await fullRun('cron');
    expect(aiBudgetSpent).toHaveBeenCalledExactlyOnceWith('o1');
    expect(refreshPromptClusters).toHaveBeenCalledWith('b1');
    expect(generateContentOpportunities).toHaveBeenCalledWith('b1', { nightly: true });
    expect(autoSuggestPrompts).toHaveBeenCalledOnce();
  });

  it('skips their model calls on a cron run once the AI budget is used up, still reading the pages', async () => {
    aiBudgetSpent.mockResolvedValue(true);
    await fullRun('cron');
    expect(aiBudgetSpent).toHaveBeenCalledExactlyOnceWith('o1');
    expect(refreshSitePages).toHaveBeenCalledWith('b1');
    expect(refreshPromptClusters).not.toHaveBeenCalled();
    expect(generateContentOpportunities).not.toHaveBeenCalled();
    expect(autoSuggestPrompts).not.toHaveBeenCalled();
  });

  it('skips the opportunities a staff member turned off, still suggesting prompts', async () => {
    automationJobBlocked.mockImplementation(async (_org, job) =>
      job === 'content_opportunities' ? 'off' : null,
    );
    await fullRun('cron');
    expect(refreshSitePages).toHaveBeenCalledWith('b1');
    expect(refreshPromptClusters).not.toHaveBeenCalled();
    expect(generateContentOpportunities).not.toHaveBeenCalled();
    expect(autoSuggestPrompts).toHaveBeenCalledOnce();
  });

  it('skips the weekly suggestions once their monthly cap is reached, and counts the opportunities written', async () => {
    automationJobBlocked.mockImplementation(async (_org, job) =>
      job === 'prompt_suggestions' ? 'cap' : null,
    );
    generateContentOpportunities.mockResolvedValueOnce({ generated: 2, merged: 0 });
    await fullRun('cron');
    expect(generateContentOpportunities).toHaveBeenCalledWith('b1', { nightly: true });
    expect(autoSuggestPrompts).not.toHaveBeenCalled();
    expect(recordJobUnits).toHaveBeenCalledWith('o1', 'content_opportunities', 2);
  });

  it('leaves a run someone started as it was, without reading the budget', async () => {
    aiBudgetSpent.mockResolvedValue(true);
    await fullRun();
    expect(aiBudgetSpent).not.toHaveBeenCalled();
    expect(automationJobBlocked).not.toHaveBeenCalled();
    expect(generateContentOpportunities).toHaveBeenCalledWith('b1', { nightly: false });
  });
});
