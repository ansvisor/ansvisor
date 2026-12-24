import { beforeEach, describe, expect, it, vi } from 'vitest';

const refreshBrandSuggestions = vi.fn();
const quotaPeriodStart = vi.fn();
let db;

vi.mock('./prompt-suggestion-refresh.js', () => ({
  LIST_FULL: 'list_full',
  refreshBrandSuggestions,
}));
vi.mock('./plan-guard.js', () => ({ quotaPeriodStart }));

/** A chain that records its filters and resolves to the table's canned read. */
function query(table) {
  const q = { table, filters: [] };
  const chain = {
    select: (_cols, opts) => ((q.head = !!opts?.head), chain),
    eq: (col, val) => (q.filters.push(['eq', col, val]), chain),
    neq: (col, val) => (q.filters.push(['neq', col, val]), chain),
    gt: (col, val) => (q.filters.push(['gt', col, val]), chain),
    order: () => chain,
    limit: () => chain,
    then: (resolve, reject) => Promise.resolve(db.read(q)).then(resolve, reject),
  };
  return chain;
}

vi.mock('../config/supabase.js', () => ({ default: { from: (t) => query(t) } }));

const {
  AUTO_SUGGEST_EVERY_DAYS,
  autoSuggestPrompts,
  everyNeedCovered,
  firstSuggestPrompts,
  renewalDue,
  suggestionsDue,
} = await import('./auto-prompt-suggestions.js');

const NOW = Date.parse('2026-11-21T03:00:00Z');
const DAY = 86_400_000;
const covered = { generated: 0, merged: 0, scope: { needs: 4, covered: 3, noAnswers: 1 } };
const plan = { limits: { features: ['content_optimization', 'prompt_suggestions'] } };
const log = { info: vi.fn(), error: vi.fn(), warn: vi.fn() };

beforeEach(() => {
  refreshBrandSuggestions.mockReset().mockResolvedValue([{ id: 's1' }, { id: 's2' }]);
  // The billing period began before the last list: no renewal unless a test says so.
  quotaPeriodStart.mockReset().mockResolvedValue(new Date(NOW - 20 * DAY));
  log.error.mockReset();
  db = {
    topics: [{ id: 't1' }],
    waiting: 0,
    // Lists the brand ever had, decided or not (firstSuggestPrompts).
    ever: 0,
    last: new Date(NOW - 8 * DAY).toISOString(),
    error: null,
    read(q) {
      if (this.error) return { data: null, error: this.error };
      if (q.table === 'topics') return { data: this.topics, error: null };
      if (q.head) {
        const waitingOnly = q.filters.some(([, col]) => col === 'status');
        return { count: waitingOnly ? this.waiting : this.ever, error: null };
      }
      return { data: this.last ? [{ generated_at: this.last }] : [], error: null };
    },
  };
});

describe('everyNeedCovered', () => {
  it('holds when no need with answers is left without an opportunity', () => {
    expect(everyNeedCovered(covered)).toBe(true);
  });

  it("doesn't when the run wrote some, hit the limit, had needs left or none at all", () => {
    expect(everyNeedCovered({ ...covered, generated: 1 })).toBe(false);
    expect(everyNeedCovered({ ...covered, limited: true })).toBe(false);
    expect(everyNeedCovered({ ...covered, scope: { needs: 4, covered: 2, noAnswers: 1 } })).toBe(
      false,
    );
    expect(everyNeedCovered({ generated: 0, merged: 0 })).toBe(false);
    expect(everyNeedCovered({ ...covered, scope: { needs: 0, covered: 0, noAnswers: 0 } })).toBe(
      false,
    );
    expect(everyNeedCovered(null)).toBe(false);
  });
});

describe('suggestionsDue', () => {
  it(`is due with nothing waiting and the last batch ${AUTO_SUGGEST_EVERY_DAYS} days old or more`, () => {
    const at = (days) => new Date(NOW - days * DAY).toISOString();
    expect(suggestionsDue({ waiting: 0, lastGeneratedAt: null, now: NOW })).toBe(true);
    expect(suggestionsDue({ waiting: 0, lastGeneratedAt: at(7), now: NOW })).toBe(true);
    expect(suggestionsDue({ waiting: 0, lastGeneratedAt: at(6), now: NOW })).toBe(false);
    expect(suggestionsDue({ waiting: 2, lastGeneratedAt: at(30), now: NOW })).toBe(false);
  });
});

describe('renewalDue', () => {
  const periodStart = new Date(NOW - 3 * DAY);
  it('is due for a brand that never had a list, or whose last came before the period began', () => {
    expect(renewalDue({ lastGeneratedAt: null, periodStart })).toBe(true);
    expect(
      renewalDue({ lastGeneratedAt: new Date(NOW - 4 * DAY).toISOString(), periodStart }),
    ).toBe(true);
    expect(
      renewalDue({ lastGeneratedAt: new Date(NOW - 2 * DAY).toISOString(), periodStart }),
    ).toBe(false);
  });
});

describe('autoSuggestPrompts', () => {
  const run = (over = {}) =>
    autoSuggestPrompts('b1', { orgId: 'o1', plan, result: covered, log, now: NOW, ...over });

  it('refreshes the suggestions once every need is covered', async () => {
    await expect(run()).resolves.toEqual({ refreshed: true, count: 2, reason: 'covered' });
    expect(refreshBrandSuggestions).toHaveBeenCalledExactlyOnceWith('b1', {
      orgId: 'o1',
      log,
      plan,
      stage: 'balanced',
      append: true,
    });
  });

  it('writes nothing on a full list', async () => {
    refreshBrandSuggestions.mockRejectedValue(
      Object.assign(new Error('full'), { code: 'list_full' }),
    );
    await expect(run()).resolves.toEqual({ refreshed: false });
    expect(log.error).not.toHaveBeenCalled();
  });

  it('writes a full list when the plan renewed since the last one, open needs or waiting ones aside', async () => {
    quotaPeriodStart.mockResolvedValue(new Date(NOW - 2 * DAY));
    db.waiting = 40;
    await expect(run({ result: { ...covered, generated: 3 } })).resolves.toEqual({
      refreshed: true,
      count: 2,
      reason: 'renewal',
    });
    expect(quotaPeriodStart).toHaveBeenCalledWith('o1', new Date(NOW));
  });

  it('writes the first list on the night after a brand gets its first topic', async () => {
    db.last = null;
    db.waiting = 0;
    await expect(run({ result: null })).resolves.toEqual({
      refreshed: true,
      count: 2,
      reason: 'renewal',
    });
  });

  it('leaves them alone while needs are open, or without the feature', async () => {
    await expect(run({ result: { ...covered, generated: 2 } })).resolves.toEqual({
      refreshed: false,
    });
    await expect(
      run({ plan: { limits: { features: ['content_optimization'] } } }),
    ).resolves.toEqual({ refreshed: false });
    expect(refreshBrandSuggestions).not.toHaveBeenCalled();
  });

  it('never replaces suggestions still waiting, nor refreshes within the week or without a topic', async () => {
    db.waiting = 3;
    await run();
    db.waiting = 0;
    db.last = new Date(NOW - 2 * DAY).toISOString();
    await run();
    db.topics = [];
    db.last = null;
    await run();
    expect(refreshBrandSuggestions).not.toHaveBeenCalled();
  });

  it('logs a failure instead of throwing', async () => {
    refreshBrandSuggestions.mockRejectedValue(new Error('model down'));
    await expect(run()).resolves.toEqual({ refreshed: false });
    db.error = new Error('read failed');
    await expect(run()).resolves.toEqual({ refreshed: false });
    expect(log.error).toHaveBeenCalledTimes(2);
  });
});

describe('firstSuggestPrompts', () => {
  const first = (over = {}) => firstSuggestPrompts('b1', { orgId: 'o1', plan, log, ...over });

  it('writes the first list for a brand that never had one', async () => {
    await expect(first()).resolves.toEqual({ refreshed: true, count: 2, reason: 'first' });
    expect(refreshBrandSuggestions).toHaveBeenCalledExactlyOnceWith('b1', {
      orgId: 'o1',
      log,
      plan,
      stage: 'balanced',
    });
  });

  it('leaves a brand that had a list, decided or not, or has no topic, or a plan without them', async () => {
    db.ever = 5;
    await first();
    db.ever = 0;
    db.topics = [];
    await first();
    db.topics = [{ id: 't1' }];
    await first({ plan: { limits: { features: ['content_optimization'] } } });
    expect(refreshBrandSuggestions).not.toHaveBeenCalled();
  });

  it('starts no cost for a workspace without an active subscription (read-only)', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    try {
      await expect(first({ subscriptionStatus: 'canceled' })).resolves.toEqual({
        refreshed: false,
      });
      expect(refreshBrandSuggestions).not.toHaveBeenCalled();
      await expect(first({ subscriptionStatus: 'trialing' })).resolves.toMatchObject({
        refreshed: true,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('writes it once when two runs finish together', async () => {
    let finish;
    refreshBrandSuggestions.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const one = first();
    await expect(first()).resolves.toEqual({ refreshed: false });
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    finish([{ id: 's1' }]);
    await expect(one).resolves.toEqual({ refreshed: true, count: 1, reason: 'first' });
    expect(refreshBrandSuggestions).toHaveBeenCalledTimes(1);
  });

  it('logs a failure instead of throwing', async () => {
    refreshBrandSuggestions.mockRejectedValue(new Error('model down'));
    await expect(first()).resolves.toEqual({ refreshed: false });
    db.error = new Error('read failed');
    await expect(first()).resolves.toEqual({ refreshed: false });
    expect(log.error).toHaveBeenCalledTimes(2);
  });
});
