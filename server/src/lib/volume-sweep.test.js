import { describe, expect, it, vi } from 'vitest';

/**
 * The nightly volume sweep: new prompts get their keyword analysis and old
 * volumes are read again, with no one pressing Analyze, within a limit.
 */

// The workspace's automatic job settings (automation-jobs.js, scale plan PR 6): every job on, nothing counted.
vi.mock('./automation-jobs.js', () => ({
  automationJobBlocked: async () => null,
  recordJobUnits: async () => {},
}));
vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./volume-analysis.js', () => ({
  analyzeBrandVolumes: vi.fn(),
  getVolumeProgress: vi.fn(),
  oldestVolumeFetch: vi.fn(),
  refreshBrandVolumes: vi.fn(),
}));
vi.mock('./tracking-brands.js', () => ({ listDailyTrackingBrands: vi.fn() }));
vi.mock('./active-subscriptions.js', () => ({ activeOrgFilter: vi.fn() }));
vi.mock('./dataforseo.js', () => ({ isDataForSeoConfigured: vi.fn() }));
// The run's AI budget check (sweep-ai-budget.js): no workspace spent unless a test says so.
vi.mock('./sweep-ai-budget.js', () => ({ sweepBudgetCheck: () => async () => false }));

const { STALE_DAYS, sweepPromptVolumes } = await import('./volume-sweep.js');

const NOW = Date.parse('2026-12-14T03:00:00Z');
const DAY = 86_400_000;
const daysAgo = (n) => new Date(NOW - n * DAY).toISOString();

/**
 * Brands as the sweep reads them: `{ id, org, total, analyzed, outdated, oldest }`.
 * Every call lands in `calls`, in order.
 */
function deps(brands, { subscribed = () => true, busy = [], fail = [] } = {}) {
  const calls = [];
  const held = new Set();
  const byId = new Map(brands.map((b) => [b.id, b]));
  return {
    calls,
    held,
    deps: {
      configured: () => true,
      listBrands: async () => ({
        data: brands.map((b) => ({ id: b.id, organization_id: b.org ?? 'org-1' })),
        error: null,
      }),
      activeOrgs: async () => subscribed,
      progress: async (id) => ({
        total: byId.get(id).total,
        analyzed: byId.get(id).analyzed,
        outdated: byId.get(id).outdated ?? 0,
      }),
      oldestFetch: async (id) => (calls.push(['oldest', id]), byId.get(id).oldest ?? null),
      analyze: async (id, options) => {
        calls.push(['analyze', id, options.onlyMissing, options.outdated]);
        if (fail.includes(id)) throw new Error('model down');
        const b = byId.get(id);
        const work = b.total - b.analyzed + (b.outdated ?? 0);
        return Array.from({ length: work }, (_, i) => ({ promptId: `${id}-${i}` }));
      },
      refresh: async (id) => (calls.push(['refresh', id]), []),
      claim: (id) => {
        if (busy.includes(id) || held.has(id)) return false;
        held.add(id);
        return true;
      },
      track: () => {},
      release: (id) => (calls.push(['release', id]), held.delete(id)),
    },
  };
}

describe('sweepPromptVolumes', () => {
  it('skips the model for a workspace whose AI budget is used up, still reading its old volumes', async () => {
    const { deps: d, calls } = deps([
      { id: 'a', org: 'spent', total: 5, analyzed: 0 },
      { id: 'b', org: 'spent', total: 4, analyzed: 4, oldest: daysAgo(STALE_DAYS + 1) },
      { id: 'c', org: 'room', total: 3, analyzed: 0 },
    ]);
    const budgetSpent = vi.fn(async (orgId) => orgId === 'spent');
    expect(await sweepPromptVolumes({ now: NOW, deps: d, budgetSpent, limit: 3 })).toEqual({
      analyzed: 3,
      refreshed: 1,
      deferred: 0,
      busy: 0,
      failed: 0,
    });
    expect(calls.filter(([op]) => op === 'analyze').map(([, id]) => id)).toEqual(['c']);
    expect(calls).toContainEqual(['refresh', 'b']);
    // Each brand due asks (the run's check reads each workspace once).
    expect(budgetSpent.mock.calls).toEqual([['spent'], ['room'], ['spent']]);
  });

  it('does nothing tonight for a workspace whose demand analysis is off or capped, and counts the prompts analyzed', async () => {
    const { deps: d, calls } = deps([
      { id: 'a', org: 'off', total: 5, analyzed: 0 },
      { id: 'b', org: 'capped', total: 4, analyzed: 4, oldest: daysAgo(STALE_DAYS + 1) },
      { id: 'c', org: 'room', total: 3, analyzed: 0 },
    ]);
    const stops = { off: 'off', capped: 'cap' };
    const budgetSpent = vi.fn(async (orgId) => stops[orgId] ?? false);
    const record = vi.fn(async () => {});
    expect(await sweepPromptVolumes({ now: NOW, deps: d, budgetSpent, record })).toMatchObject({
      analyzed: 3,
      refreshed: 0,
    });
    expect(calls.filter(([op]) => op === 'analyze' || op === 'refresh')).toEqual([
      ['analyze', 'c', true, true],
    ]);
    expect(record).toHaveBeenCalledExactlyOnceWith('room', 'demand_analysis', 3);
  });

  it('analyzes as before when the budget has room', async () => {
    const { deps: d, calls } = deps([{ id: 'a', org: 'room', total: 2, analyzed: 0 }]);
    const budgetSpent = vi.fn(async () => false);
    expect(await sweepPromptVolumes({ now: NOW, deps: d, budgetSpent })).toMatchObject({
      analyzed: 2,
    });
    expect(calls).toContainEqual(['analyze', 'a', true, true]);
  });

  it('does nothing without DataForSEO', async () => {
    const { deps: d, calls } = deps([{ id: 'a', total: 3, analyzed: 0 }]);
    d.configured = () => false;
    expect(await sweepPromptVolumes({ now: NOW, deps: d })).toEqual({ skipped: 'off' });
    expect(calls).toEqual([]);
  });

  it('analyzes the new prompts of subscribed brands, only the missing ones', async () => {
    const {
      deps: d,
      calls,
      held,
    } = deps(
      [
        { id: 'new', total: 4, analyzed: 1, oldest: daysAgo(10) },
        { id: 'done', total: 5, analyzed: 5, oldest: daysAgo(10) },
        { id: 'empty', total: 0, analyzed: 0 },
        { id: 'unpaid', org: 'org-2', total: 3, analyzed: 0 },
      ],
      { subscribed: (org) => org === 'org-1' },
    );

    const outcome = await sweepPromptVolumes({ now: NOW, deps: d });

    expect(outcome).toEqual({ analyzed: 3, refreshed: 0, deferred: 0, busy: 0, failed: 0 });
    expect(calls.filter(([op]) => op === 'analyze')).toEqual([['analyze', 'new', true, true]]);
    expect(calls.some(([, id]) => id === 'unpaid' || id === 'empty')).toBe(false);
    expect(held.size).toBe(0);
  });

  it('reads a brand again once its oldest volumes are older than STALE_DAYS, before its new prompts', async () => {
    const { deps: d, calls } = deps([
      { id: 'old', total: 3, analyzed: 2, oldest: daysAgo(STALE_DAYS + 1) },
      { id: 'recent', total: 2, analyzed: 2, oldest: daysAgo(STALE_DAYS - 1) },
    ]);

    const outcome = await sweepPromptVolumes({ now: NOW, deps: d });

    expect(outcome).toMatchObject({ analyzed: 1, refreshed: 1 });
    const old = calls.filter(([, id]) => id === 'old').map(([op]) => op);
    expect(old).toEqual(['oldest', 'refresh', 'analyze', 'release']);
    expect(calls.some(([op, id]) => op === 'refresh' && id === 'recent')).toBe(false);
  });

  it("doesn't ask when a brand with no volumes yet was read", async () => {
    const { deps: d, calls } = deps([{ id: 'fresh', total: 2, analyzed: 0 }]);
    await sweepPromptVolumes({ now: NOW, deps: d });
    expect(calls.some(([op]) => op === 'oldest')).toBe(false);
  });

  it('stays within the nightly limit, the brand with the most new prompts first', async () => {
    const { deps: d, calls } = deps([
      { id: 'small', total: 3, analyzed: 0 },
      { id: 'large', total: 8, analyzed: 0 },
      { id: 'middle', total: 5, analyzed: 0, oldest: daysAgo(STALE_DAYS + 30) },
    ]);
    // 'middle' has volumes; its progress says 0 analyzed only to give it 5 new.
    d.progress = async (id) =>
      ({
        small: { total: 3, analyzed: 0 },
        large: { total: 8, analyzed: 0 },
        middle: { total: 6, analyzed: 1 },
      })[id];

    const outcome = await sweepPromptVolumes({ now: NOW, limit: 10, deps: d });

    // large (8) fits, middle (5) doesn't fit what's left but is still read
    // again, small (3) doesn't fit either.
    expect(calls.filter(([op]) => op === 'analyze').map(([, id]) => id)).toEqual(['large']);
    expect(calls.some(([op, id]) => op === 'refresh' && id === 'middle')).toBe(true);
    expect(outcome).toMatchObject({ analyzed: 8, refreshed: 1, deferred: 2 });
  });

  // 00626 (owner, 2026-12-14): prompts analyzed before their own keywords
  // were are analyzed again, brand by brand, within the same nightly limit.
  it('analyzes again the prompts analyzed before their own keywords, within the limit', async () => {
    const { deps: d, calls } = deps([
      { id: 'old', total: 6, analyzed: 6, outdated: 6, oldest: daysAgo(STALE_DAYS + 5) },
      { id: 'mixed', total: 4, analyzed: 3, outdated: 2, oldest: daysAgo(10) },
      { id: 'big', total: 9, analyzed: 9, outdated: 9, oldest: daysAgo(10) },
      { id: 'done', total: 3, analyzed: 3, outdated: 0, oldest: daysAgo(10) },
    ]);

    const outcome = await sweepPromptVolumes({ now: NOW, limit: 12, deps: d });

    // big (9) first, mixed (1 new + 2 old) fits the 3 left, old (6) waits
    // for another night; a brand with every analysis old isn't read again
    // first, since all of it is analyzed anew.
    expect(calls.filter(([op]) => op === 'analyze')).toEqual([
      ['analyze', 'big', true, true],
      ['analyze', 'mixed', true, true],
    ]);
    expect(calls.some(([op, id]) => op === 'oldest' && id === 'old')).toBe(false);
    expect(calls.some(([op, id]) => op === 'analyze' && id === 'done')).toBe(false);
    expect(outcome).toMatchObject({ analyzed: 12, refreshed: 0, deferred: 1 });
  });

  it('leaves a brand with a run in flight, and releases a brand whose run failed', async () => {
    const {
      deps: d,
      calls,
      held,
    } = deps(
      [
        { id: 'busy', total: 2, analyzed: 0 },
        { id: 'broken', total: 3, analyzed: 0 },
        { id: 'fine', total: 1, analyzed: 0 },
      ],
      { busy: ['busy'], fail: ['broken'] },
    );

    const outcome = await sweepPromptVolumes({ now: NOW, deps: d });

    expect(outcome).toEqual({ analyzed: 1, refreshed: 0, deferred: 0, busy: 1, failed: 1 });
    expect(calls).toContainEqual(['release', 'broken']);
    expect(calls.some(([op, id]) => op === 'analyze' && id === 'busy')).toBe(false);
    expect(held.size).toBe(0);
  });
});
