import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A trial given by hand: its rights count from its start and never renew, its
 * AI budget may be under Enterprise's floor, and AI works on so many contents.
 */

const db = vi.hoisted(() => ({ org: null, usage: [], filters: [] }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const query = {
        select: () => query,
        eq: (...args) => (db.filters.push([table, ...args]), query),
        not: () => query,
        is: () => query,
        gte: (...args) => (db.filters.push([table, ...args]), query),
        limit: async () => ({ data: db.usage, error: null }),
        single: async () => ({ data: db.org, error: null }),
        maybeSingle: async () => ({ data: db.org, error: null }),
        then: (resolve) => resolve({ data: [], error: null }),
      };
      return query;
    },
  },
}));

const { accountTrialOf } = await import('./account-trial.js');
const { applyPlanOverrides, enforceTrialContents, quotaPeriodStart } =
  await import('./plan-guard.js');

const SINCE = '2026-11-05T09:00:00.000Z';
const trial = { since: SINCE, addedPrompts: 50, contents: 2, chatQuestions: 20 };

beforeEach(() => {
  vi.stubEnv('IS_CLOUD', 'true');
  db.org = {
    plan: 'enterprise',
    subscription_status: 'active',
    subscription_ends_at: null,
    plan_overrides: { trial, improveMonthlyBudgetUsd: 5 },
  };
  db.usage = [];
  db.filters = [];
});
afterEach(() => vi.unstubAllEnvs());

describe('accountTrialOf', () => {
  it('reads a trial, and nothing of another shape', () => {
    expect(accountTrialOf({ trial })).toEqual(trial);
    expect(accountTrialOf({ trial: { ...trial, since: 'soon' } })).toBeNull();
    expect(accountTrialOf({ trial: { ...trial, contents: '2' } })).toBeNull();
    expect(accountTrialOf({})).toBeNull();
    expect(accountTrialOf(null)).toBeNull();
  });
});

describe('the count', () => {
  it('starts with the trial and never renews', async () => {
    const start = await quotaPeriodStart('org-1', new Date('2027-01-20T00:00:00Z'));
    expect(start.toISOString()).toBe(SINCE);
  });

  it('is the month’s for any other workspace', async () => {
    db.org.plan_overrides = null;
    const start = await quotaPeriodStart('org-1', new Date('2027-01-20T00:00:00Z'));
    expect(start.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('the AI budget', () => {
  const plan = { id: 'enterprise', limits: { improveMonthlyBudgetUsd: 50 } };
  const budget = (plan_overrides) =>
    applyPlanOverrides(plan, { plan: 'enterprise', plan_overrides }).limits.improveMonthlyBudgetUsd;

  it('may be under the plan’s in a trial only', () => {
    expect(budget({ trial, improveMonthlyBudgetUsd: 5 })).toBe(5);
    expect(budget({ improveMonthlyBudgetUsd: 5 })).toBe(50);
    expect(budget({ trial })).toBe(50);
  });
});

describe('enforceTrialContents', () => {
  const used = (...ids) => ids.map((content_draft_id) => ({ content_draft_id }));

  it('takes a new content while one is left', async () => {
    db.usage = used('d1', 'd1');
    await expect(enforceTrialContents('org-1', 'd2')).resolves.toBeUndefined();
    expect(db.filters).toContainEqual(['prompt_improve_usage', 'organization_id', 'org-1']);
    expect(db.filters).toContainEqual(['prompt_improve_usage', 'used_at', SINCE]);
  });

  it('refuses one past the right, and lets the ones it worked on go on', async () => {
    db.usage = used('d1', 'd2');
    await expect(enforceTrialContents('org-1', 'd3')).rejects.toMatchObject({
      statusCode: 403,
      code: 'trial_right',
    });
    await expect(enforceTrialContents('org-1', 'd1')).resolves.toBeUndefined();
  });

  it('counts nothing on any other workspace', async () => {
    db.org.plan_overrides = null;
    db.usage = used('d1', 'd2', 'd3');
    await expect(enforceTrialContents('org-1', 'd4')).resolves.toBeUndefined();
  });
});
