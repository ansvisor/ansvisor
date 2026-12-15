import { aiBudgetSpent } from './plan-guard.js';
import { logger } from './logger.js';

/**
 * One run of a scheduled AI job's check of each workspace's AI budget
 * (scale plan PR 7): the nightly sweeps make model calls per brand, and a
 * workspace whose budget is used up is skipped, as a person's own call
 * would be refused. Each workspace is read once per run, however many of
 * its brands or items the run goes through, and its skip is logged once.
 * A read that fails counts as used up: the workspace waits for the next
 * run, never spends unchecked. Self-hosted (an unlimited budget) reads
 * nothing and is never skipped.
 *
 * Make one per run: `const budgetSpent = sweepBudgetCheck('[brand-facts]')`,
 * then `if (await budgetSpent(orgId)) continue;`.
 *
 * @param {string} job the sweep's log prefix, e.g. '[volumes]'
 * @returns {(orgId: string) => Promise<boolean>}
 */
export function sweepBudgetCheck(job, { spentOf = aiBudgetSpent, log = logger } = {}) {
  const seen = new Map();
  return (orgId) => {
    if (!seen.has(orgId)) {
      seen.set(
        orgId,
        spentOf(orgId).then(
          (spent) => {
            if (spent) log.info({ orgId }, `${job} AI budget used up: workspace skipped`);
            return spent;
          },
          (err) => {
            log.error({ err, orgId }, `${job} AI budget not read: workspace skipped`);
            return true;
          },
        ),
      );
    }
    return seen.get(orgId);
  };
}
