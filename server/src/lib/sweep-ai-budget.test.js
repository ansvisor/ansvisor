import { describe, expect, it, vi } from 'vitest';

/**
 * A scheduled AI job's budget check (scale plan PR 7): each workspace read
 * once per run, its skip logged once, a failed read counted as used up.
 */

vi.mock('./plan-guard.js', () => ({ aiBudgetSpent: vi.fn() }));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

const { sweepBudgetCheck } = await import('./sweep-ai-budget.js');

const fakeLog = () => ({ info: vi.fn(), error: vi.fn() });

describe('sweepBudgetCheck', () => {
  it('reads each workspace once a run, and logs its skip once', async () => {
    const spentOf = vi.fn(async (orgId) => orgId === 'spent');
    const log = fakeLog();
    const budgetSpent = sweepBudgetCheck('[test]', { spentOf, log });

    expect(await budgetSpent('spent')).toBe(true);
    expect(await budgetSpent('spent')).toBe(true);
    expect(await budgetSpent('room')).toBe(false);
    expect(await budgetSpent('room')).toBe(false);

    expect(spentOf.mock.calls).toEqual([['spent'], ['room']]);
    expect(log.info).toHaveBeenCalledExactlyOnceWith(
      { orgId: 'spent' },
      '[test] AI budget used up: workspace skipped',
    );
  });

  it('counts a read that fails as used up, logged', async () => {
    const err = new Error('database down');
    const log = fakeLog();
    const budgetSpent = sweepBudgetCheck('[test]', {
      spentOf: async () => {
        throw err;
      },
      log,
    });
    expect(await budgetSpent('o1')).toBe(true);
    expect(log.error).toHaveBeenCalledExactlyOnceWith(
      { err, orgId: 'o1' },
      '[test] AI budget not read: workspace skipped',
    );
  });

  it('reads again in the next run', async () => {
    const spentOf = vi.fn(async () => false);
    await sweepBudgetCheck('[test]', { spentOf, log: fakeLog() })('o1');
    await sweepBudgetCheck('[test]', { spentOf, log: fakeLog() })('o1');
    expect(spentOf).toHaveBeenCalledTimes(2);
  });
});
