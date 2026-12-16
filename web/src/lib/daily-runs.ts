import type { PlanId } from '@/config/plans';

/**
 * Runs per day (00638): a prompt can be asked up to four times a day on
 * each engine and location, for a steadier reading of answers that change
 * from run to run. It is off (1) unless Ansvisor staff raise the account's
 * allowance (organizations.max_daily_runs) on the staff Accounts page, for a
 * Growth or Enterprise account that asked. Each run counts against the plan
 * like one more prompt location. Plain module: the staff page, its action
 * and the prompt screens read it.
 */

/** The most runs a day a prompt can have. */
export const MAX_DAILY_RUNS = 4;

/** The allowances staff can give an account; 1 is off. */
export const DAILY_RUNS_CHOICES = [2, 3, 4] as const;

/** The plans staff can give more runs to. */
const DAILY_RUNS_PLANS: ReadonlySet<PlanId> = new Set(['growth', 'enterprise']);

/** Whether staff can give an account on this plan more than one run a day. */
export function dailyRunsAllowedOn(planId: PlanId): boolean {
  return DAILY_RUNS_PLANS.has(planId);
}

/** Whether a value is a number of runs a day: a whole number from 1 to MAX_DAILY_RUNS. */
export function isDailyRuns(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_DAILY_RUNS
  );
}

/**
 * The runs a day an account's prompts may have now: its allowance on a plan
 * that has the feature, else 1 (a Growth account moved to Starter keeps its
 * prompts' settings stored, but runs once a day).
 */
export function effectiveMaxDailyRuns(planId: PlanId, allowance: unknown): number {
  return dailyRunsAllowedOn(planId) && isDailyRuns(allowance) ? allowance : 1;
}

/**
 * The prompt locations a prompt's extra runs add (each run past the first
 * counts its locations once more): 0 on one run a day.
 */
export function extraRunLocations(locations: number, dailyRuns: number): number {
  return Math.max(0, locations) * Math.max(0, dailyRuns - 1);
}
