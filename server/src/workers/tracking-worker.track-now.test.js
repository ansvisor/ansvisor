import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Track now (a run of some prompts only, as a prompt analyzed when added):
 * it stamps no run, so its answers reach the rollups every Visibility page
 * reads when the batch is in, before the job reports done, each rollup once,
 * rather than at the next morning's sweep (out-of-run-rollups.js).
 */

const db = vi.hoisted(() => ({ rpc: [], answeredAt: null }));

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
            { id: 'p1', text: 'best x', platforms: ['chatgpt-web'] },
            { id: 'p2', text: 'cheap x', platforms: ['chatgpt-web'] },
          ],
          error: null,
        };
      case 'tracking_runs':
        if (did('insert')) return { data: { id: 'r1', started_at: db.answeredAt }, error: null };
        if (did('not')) return { data: [{ id: 'yesterday' }], error: null };
        return { error: null };
      case 'prompt_results':
        return { data: { id: 'result-1', created_at: db.answeredAt }, error: null };
      default:
        return { data: null, error: null };
    }
  };
  return {
    default: {
      rpc: async (fn, args) => {
        db.rpc.push([fn, args.p_day_from ?? null, args.p_day_to ?? null]);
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

const { processTrackingJob } = await import('./tracking-worker.js');
const { resetOutOfRunRollups } = await import('../lib/out-of-run-rollups.js');
const { utcDay } = await import('../lib/insights-rollups.js');

beforeEach(() => {
  vi.stubEnv('CLORO_WEBHOOK_URL', '');
  taskIds = 0;
  db.rpc = [];
  db.answeredAt = new Date().toISOString();
  resetOutOfRunRollups();
  settleTrackingRun.mockReset().mockResolvedValue({ stamped: true, lateStamp: null });
});

afterEach(() => {
  resetOutOfRunRollups();
  vi.unstubAllEnvs();
});

const track = (opts) =>
  processTrackingJob({ brandId: 'b1', source: 'manual', job: { progress() {} }, ...opts });

describe('processTrackingJob, Track now', () => {
  it('refreshes every rollup the Visibility pages read once for the batch, before it reports done', async () => {
    const today = utcDay();
    const result = await track({ promptIds: ['p1', 'p2'] });

    expect(result.resultCount).toBe(2);
    expect(settleTrackingRun).not.toHaveBeenCalled();
    // Insights (and the Topics sums), Citations, Mentions and their terms,
    // then Perception's 7, 30 and 90-day views and Lost this week's view
    // (00595): each once, for today.
    expect(db.rpc).toEqual([
      ['refresh_insights_daily', today, today],
      ['refresh_citations_daily', today, today],
      ['refresh_mentions_daily', today, today],
      ['refresh_mention_terms', today, today],
      ['refresh_mentions_perception_snapshot', null, null],
      ['refresh_mentions_perception_snapshot', null, null],
      ['refresh_mentions_perception_snapshot', null, null],
      ['refresh_visibility_lost_snapshot', null, null],
    ]);
  });

  it('does the same for one prompt analyzed when added', async () => {
    await track({ promptId: 'p1' });
    expect(db.rpc.filter(([fn]) => fn === 'refresh_insights_daily')).toHaveLength(1);
  });

  it("leaves a full run's days to its stamp", async () => {
    await track({});
    expect(settleTrackingRun).toHaveBeenCalledTimes(1);
    expect(db.rpc).toEqual([]);
  });
});
