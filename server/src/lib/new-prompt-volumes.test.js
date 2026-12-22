import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A prompt added after setup gets its keyword analysis (its funnel stage and
 * Demand) within minutes: when the web app asks, after a short wait that
 * gathers prompts added one by one, and every ten minutes for any that
 * weren't asked for.
 */

const tables = {};
// The workspace's automatic job settings (automation-jobs.js, scale plan PR 6): every job on, nothing counted.
vi.mock('./automation-jobs.js', () => ({
  automationJobBlocked: async () => null,
  recordJobUnits: async () => {},
}));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const filters = [];
      const builder = {
        select: () => builder,
        eq: (column, value) => (filters.push(['eq', column, value]), builder),
        gte: (column, value) => (filters.push(['gte', column, value]), builder),
        in: (column, values) => (filters.push(['in', column, values]), builder),
        order: () => builder,
        range: (from, to) => (filters.push(['range', from, to]), builder),
        then: (resolve) => resolve(tables[table](filters)),
      };
      return builder;
    },
  },
}));
vi.mock('./volume-analysis.js', () => ({ analyzeBrandVolumes: vi.fn() }));
vi.mock('./active-subscriptions.js', () => ({ brandStopReasons: vi.fn() }));
vi.mock('./dataforseo.js', () => ({ isDataForSeoConfigured: vi.fn() }));

const {
  NEW_PROMPT_DELAY_MS,
  NEW_PROMPT_WINDOW_MS,
  newPromptsWithoutAnalysis,
  queueNewPromptVolumes,
  sweepNewPromptVolumes,
} = await import('./new-prompt-volumes.js');

const NOW = Date.parse('2026-12-14T15:00:00Z');

/** Every call lands in `calls`, in order; `stopped` brands have a reason, `busy` ones a run in flight. */
function deps({
  stopped = {},
  busy = [],
  fail = [],
  missing = new Map(),
  configured = true,
  stops = {},
} = {}) {
  const calls = [];
  const held = new Set(busy);
  return {
    calls,
    held,
    deps: {
      configured: () => configured,
      stopReasons: async (ids, options) => (
        calls.push(['reasons', ids, options.paused]),
        (id) => stopped[id] ?? null
      ),
      newPrompts: async (since) => (calls.push(['newPrompts', since]), missing),
      analyze: async (id, options) => {
        calls.push(['analyze', id, options.onlyMissing, options.outdated ?? false]);
        if (fail.includes(id)) throw new Error('model down');
        return [{ promptId: `${id}-1` }, { promptId: `${id}-2`, error: 'no keywords' }];
      },
      claim: (id) => {
        if (held.has(id)) return false;
        held.add(id);
        calls.push(['claim', id]);
        return true;
      },
      track: () => {},
      release: (id) => (calls.push(['release', id]), held.delete(id)),
      // Each brand's workspace is named after it; `stops` says which skip.
      orgsOf: async (ids) => new Map(ids.map((id) => [id, `org-${id}`])),
      jobCheck: () => async (orgId) => stops[orgId] ?? false,
      record: async (orgId, job, units) => calls.push(['record', orgId, job, units]),
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  // Let any brand still waiting run, so no ask carries into the next test.
  await vi.runAllTimersAsync();
  vi.useRealTimers();
});

describe('queueNewPromptVolumes', () => {
  it('claims the brand at once, so the Prompts page sees it, and runs after the wait', async () => {
    const d = deps();
    expect(await queueNewPromptVolumes('b1', { deps: d.deps })).toEqual({ queued: true });
    expect(d.calls).toEqual([
      ['reasons', ['b1'], true],
      ['claim', 'b1'],
    ]);

    await vi.advanceTimersByTimeAsync(NEW_PROMPT_DELAY_MS - 1);
    expect(d.calls.some(([call]) => call === 'analyze')).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    // Only the prompts with none, not those the nightly sweep makes again (00626).
    expect(d.calls.slice(2)).toEqual([
      ['analyze', 'b1', true, false],
      ['release', 'b1'],
    ]);
  });

  it('makes one run of prompts added one by one, after the last ask', async () => {
    const d = deps();
    await queueNewPromptVolumes('b1', { deps: d.deps });
    await vi.advanceTimersByTimeAsync(NEW_PROMPT_DELAY_MS - 1000);
    await queueNewPromptVolumes('b1', { deps: d.deps });
    await vi.advanceTimersByTimeAsync(NEW_PROMPT_DELAY_MS - 1);
    expect(d.calls.filter(([call]) => call === 'analyze')).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(d.calls.filter(([call]) => call === 'claim' || call === 'analyze')).toEqual([
      ['claim', 'b1'],
      ['analyze', 'b1', true, false],
    ]);
  });

  it('runs once a run in flight has ended, and leaves it to the sweep if it hasn’t', async () => {
    const free = deps({ busy: ['b1'] });
    await queueNewPromptVolumes('b1', { deps: free.deps });
    free.held.delete('b1');
    await vi.advanceTimersByTimeAsync(NEW_PROMPT_DELAY_MS);
    expect(free.calls.slice(1)).toEqual([
      ['claim', 'b1'],
      ['analyze', 'b1', true, false],
      ['release', 'b1'],
    ]);

    const still = deps({ busy: ['b2'] });
    expect(await queueNewPromptVolumes('b2', { deps: still.deps })).toEqual({ queued: true });
    await vi.advanceTimersByTimeAsync(NEW_PROMPT_DELAY_MS);
    expect(still.calls.slice(1)).toEqual([]);
    expect(still.held.has('b2')).toBe(true);
  });

  it('gives the brand back when the run fails', async () => {
    const d = deps({ fail: ['b1'] });
    await queueNewPromptVolumes('b1', { deps: d.deps });
    await vi.advanceTimersByTimeAsync(NEW_PROMPT_DELAY_MS);
    expect(d.calls.slice(-2)).toEqual([
      ['analyze', 'b1', true, false],
      ['release', 'b1'],
    ]);
    expect(d.held.size).toBe(0);
  });

  it('queues nothing for a demo, paused or stopped brand, or a plan that ended', async () => {
    for (const reason of ['demo_brand', 'brand_paused', 'subscription_inactive']) {
      const d = deps({ stopped: { b1: reason } });
      expect(await queueNewPromptVolumes('b1', { deps: d.deps })).toEqual({
        queued: false,
        reason,
      });
      expect(d.held.size).toBe(0);
    }
  });

  it('queues nothing without DataForSEO, where the lookup would fail after the model calls', async () => {
    const d = deps({ configured: false });
    expect(await queueNewPromptVolumes('b1', { deps: d.deps })).toEqual({
      queued: false,
      reason: 'off',
    });
    expect(d.calls).toEqual([]);
  });
});

describe('sweepNewPromptVolumes', () => {
  it('looks back two days, and analyzes the brands with the most new prompts first', async () => {
    const d = deps({
      missing: new Map([
        ['small', 3],
        ['large', 40],
      ]),
    });
    const outcome = await sweepNewPromptVolumes({ now: NOW, deps: d.deps });
    expect(d.calls[0]).toEqual(['newPrompts', new Date(NOW - NEW_PROMPT_WINDOW_MS).toISOString()]);
    expect(d.calls.filter(([call]) => call === 'analyze')).toEqual([
      ['analyze', 'large', true, false],
      ['analyze', 'small', true, false],
    ]);
    expect(outcome).toEqual({
      analyzed: 2,
      brands: 2,
      deferred: 0,
      busy: 0,
      skipped: 0,
      failed: 0,
    });
  });

  it('skips stopped brands, busy ones and ones already asked for; defers past its limit', async () => {
    const asked = deps();
    await queueNewPromptVolumes('asked', { deps: asked.deps });

    const d = deps({
      missing: new Map([
        ['asked', 5],
        ['paused', 9],
        ['busy', 8],
        ['big', 30],
        ['fits', 4],
      ]),
      stopped: { paused: 'brand_paused' },
      busy: ['busy'],
    });
    const outcome = await sweepNewPromptVolumes({ now: NOW, limit: 10, deps: d.deps });
    expect(d.calls.filter(([call]) => call === 'analyze')).toEqual([
      ['analyze', 'fits', true, false],
    ]);
    expect(outcome).toEqual({
      analyzed: 1,
      brands: 1,
      deferred: 1,
      busy: 1,
      skipped: 0,
      failed: 0,
    });
  });

  it('skips a workspace whose demand analysis is off or capped, and counts what it analyzed', async () => {
    const d = deps({
      missing: new Map([
        ['off', 5],
        ['capped', 4],
        ['open', 2],
      ]),
      stops: { 'org-off': 'off', 'org-capped': 'cap' },
    });
    const outcome = await sweepNewPromptVolumes({ now: NOW, deps: d.deps });
    expect(d.calls.filter(([call]) => call === 'analyze' || call === 'record')).toEqual([
      ['analyze', 'open', true, false],
      ['record', 'org-open', 'demand_analysis', 1],
    ]);
    expect(outcome).toMatchObject({ analyzed: 1, brands: 1, skipped: 2 });
  });

  it('counts a brand whose run fails, gives it back and goes on', async () => {
    const d = deps({
      missing: new Map([
        ['bad', 6],
        ['good', 2],
      ]),
      fail: ['bad'],
    });
    const outcome = await sweepNewPromptVolumes({ now: NOW, deps: d.deps });
    expect(outcome).toEqual({
      analyzed: 1,
      brands: 1,
      deferred: 0,
      busy: 0,
      skipped: 0,
      failed: 1,
    });
    expect(d.held.size).toBe(0);
  });

  it('does nothing without DataForSEO, and isn’t joined by the next while it runs', async () => {
    expect(await sweepNewPromptVolumes({ deps: deps({ configured: false }).deps })).toEqual({
      skipped: 'off',
    });

    let finish;
    const slow = deps({ missing: new Map([['b1', 1]]) });
    slow.deps.analyze = () => new Promise((resolve) => (finish = resolve));
    const first = sweepNewPromptVolumes({ now: NOW, deps: slow.deps });
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    expect(await sweepNewPromptVolumes({ now: NOW, deps: slow.deps })).toEqual({
      skipped: 'running',
    });
    finish([]);
    await first;
  });
});

describe('newPromptsWithoutAnalysis', () => {
  it('counts, per brand, the recent active prompts that have no analysis', async () => {
    const reads = [];
    tables.prompts = (filters) => (
      reads.push(filters),
      {
        data: [
          { id: 'p1', prompt_sets: { brand_id: 'b1' } },
          { id: 'p2', prompt_sets: { brand_id: 'b1' } },
          { id: 'p3', prompt_sets: { brand_id: 'b2' } },
          { id: 'p4', prompt_sets: { brand_id: 'b2' } },
        ],
        error: null,
      }
    );
    tables.prompt_volumes = () => ({
      data: [{ prompt_id: 'p2' }, { prompt_id: 'p3' }],
      error: null,
    });

    const missing = await newPromptsWithoutAnalysis('2026-12-12T15:00:00.000Z');
    expect(Object.fromEntries(missing)).toEqual({ b1: 1, b2: 1 });
    expect(reads[0]).toEqual(
      expect.arrayContaining([
        ['eq', 'is_active', true],
        ['gte', 'created_at', '2026-12-12T15:00:00.000Z'],
      ]),
    );
  });

  it('reads nothing more when no prompt is new', async () => {
    tables.prompts = () => ({ data: [], error: null });
    tables.prompt_volumes = () => {
      throw new Error('not read');
    };
    expect((await newPromptsWithoutAnalysis('2026-12-12T15:00:00.000Z')).size).toBe(0);
  });
});
