import { describe, expect, it, vi } from 'vitest';

// The signal registry reaches the admin client at import time, whose config
// hard-exits without SUPABASE_* env (as in CI). Nothing under test touches it.
vi.mock('../../config/supabase.js', () => ({ default: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../pulse/metrics.js', () => ({ computePulseMetrics: vi.fn() }));

import { loadDefinitions } from './definitions/index.js';
import { DROP_KINDS, URGENT_KINDS, maturityOf, maturityWaits } from './maturity.js';
import { readMaturityFacts } from './maturity-read.js';

const definitions = (await loadDefinitions()).filter((definition) => definition.enabled !== false);
const byId = (id) => definitions.find((definition) => definition.id === id);
const NOW = new Date('2026-12-10T03:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
/** The wait every AI-answer, trend and drop kind adds: its finding lasting 3 passes. */
const LASTING = { unit: 'lasting', need: 3 };

describe('what each kind waits for', () => {
  it('names only kinds that exist', () => {
    for (const id of [...URGENT_KINDS, ...DROP_KINDS]) expect(byId(id)).toBeDefined();
  });

  it('gives Site Audit and setup kinds no wait: their evidence is the site', () => {
    for (const id of ['fix_canonical_tags', 'fix_structured_data', 'fix_low_scores']) {
      expect(maturityWaits(byId(id))).toEqual([]);
    }
  });

  it('gives urgent kinds no wait', () => {
    expect(maturityWaits(byId('fix_crawler_access'))).toEqual([]);
    expect(maturityWaits(byId('fix_broken_citation_targets'))).toEqual([]);
  });

  it('makes a brand-wide drop wait 3 nights', () => {
    expect(maturityWaits(byId('recover_visibility'))).toEqual([
      { unit: 'nights', need: 3 },
      LASTING,
    ]);
  });

  it('makes AI-answer kinds wait 7 runs', () => {
    for (const id of ['create_content_for_topics', 'close_competitor_gap', 'protect_visibility']) {
      expect(maturityWaits(byId(id))).toEqual([{ unit: 'runs', need: 7 }, LASTING]);
    }
  });

  it('makes trend kinds wait 28 days of each source they need', () => {
    expect(maturityWaits(byId('recover_search_performance'))).toEqual([
      { unit: 'runs', need: 7 },
      { unit: 'days', source: 'search_console', need: 28 },
      LASTING,
    ]);
    expect(maturityWaits(byId('protect_converting_ai_pages'))).toEqual([
      { unit: 'days', source: 'analytics', need: 28 },
      LASTING,
    ]);
    expect(maturityWaits(byId('recover_ai_traffic'))).toEqual([
      { unit: 'days', source: 'ai_traffic', need: 28 },
      LASTING,
    ]);
  });

  it('gives every kind a wait of known units only', () => {
    for (const definition of definitions) {
      for (const wait of maturityWaits(definition)) {
        expect(['runs', 'days', 'nights', 'lasting']).toContain(wait.unit);
        expect(wait.need).toBeGreaterThan(0);
      }
    }
  });
});

describe('maturityOf', () => {
  const topics = () => byId('create_content_for_topics');

  it('watches an AI-answer kind before its 7th run', () => {
    expect(maturityOf(topics(), { runs: 3, days: {}, now: NOW })).toEqual({
      mature: false,
      wait: { unit: 'runs', have: 3, need: 7 },
    });
  });

  it('publishes it from the 7th', () => {
    expect(maturityOf(topics(), { runs: 7, days: {}, now: NOW })).toEqual({
      mature: true,
      wait: null,
    });
  });

  it('names the wait with the most still to come', () => {
    const search = byId('recover_search_performance');
    expect(maturityOf(search, { runs: 5, days: { search_console: 10 }, now: NOW }).wait).toEqual({
      unit: 'days',
      source: 'search_console',
      have: 10,
      need: 28,
    });
    expect(maturityOf(search, { runs: 5, days: { search_console: 40 }, now: NOW }).wait).toEqual({
      unit: 'runs',
      have: 5,
      need: 7,
    });
  });

  it('counts a source with no data yet as day 0', () => {
    expect(maturityOf(byId('recover_ai_traffic'), { runs: 30, now: NOW }).wait).toEqual({
      unit: 'days',
      source: 'ai_traffic',
      have: 0,
      need: 28,
    });
  });

  it('counts a drop’s nights from its oldest signal, a little early or late', () => {
    const drop = byId('recover_visibility');
    const nights = (detected) =>
      maturityOf(drop, { runs: 60, signals: [{ detected_at: detected }], now: NOW });
    expect(nights(NOW.toISOString()).wait).toEqual({ unit: 'nights', have: 1, need: 3 });
    // Last night's pass ran a little later than tonight's.
    expect(nights(new Date(NOW.getTime() - 23 * 3_600_000).toISOString()).wait).toMatchObject({
      have: 2,
    });
    expect(nights(daysAgo(2)).mature).toBe(true);
    expect(
      maturityOf(drop, {
        runs: 60,
        signals: [{ detected_at: daysAgo(0) }, { detected_at: daysAgo(2) }],
        now: NOW,
      }).mature,
    ).toBe(true);
  });
});

describe('a finding that lasts (Plan v3, item 8)', () => {
  const topics = () => byId('create_content_for_topics');
  // Nightly passes recorded at 03:30 UTC, the latest last night; tonight's isn't recorded yet.
  const passTimes = [1, 2, 3, 4, 5].map((n) =>
    new Date(NOW.getTime() - n * 86_400_000 + 1_800_000).toISOString(),
  );
  /** A signal found by tonight's pass (0), or the pass `n` nights ago. */
  const foundNightsAgo = (n) => ({
    detected_at: new Date(NOW.getTime() - n * 86_400_000 + 600_000).toISOString(),
  });
  const judge = (definition, signals) =>
    maturityOf(definition, { runs: 60, days: {}, signals, passes: passTimes, now: NOW });

  it('watches a one-night drop: found tonight, it opens no action', () => {
    expect(judge(topics(), [foundNightsAgo(0)])).toEqual({
      mature: false,
      wait: { unit: 'lasting', have: 1, need: 3 },
    });
    expect(judge(byId('protect_visibility'), [foundNightsAgo(0)]).mature).toBe(false);
  });

  it('still watches it on its second night', () => {
    expect(judge(topics(), [foundNightsAgo(1)]).wait).toEqual({
      unit: 'lasting',
      have: 2,
      need: 3,
    });
  });

  it('opens the action once the finding has lasted 3 passes', () => {
    expect(judge(topics(), [foundNightsAgo(2)])).toEqual({ mature: true, wait: null });
    expect(judge(topics(), [foundNightsAgo(0), foundNightsAgo(4)]).mature).toBe(true);
  });

  it('opens urgent, Site Audit and setup kinds at once', () => {
    for (const id of [...URGENT_KINDS, 'fix_canonical_tags', 'fix_low_scores']) {
      expect(judge(byId(id), [foundNightsAgo(0)])).toEqual({ mature: true, wait: null });
    }
  });

  it('never opens one from a signal that closed before 3 passes', () => {
    // A closed signal isn't among the finding's open signals; what is left is new tonight.
    expect(judge(topics(), [foundNightsAgo(0)]).mature).toBe(false);
    // With nothing open left, no finding is judged: it is never made ready.
    expect(judge(topics(), []).mature).toBe(false);
  });

  it('waits with a drop’s nights too, whichever has more to go', () => {
    expect(judge(byId('recover_visibility'), [foundNightsAgo(1)]).wait).toMatchObject({
      have: 2,
      need: 3,
    });
    expect(judge(byId('recover_visibility'), [foundNightsAgo(2)]).mature).toBe(true);
  });

  it('is not judged without the passes read', () => {
    expect(
      maturityOf(topics(), { runs: 60, days: {}, signals: [foundNightsAgo(0)], now: NOW }).mature,
    ).toBe(true);
  });
});

describe('readMaturityFacts', () => {
  /** A client whose tables answer as given: `count` for signal_runs, else rows. */
  function db({ count = 0, rows = {}, fail = null } = {}) {
    const reads = [];
    return {
      reads,
      from(table) {
        const query = {
          table,
          filters: [],
          select() {
            return this;
          },
          eq(column, value) {
            this.filters.push([column, value]);
            return this;
          },
          order() {
            return this;
          },
          limit() {
            return this;
          },
          then(resolve) {
            reads.push(table);
            if (fail === table)
              return resolve({ data: null, count: null, error: { message: 'x' } });
            return resolve({ data: rows[table] ?? [], count, error: null });
          },
        };
        return query;
      },
    };
  }

  it("counts the brand's recorded runs, tonight's included", async () => {
    const client = db({ count: 2 });
    expect(await readMaturityFacts('b1', { now: NOW, db: client })).toEqual({
      runs: 3,
      days: {},
      passes: [],
    });
    expect(client.reads).toEqual(['signal_runs', 'signal_runs']);
  });

  it('reads the days of data of the trend sources asked for, 1 on the first', async () => {
    const client = db({
      count: 9,
      rows: {
        gsc_query_stats: [{ date: '2026-11-11' }],
        ga_ai_traffic_stats: [{ date: '2026-12-08' }],
        ai_traffic_logs: [{ created_at: '2026-12-10T01:00:00Z' }],
      },
    });
    const facts = await readMaturityFacts('b1', {
      now: NOW,
      sources: ['search_console', 'ai_traffic', 'volumes'],
      db: client,
    });
    expect(facts).toEqual({ runs: 10, days: { search_console: 30, ai_traffic: 3 }, passes: [] });
  });

  it('counts a source with no rows as day 0', async () => {
    const facts = await readMaturityFacts('b1', {
      now: NOW,
      sources: ['analytics'],
      db: db({ count: 9 }),
    });
    expect(facts.days).toEqual({ analytics: 0 });
  });

  it('fails when a read fails', async () => {
    await expect(
      readMaturityFacts('b1', {
        now: NOW,
        sources: ['search_console'],
        db: db({ fail: 'gsc_query_stats' }),
      }),
    ).rejects.toThrow();
  });
});
