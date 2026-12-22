/**
 * Weekly tracking (00659, #3639): a prompt can run once a week, on a weekday
 * of its choosing (prompts.weekly_day, 1 = Monday to 7 = Sunday) at its
 * brand's tracking hour, instead of every day. A weekly prompt counts a
 * fifth of a prompt location against the plan. Growth and Enterprise have it
 * (the plan's `weekly_tracking` feature); Ansvisor staff can give it to, or
 * take it from, one account (organizations.weekly_tracking: 'on', 'off' or
 * null for the plan). Where a workspace may not have it, a prompt marked
 * weekly runs and counts as a daily one.
 *
 * Mirrors web/src/lib/weekly-tracking.ts and SQL's weekly_prompt_divisor()
 * and weekly_tracking_allowed() (00659). Pure: no database.
 */

import { getPlan, hasFeature } from '../config/plans.js';

/** A weekly prompt counts 1/WEEKLY_PROMPT_DIVISOR of a prompt location. */
export const WEEKLY_PROMPT_DIVISOR = 5;

/** Monday, the ISO weekday a weekly prompt runs on unless one is chosen. */
export const DEFAULT_WEEKLY_DAY = 1;

/** Whether `value` is an ISO weekday: a whole number from 1 (Monday) to 7 (Sunday). */
export function isWeeklyDay(value) {
  return Number.isInteger(value) && value >= 1 && value <= 7;
}

/**
 * Whether a workspace's weekly prompts run weekly: staff's override when
 * set, else its plan (self-host: always).
 *
 * @param {string | null | undefined} planId organizations.plan
 * @param {unknown} override organizations.weekly_tracking
 */
export function weeklyTrackingAllowed(planId, override) {
  if (override === 'on') return true;
  if (override === 'off') return false;
  return hasFeature(getPlan(planId), 'weekly_tracking');
}

/**
 * Whether a prompt runs weekly: marked weekly, on a workspace that may have it.
 *
 * @param {{ tracking_frequency?: unknown }} prompt
 * @param {boolean} allowed weeklyTrackingAllowed
 */
export function isWeeklyPrompt(prompt, allowed) {
  return allowed === true && prompt?.tracking_frequency === 'weekly';
}
