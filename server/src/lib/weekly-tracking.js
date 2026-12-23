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
 * The scheduler (runPromptsFor): a full run of a brand (the daily run, Run
 * all) asks a weekly prompt only on its weekday in the brand's tracking time
 * zone (UTC for a brand without one, as the nightly batch). A run of chosen
 * prompts (Track now) asks it any day; the one-answer-a-day guard
 * (answered-today.js) still holds.
 *
 * Mirrors web/src/lib/weekly-tracking.ts and SQL's weekly_prompt_divisor()
 * and weekly_tracking_allowed() (00659). Pure: no database.
 */

import { getPlan, hasFeature } from '../config/plans.js';
import { localClock } from './tracking-schedule.js';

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

/**
 * The ISO weekday (1 = Monday to 7 = Sunday) an instant falls on in `zone`,
 * or in UTC without one.
 *
 * @param {Date | number | string} at
 * @param {string | null} zone the brand's tracking zone (trackingZoneOf), null for UTC
 */
export function isoWeekdayIn(at, zone) {
  const day = zone ? localClock(at, zone).day : new Date(at).toISOString().slice(0, 10);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/**
 * Whether a weekly prompt's day is the day `now` is in, in its brand's zone.
 *
 * @param {{ weekly_day?: unknown }} prompt
 * @param {string | null} zone
 * @param {Date | number} now
 */
export function weeklyDayIsToday(prompt, zone, now) {
  const day = isWeeklyDay(prompt?.weekly_day) ? prompt.weekly_day : DEFAULT_WEEKLY_DAY;
  return isoWeekdayIn(now, zone) === day;
}

/**
 * The prompts a run asks: a full run leaves out the weekly prompts whose day
 * isn't today; a run of chosen prompts (Track now) asks every one of them.
 *
 * @template {{ tracking_frequency?: unknown, weekly_day?: unknown }} P
 * @param {P[]} prompts the brand's active prompts the run read
 * @param {{ fullRun: boolean, allowed: boolean, zone: string | null, now: Date | number }} opts
 *   `allowed`: weeklyTrackingAllowed for the brand's workspace
 * @returns {P[]}
 */
export function runPromptsFor(prompts, { fullRun, allowed, zone, now }) {
  if (!fullRun) return prompts;
  return prompts.filter(
    (prompt) => !isWeeklyPrompt(prompt, allowed) || weeklyDayIsToday(prompt, zone, now),
  );
}
