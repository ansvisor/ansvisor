import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * One answer a day (answered-today.js): on the cloud, a run asks only the
 * prompt × engine × location pairs not answered yet today, whatever started
 * it, so a second run the same day costs nothing it already paid for.
 */

const db = vi.hoisted(() => ({
  rpc: [],
  answeredAt: null,
  dailyRuns: 1,
  maxRuns: 1,
  // Weekly tracking (00659): p1's frequency and day, and staff's override.
  frequency: 'daily',
  weeklyDay: 1,
  override: null,
  plan: 'growth',
  // Today's empty cells kept (00692), or an error reading them.
  misses: [],
  missesError: null,
}));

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
          data: [
            {
              id: 'p1',
              text: 'best x',
              platforms: ['chatgpt-web'],
              daily_runs: db.dailyRuns,
              tracking_frequency: db.frequency,
              weekly_day: db.weeklyDay,
            },
            { id: 'p2', text: 'cheap x', platforms: ['chatgpt-web'] },
          ],
          error: null,
        };
      case 'tracking_runs':
        if (did('insert')) return { data: { id: 'r1', started_at: db.answeredAt }, error: null };
        if (did('not')) return { data: [{ id: 'yesterday' }], error: null };
        return { error: null };
      case 'organizations':
        return {
          data: {
            plan: db.plan,
            plan_overrides: null,
            add_on_slots: {},
            max_daily_runs: db.maxRuns,
            weekly_tracking: db.override,
          },
          error: null,
        };
      case 'tracking_cell_misses':
        return { data: db.misses, error: db.missesError };
      case 'prompt_results':
        return { data: { id: 'result-1', created_at: db.answeredAt }, error: null };
      default:
        return { data: null, error: null };
    }
  };
  return {
    default: {
      rpc: async (fn, args) => {
        db.rpc.push([fn, args.p_day_from ?? args.p_reason ?? null, args.p_day_to ?? null]);
        return { error: null };
      },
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
  pollScraperResult: vi.fn(async () => ({
    text: 'Acme makes the best x.',
    citations: [{ url: 'https://acme.example/x', title: 'x' }],
    model: 'gpt',
    shopping_cards: [],
    inline_products: [],
    search_queries: [],
  })),
}));
vi.mock('../lib/cloro-countries.js', () => ({
  loadSupportedCountries: async () => new Map(),
  supportedLocations: (locations) => locations,
}));
const settleTrackingRun = vi.hoisted(() => vi.fn());
vi.mock('../lib/run-settlement.js', () => ({ settleTrackingRun }));
vi.mock('../lib/ai-tracker.js', () => ({
  runPrompt: vi.fn(),
  analyzeSentimentAI: vi.fn(async () => ({ sentiment: 'positive', confidence: 1 })),
}));
vi.mock('../lib/cloro-result-handler.js', async (importOriginal) => ({
  ...(await importOriginal()),
  persistShoppingCards: vi.fn(async () => 0),
}));
vi.mock('../lib/opportunity-generator.js', () => ({ generateContentOpportunities: vi.fn() }));
vi.mock('../lib/prompt-clusters.js', () => ({ refreshPromptClusters: vi.fn() }));
vi.mock('../lib/site-pages.js', () => ({ refreshSitePages: vi.fn() }));
vi.mock('../lib/target-url-stats.js', () => ({ updateTargetUrlStats: vi.fn() }));
vi.mock('../lib/citation-rows.js', () => ({ persistCitationRows: vi.fn() }));

const cloud = vi.hoisted(() => ({ on: true }));
vi.mock('../config/plans.js', async (importOriginal) => ({
  ...(await importOriginal()),
  isCloud: () => cloud.on,
}));
const answeredToday = vi.hoisted(() => ({ keys: new Set(), fail: false, gate: null }));
vi.mock('../lib/answered-today.js', async (importOriginal) => ({
  ...(await importOriginal()),
  answeredTodayKeys: vi.fn(async () => {
    if (answeredToday.gate) await answeredToday.gate();
    if (answeredToday.fail) throw new Error('timeout');
    return new Map([...answeredToday.keys].map((key) => [key, 1]));
  }),
}));

const { processTrackingJob } = await import('./tracking-worker.js');
const { submitPromptTask, pollScraperResult } = await import('../lib/cloro-scraper.js');
const { answerKey } = await import('../lib/answered-today.js');
const { resetOutOfRunRollups } = await import('../lib/out-of-run-rollups.js');
const { heldAnswerCount } = await import('../lib/answer-claims.js');

beforeEach(() => {
  vi.stubEnv('CLORO_WEBHOOK_URL', '');
  taskIds = 0;
  db.rpc = [];
  db.answeredAt = new Date().toISOString();
  cloud.on = true;
  db.dailyRuns = 1;
  db.maxRuns = 1;
  db.frequency = 'daily';
  db.weeklyDay = 1;
  db.override = null;
  db.plan = 'growth';
  db.misses = [];
  db.missesError = null;
  answeredToday.keys = new Set();
  answeredToday.fail = false;
  answeredToday.gate = null;
  vi.mocked(submitPromptTask).mockClear();
  resetOutOfRunRollups();
  settleTrackingRun.mockReset().mockResolvedValue({ stamped: true, lateStamp: null });
});

afterEach(() => {
  resetOutOfRunRollups();
  vi.unstubAllEnvs();
});

const asked = () => vi.mocked(submitPromptTask).mock.calls.map(([t]) => t.promptId);
const run = (opts) =>
  processTrackingJob({ brandId: 'b1', source: 'manual', job: { progress() {} }, ...opts });

describe('one answer a day', () => {
  it('asks only the prompts not answered today on a run of the whole brand', async () => {
    answeredToday.keys = new Set([answerKey({ promptId: 'p1', platform: 'chatgpt-web' })]);
    await run({});
    expect(asked()).toEqual(['p2']);
  });

  it('asks nothing when every prompt was answered today', async () => {
    answeredToday.keys = new Set([
      answerKey({ promptId: 'p1', platform: 'chatgpt-web' }),
      answerKey({ promptId: 'p2', platform: 'chatgpt-web' }),
    ]);
    const result = await run({ promptIds: ['p1', 'p2'] });
    expect(asked()).toEqual([]);
    expect(result.resultCount ?? 0).toBe(0);
  });

  it('asks everything when today’s answers can’t be read, as tracking must go on', async () => {
    answeredToday.fail = true;
    await run({});
    expect(asked().sort()).toEqual(['p1', 'p2']);
  });

  it('skips nothing when self-hosted, where the provider bill is the install’s own', async () => {
    cloud.on = false;
    answeredToday.keys = new Set([answerKey({ promptId: 'p1', platform: 'chatgpt-web' })]);
    await run({});
    expect(asked().sort()).toEqual(['p1', 'p2']);
  });
});

/**
 * Runs per day (00638, daily-runs.js): a prompt on two runs, in a brand
 * without a time zone, runs at 02:00 and 14:00 UTC. Answered once today, it
 * is asked again from 14:00, and not before.
 */
describe('a prompt on more than one run a day', () => {
  const answeredOnce = () =>
    new Set([
      answerKey({ promptId: 'p1', platform: 'chatgpt-web' }),
      answerKey({ promptId: 'p2', platform: 'chatgpt-web' }),
    ]);
  afterEach(() => vi.useRealTimers());

  it('is asked again once its second run hour has come', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T15:30:00Z'));
    db.dailyRuns = 2;
    db.maxRuns = 2;
    answeredToday.keys = answeredOnce();
    await run({});
    expect(asked()).toEqual(['p1']);
  });

  it('is not asked again before its second run hour', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
    db.dailyRuns = 2;
    db.maxRuns = 2;
    answeredToday.keys = answeredOnce();
    await run({});
    expect(asked()).toEqual([]);
  });

  it('runs once a day where staff turned it off, whatever the prompt says', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T15:30:00Z'));
    db.dailyRuns = 2;
    db.maxRuns = 1;
    answeredToday.keys = answeredOnce();
    await run({});
    expect(asked()).toEqual([]);
  });
});

/**
 * Two runs of a brand started close together (2026-12-11: setup's first run
 * and its new prompts' run) both read today's answers before either asked
 * anything. The second leaves out what the first is asking (answer-claims.js).
 */
describe('two runs of a brand at once', () => {
  /** Holds every run at today's answers until `count` runs have read them. */
  const readTogether = (count) => {
    let waiting = 0;
    let open;
    const opened = new Promise((resolve) => (open = resolve));
    answeredToday.gate = () => {
      waiting += 1;
      if (waiting === count) open();
      return opened;
    };
  };

  it('asks each prompt once, and frees the pairs when the runs end', async () => {
    readTogether(2);
    await Promise.all([run({}), run({ promptIds: ['p1', 'p2'] })]);
    expect(asked().sort()).toEqual(['p1', 'p2']);
    expect(heldAnswerCount('b1')).toBe(0);

    // A later run is not held back by them: today's answers decide.
    answeredToday.gate = null;
    vi.mocked(submitPromptTask).mockClear();
    await run({});
    expect(asked().sort()).toEqual(['p1', 'p2']);
  });

  it('asks both when self-hosted, as before', async () => {
    cloud.on = false;
    readTogether(2);
    await Promise.all([run({}), run({})]);
    expect(asked().sort()).toEqual(['p1', 'p1', 'p2', 'p2']);
  });
});

/**
 * Weekly tracking (00659, weekly-tracking.js): a full run asks a weekly
 * prompt only on its weekday in the brand's zone (UTC here, a brand without
 * one); Track now asks it any day. 2026-12-21 is a Monday.
 */
describe('a weekly prompt', () => {
  afterEach(() => vi.useRealTimers());
  const at = (iso) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
  };

  it('is asked by the daily run on its day', async () => {
    at('2026-12-21T02:30:00Z');
    db.frequency = 'weekly';
    await run({ source: 'scheduled' });
    expect(asked().sort()).toEqual(['p1', 'p2']);
  });

  it('is not asked by a run of the whole brand on another day', async () => {
    at('2026-12-23T02:30:00Z');
    db.frequency = 'weekly';
    await run({});
    expect(asked()).toEqual(['p2']);
  });

  it('runs on the day it was given', async () => {
    at('2026-12-24T02:30:00Z');
    db.frequency = 'weekly';
    db.weeklyDay = 4;
    await run({});
    expect(asked().sort()).toEqual(['p1', 'p2']);
  });

  it('is asked by Track now any day, once a day', async () => {
    at('2026-12-23T10:00:00Z');
    db.frequency = 'weekly';
    await run({ promptIds: ['p1'] });
    expect(asked()).toContain('p1');
    vi.mocked(submitPromptTask).mockClear();
    answeredToday.keys = new Set([answerKey({ promptId: 'p1', platform: 'chatgpt-web' })]);
    await run({ promptIds: ['p1'] });
    expect(asked()).not.toContain('p1');
  });

  it('runs daily where the workspace may not have weekly tracking', async () => {
    at('2026-12-23T02:30:00Z');
    db.frequency = 'weekly';
    db.override = 'off';
    await run({});
    expect(asked().sort()).toEqual(['p1', 'p2']);
    vi.mocked(submitPromptTask).mockClear();
    db.override = null;
    db.plan = 'starter';
    // getPlan reads the plan on the cloud only.
    vi.stubEnv('IS_CLOUD', 'true');
    await run({});
    expect(asked().sort()).toEqual(['p1', 'p2']);
  });

  it('runs weekly off the cloud too', async () => {
    at('2026-12-23T02:30:00Z');
    cloud.on = false;
    db.frequency = 'weekly';
    await run({});
    expect(asked()).toEqual(['p2']);
  });
});

/**
 * Missing answers caught up the same day (00692, tracking-catch-up.js): a
 * catch-up run asks only the day's empty cells, on the cloud or not.
 */
describe('a catch-up run', () => {
  const legacyAsked = () => vi.mocked(submitPromptTask).mock.calls.map(([t]) => t.legacy);

  it('asks the day’s run again for what has no answer, without stamping a run', async () => {
    cloud.on = false;
    answeredToday.keys = new Set([answerKey({ promptId: 'p1', platform: 'chatgpt-web' })]);
    await run({ source: 'catch_up', catchUp: { kind: 'day', askedBefore: db.answeredAt } });
    expect(asked()).toEqual(['p2']);
    expect(settleTrackingRun).not.toHaveBeenCalled();
    // Never the nightly run's ChatGPT fan-out: it was asked for already.
    expect(legacyAsked()).toEqual([false]);
  });

  it('never asks a cell whose platform showed no answer: that is the day’s result', async () => {
    db.misses = [{ prompt_id: 'p2', platform: 'chatgpt-web', region: '', reason: 'no_overview' }];
    await run({ source: 'catch_up', catchUp: { kind: 'day' } });
    expect(asked()).toEqual(['p1']);
  });

  it('keeps each cell it asks again that nothing was kept for, so its answer counts as caught up', async () => {
    db.misses = [{ prompt_id: 'p1', platform: 'chatgpt-web', region: '', reason: 'failed' }];
    await run({ source: 'catch_up', catchUp: { kind: 'day' } });
    expect(asked().sort()).toEqual(['p1', 'p2']);
    // p1 was kept already (failed); p2 never came back.
    expect(db.rpc.filter(([fn]) => fn === 'record_tracking_miss')).toEqual([
      ['record_tracking_miss', 'no_answer', null],
    ]);
  });

  it('a retry asks its own cells only', async () => {
    await run({
      source: 'catch_up',
      promptIds: ['p1', 'p2'],
      catchUp: { kind: 'retry', cells: [answerKey({ promptId: 'p2', platform: 'chatgpt-web' })] },
    });
    expect(asked()).toEqual(['p2']);
  });

  it('asks nothing when today’s empty cells can’t be read', async () => {
    db.missesError = { message: 'timeout' };
    await expect(run({ source: 'catch_up', catchUp: { kind: 'day' } })).rejects.toThrow(
      /empty cells today/,
    );
    expect(asked()).toEqual([]);
  });

  it('keeps a failed job’s cell, to be asked again', async () => {
    vi.mocked(pollScraperResult).mockRejectedValueOnce(
      Object.assign(new Error('Cloro task t1 failed: blocked'), { taskFailed: true }),
    );
    await run({ promptIds: ['p1'] });
    expect(db.rpc).toContainEqual(['record_tracking_miss', 'failed', null]);
  });

  it('keeps no AI Overview as a result, not a failure', async () => {
    vi.mocked(pollScraperResult).mockRejectedValueOnce(
      Object.assign(new Error('Google did not return an AI Overview'), { noAnswer: true }),
    );
    await run({ promptIds: ['p1'] });
    expect(db.rpc).toContainEqual(['record_tracking_miss', 'no_overview', null]);
  });
});
