// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CITATIONS_FILTERS } from '@/components/citations/filter-bar';
import { createReadTiming, withReadTiming } from '@/lib/perf/read-timing';

/**
 * Pre-warming the Visibility result cache after a run (prewarm.ts): the
 * common views stored under the keys the pages look up, with the service
 * role and no member, inside the settling window only on the server's
 * settle signal, never a partial result, within its budget.
 */

const BRAND = 'b1';
// Noon UTC: clear of the midnight margin.
const NOW = Date.parse('2026-11-29T12:00:00.000Z');
// The run stamped a minute ago: inside the settling window.
const STAMP = '2026-11-29T11:59:00.000Z';
const STAMP_DB = '2026-11-29T11:59:00+00:00';
const ANSWER = '2026-11-29T11:58:30.000Z';

let brand: { id: string; organization_id: string } | null;
let markers: Record<string, string | null>;

function builder(answer: () => { data: unknown; error: unknown }) {
  const b: Record<string, unknown> = { maybeSingle: async () => answer() };
  for (const m of ['select', 'eq', 'not', 'order', 'limit']) b[m] = () => b;
  return b;
}

const MARKER_COLUMN: Record<string, string> = {
  prompt_results: 'created_at',
  tracking_runs: 'completed_at',
  mentions_perception_snapshots: 'computed_at',
  sentiment_overrides: 'created_at',
};

// No member here: the user's client must never be reached.
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    throw new Error('no session in a pre-warm');
  },
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) =>
      builder(() =>
        table === 'brands'
          ? { data: brand, error: null }
          : { data: { [MARKER_COLUMN[table]]: markers[table] ?? null }, error: null },
      ),
  },
}));

const store = new Map<string, unknown>();
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => Promise<unknown>, keyParts: string[]) => async () => {
    const key = keyParts.join('|');
    if (!store.has(key)) store.set(key, await fn());
    return store.get(key);
  },
  revalidateTag: vi.fn(),
}));

// The loaders: what each read computes. The Overview's goes through the
// cache as getInsightsData does (its windowed figures, never a partial one).
const computed = vi.fn();
let insightsValue: (opts: Record<string, unknown>) => unknown = () => ({ failedSections: [] });
let delayMs = 0;
const answer = async (name: string, value: unknown) => {
  computed(name);
  if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  return value;
};
vi.mock('@/lib/actions/tracking', async () => {
  const { cachedVisibilityRead } = await import('@/lib/visibility-cache');
  return {
    getBrandFilterOptions: () => answer('filterOptions', { regions: [], models: ['m'] }),
    getInsightsData: (brandId: string, opts: Record<string, unknown>) =>
      cachedVisibilityRead({
        read: 'insights',
        brandId,
        key: { days: opts.days ?? null, anchor24h: opts.anchor24h },
        compute: () => answer('insights', insightsValue(opts)),
        storable: (v) => ((v as { failedSections?: unknown[] }).failedSections ?? []).length === 0,
      }),
  };
});
vi.mock('@/lib/actions/mentions', () => ({
  getMentionsOverview: () => answer('mentionsOverview', { total: 3 }),
  listMentions: () => answer('mentionsList', { total: 3, rows: [] }),
  getMentionsPerception: () => answer('mentionsPerception', { terms: [] }),
}));
vi.mock('@/lib/actions/citations', () => ({
  getCitationsOverview: () => answer('citationsOverview', { domains: [] }),
  getCitationGaps: () => answer('citationGaps', { gaps: [] }),
  getOwnCitedPages: () => answer('ownCitedPages', { pages: [] }),
}));

vi.mock('@/lib/creators/list-read', async () => {
  const { cachedVisibilityRead } = await import('@/lib/visibility-cache');
  return {
    readCreatorList: (_client: unknown, brandId: string) =>
      cachedVisibilityRead({
        read: 'creatorStats',
        brandId,
        key: 'creators',
        compute: () => answer('creators', { a: 1 }),
      }),
  };
});

const { prewarmVisibility, PREWARM_CITATIONS_DEFAULTS } = await import('./prewarm');
const { cachedVisibilityRead } = await import('./index');
const { CACHED_VISIBILITY_READS } = await import('./keys');
const { resetDataVersionMemo } = await import('./version');
const { withDbClient } = await import('@/lib/supabase/scoped');
const { supabaseAdmin } = await import('@/lib/supabase/admin');

const ALL_VIEWS = [
  'insights:24h',
  'filterOptions',
  'citationsOverview',
  'mentionsOverview',
  'mentionsList',
  'citationGaps',
  'ownCitedPages',
  'mentionsPerception',
  'creators',
  'insights:7d',
  'insights:30d',
  'insights:90d',
];

const warm = (over: Partial<Parameters<typeof prewarmVisibility>[0]> = {}, options = {}) =>
  prewarmVisibility(
    { brandId: BRAND, runId: 'run-1', completedAt: STAMP, perception: true, ...over },
    options,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  process.env.VISIBILITY_CACHE_ENABLED = 'true';
  delete process.env.VISIBILITY_CACHE_ORGS;
  brand = { id: BRAND, organization_id: 'org-1' };
  markers = {
    prompt_results: ANSWER,
    tracking_runs: STAMP_DB,
    mentions_perception_snapshots: STAMP_DB,
    sentiment_overrides: null,
  };
  insightsValue = () => ({ failedSections: [] });
  delayMs = 0;
  store.clear();
  resetDataVersionMemo();
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  delete process.env.VISIBILITY_CACHE_ENABLED;
  delete process.env.VISIBILITY_CACHE_ORGS;
  vi.restoreAllMocks();
});

describe('prewarmVisibility', () => {
  it('stores every common view right after the stamp, on the server’s signal', async () => {
    const out = await warm();
    expect(out.skipped).toBeUndefined();
    expect(Object.keys(out.views).sort()).toEqual([...ALL_VIEWS].sort());
    for (const view of ALL_VIEWS) expect(out.views[view]).toMatchObject({ result: 'stored' });
    expect(store.size).toBe(ALL_VIEWS.length);
    // One log line for the brand, with each view's result.
    const lines = vi.mocked(console.log).mock.calls.filter((c) => c[0] === '[visibility/prewarm]');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0][1] as string)).toMatchObject({
      brandId: BRAND,
      runId: 'run-1',
      views: { 'insights:24h': { result: 'stored' } },
    });

    // Again: already there, nothing computed.
    computed.mockClear();
    const again = await warm();
    for (const view of ALL_VIEWS) expect(again.views[view]).toMatchObject({ result: 'cached' });
    expect(computed).not.toHaveBeenCalled();
  });

  it('stores under the key the page looks up once settled', async () => {
    await warm();
    // The page's own read, 20 minutes on (settled), through a member's
    // access check (here the admin client stands in for it).
    vi.setSystemTime(NOW + 20 * 60_000);
    resetDataVersionMemo();
    computed.mockClear();
    const timing = createReadTiming();
    const query = {
      from: new Date(NOW + 20 * 60_000 - 30 * 86_400_000).toISOString(),
    };
    await withDbClient(supabaseAdmin as never, () =>
      withReadTiming(timing, () =>
        cachedVisibilityRead({
          read: 'mentionsOverview',
          brandId: BRAND,
          key: CACHED_VISIBILITY_READS.mentionsOverview!([query], Date.now()),
          compute: async () => {
            computed('page');
            return { total: 0 };
          },
        }),
      ),
    );
    expect(timing.cache).toEqual({ status: 'hit' });
    expect(computed).not.toHaveBeenCalled();
  });

  it('reads nothing with the cache off', async () => {
    delete process.env.VISIBILITY_CACHE_ENABLED;
    const out = await warm();
    expect(out.skipped).toBe('cache_off');
    expect(out.views).toEqual({});
    expect(computed).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it('reads nothing for a workspace the cache is not on for', async () => {
    process.env.VISIBILITY_CACHE_ORGS = 'org-2, org-3';
    const out = await warm();
    expect(out.skipped).toBe('org_off');
    expect(computed).not.toHaveBeenCalled();
    expect(store.size).toBe(0);

    process.env.VISIBILITY_CACHE_ORGS = 'ORG-1';
    expect((await warm()).views['insights:24h']).toMatchObject({ result: 'stored' });
  });

  it('reads nothing for a brand that is gone', async () => {
    brand = null;
    expect((await warm()).skipped).toBe('not_found');
    expect(computed).not.toHaveBeenCalled();
  });

  it('waits out the window when a later run stamped since', async () => {
    markers.tracking_runs = '2026-11-29T11:59:30+00:00';
    const out = await warm();
    expect(out.skipped).toBe('settling');
    expect(computed).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it('waits out the window when an answer came after the stamp', async () => {
    markers.prompt_results = '2026-11-29T11:59:10.000Z';
    expect((await warm()).skipped).toBe('settling');
    expect(computed).not.toHaveBeenCalled();
  });

  it('needs no signal once the brand is settled', async () => {
    markers.prompt_results = '2026-11-29T09:00:00.000Z';
    markers.tracking_runs = '2026-11-29T09:00:00+00:00';
    const out = await warm({ completedAt: '2026-11-28T09:00:00.000Z' });
    expect(out.views['citationsOverview']).toMatchObject({ result: 'stored' });
  });

  it('never stores a partial Overview', async () => {
    insightsValue = (opts) => ({ failedSections: opts.anchor24h ? ['trend'] : [] });
    const out = await warm();
    expect(out.views['insights:24h']).toMatchObject({ result: 'skip', reason: 'partial' });
    expect(out.views['insights:7d']).toMatchObject({ result: 'stored' });
    expect(store.size).toBe(ALL_VIEWS.length - 1);
  });

  it('leaves Perception out when its snapshots were not refreshed', async () => {
    const out = await warm({ perception: false });
    expect(out.views['mentionsPerception']).toBeUndefined();
    expect(computed).not.toHaveBeenCalledWith('mentionsPerception');
  });

  it('reports a failed view and goes on with the rest', async () => {
    insightsValue = (opts) => {
      if (opts.anchor24h) throw new Error('boom');
      return { failedSections: [] };
    };
    const out = await warm();
    // The cache reads it live once more, which fails too.
    expect(out.views['insights:24h']).toMatchObject({ result: 'fail' });
    expect(out.views['citationGaps']).toMatchObject({ result: 'stored' });
  });

  it('starts nothing after its budget and reports a view still running as timed out', async () => {
    delayMs = 60;
    const out = await warm({}, { budgetMs: 30, concurrency: 2 });
    expect(out.views['insights:24h']).toMatchObject({ result: 'timeout' });
    expect(out.views['filterOptions']).toMatchObject({ result: 'timeout' });
    expect(out.views['citationsOverview']).toEqual({ result: 'skip', reason: 'budget', ms: 0 });
    expect(out.views['insights:90d']).toEqual({ result: 'skip', reason: 'budget', ms: 0 });
    expect(computed).toHaveBeenCalledTimes(2);
    // Let the reads still running finish before the next test.
    await new Promise((r) => setTimeout(r, 80));
  });

  it('warms the Citations page’s own defaults', () => {
    expect(PREWARM_CITATIONS_DEFAULTS.datePreset).toBe(DEFAULT_CITATIONS_FILTERS.datePreset);
    expect(PREWARM_CITATIONS_DEFAULTS.sourceScope).toBe(DEFAULT_CITATIONS_FILTERS.sourceScope);
    expect(DEFAULT_CITATIONS_FILTERS).toMatchObject({
      platform: '',
      region: '',
      topic: '',
      prompt: '',
    });
  });
});
