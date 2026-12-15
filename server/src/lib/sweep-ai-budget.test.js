import { describe, expect, it, vi } from 'vitest';

/**
 * A scheduled AI job's budget check (scale plan PR 7): each workspace read
 * once per run, its skip logged once, a failed read counted as used up.
 */

// The workspace's automatic job settings (automation-jobs.js, scale plan PR 6): every job on, nothing counted.
vi.mock('./automation-jobs.js', () => ({
  automationJobBlocked: async () => null,
  recordJobUnits: async () => {},
}));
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

  it("checks a run's job setting first: off or capped skips without reading the budget", async () => {
    const blockedOf = vi.fn(async (orgId) => ({ off: 'off', capped: 'cap' })[orgId] ?? null);
    const spentOf = vi.fn(async () => false);
    const log = fakeLog();
    const skip = sweepBudgetCheck('[test]', { job: 'brand_facts', blockedOf, spentOf, log });

    expect(await skip('off')).toBe('off');
    expect(await skip('capped')).toBe('cap');
    expect(await skip('open')).toBe(false);
    expect(await skip('off')).toBe('off');

    expect(blockedOf.mock.calls).toEqual([
      ['off', 'brand_facts'],
      ['capped', 'brand_facts'],
      ['open', 'brand_facts'],
    ]);
    expect(spentOf.mock.calls).toEqual([['open']]);
    expect(log.info).toHaveBeenCalledWith(
      { orgId: 'off', job: 'brand_facts' },
      '[test] turned off for this workspace: skipped',
    );
    expect(log.info).toHaveBeenCalledWith(
      { orgId: 'capped', job: 'brand_facts' },
      '[test] monthly cap reached: workspace skipped',
    );
  });

  it('reads no budget for a job that asks no model, and skips when its setting cannot be read', async () => {
    const spentOf = vi.fn(async () => true);
    const open = sweepBudgetCheck('[test]', {
      job: 'competitor_timeline',
      budget: false,
      blockedOf: async () => null,
      spentOf,
      log: fakeLog(),
    });
    expect(await open('o1')).toBe(false);
    expect(spentOf).not.toHaveBeenCalled();

    const broken = sweepBudgetCheck('[test]', {
      job: 'competitor_timeline',
      budget: false,
      blockedOf: async () => {
        throw new Error('database down');
      },
      log: fakeLog(),
    });
    expect(await broken('o1')).toBe(true);
  });
});
