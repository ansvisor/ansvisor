import { automationJobBlocked } from './automation-jobs.js';
import { aiBudgetSpent } from './plan-guard.js';
import { logger } from './logger.js';

/**
 * One run of a scheduled job's check of each workspace, before the job
 * works for it:
 * - its automatic job setting (scale plan PR 6, automation-jobs.js), when
 *   the run names `job`: a job staff turned off for the workspace returns
 *   'off', one whose monthly cap is reached returns 'cap';
 * - its AI budget (scale plan PR 7), unless `budget` is false (a job that
 *   asks no model): the nightly sweeps make model calls per brand, and a
 *   workspace whose budget is used up is skipped (true), as a person's own
 *   call would be refused. Self-hosted (an unlimited budget) reads nothing
 *   and is never skipped for it.
 * Each workspace is read once per run, however many of its brands or items
 * the run goes through, and its skip is logged once. A read that fails
 * counts as a skip (true): the workspace waits for the next run, never
 * spends unchecked. A workspace that may go on gives false.
 *
 * Make one per run: `const skip = sweepBudgetCheck('[brand-facts]', { job: 'brand_facts' })`,
 * then `if (await skip(orgId)) continue;`.
 *
 * @param {string} prefix the sweep's log prefix, e.g. '[volumes]'
 * @param {{ job?: string, budget?: boolean }} [options]
 * @returns {(orgId: string) => Promise<false | true | 'off' | 'cap'>}
 */
export function sweepBudgetCheck(
  prefix,
  {
    job = null,
    budget = true,
    spentOf = aiBudgetSpent,
    blockedOf = automationJobBlocked,
    log = logger,
  } = {},
) {
  const seen = new Map();
  const check = async (orgId) => {
    if (job) {
      const blocked = await blockedOf(orgId, job);
      if (blocked === 'off') {
        log.info({ orgId, job }, `${prefix} turned off for this workspace: skipped`);
        return 'off';
      }
      if (blocked === 'cap') {
        log.info({ orgId, job }, `${prefix} monthly cap reached: workspace skipped`);
        return 'cap';
      }
    }
    if (!budget) return false;
    const spent = await spentOf(orgId);
    if (spent) log.info({ orgId }, `${prefix} AI budget used up: workspace skipped`);
    return spent;
  };
  return (orgId) => {
    if (!seen.has(orgId)) {
      seen.set(
        orgId,
        check(orgId).catch((err) => {
          log.error({ err, orgId }, `${prefix} AI budget not read: workspace skipped`);
          return true;
        }),
      );
    }
    return seen.get(orgId);
  };
}
