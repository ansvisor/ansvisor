import { hasFeature, type Plan } from '@/config/plans';

/**
 * Weekly tracking (00659, #3639): a prompt can run once a week, on a weekday
 * of its choosing at its brand's tracking hour, instead of every day. A
 * weekly prompt counts a fifth of a prompt location against the plan, so
 * the same plan covers many more prompts. Growth and Enterprise have it
 * (the plan's `weekly_tracking` feature); Ansvisor staff can give it to, or
 * take it from, one account (organizations.weekly_tracking). Weekly and runs
 * a day (00638) don't combine: a weekly prompt runs once on its day. Plain
 * module: the limits, the prompt screens and the staff page read it.
 */

/**
 * A weekly prompt counts 1/WEEKLY_PROMPT_DIVISOR of a prompt location. The
 * one value: SQL's weekly_prompt_divisor() and the server's
 * WEEKLY_PROMPT_DIVISOR are the same (their tests read the migration).
 */
export const WEEKLY_PROMPT_DIVISOR = 5;

export const TRACKING_FREQUENCIES = ['daily', 'weekly'] as const;
export type TrackingFrequency = (typeof TRACKING_FREQUENCIES)[number];

/** Monday, the ISO weekday a weekly prompt runs on unless one is chosen. */
export const DEFAULT_WEEKLY_DAY = 1;

/** Staff's override (organizations.weekly_tracking): null follows the plan. */
export type WeeklyTrackingOverride = 'on' | 'off' | null;

export function isTrackingFrequency(value: unknown): value is TrackingFrequency {
  return value === 'daily' || value === 'weekly';
}

/** Whether a value is an ISO weekday: a whole number from 1 (Monday) to 7 (Sunday). */
export function isWeeklyDay(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 7;
}

/** A stored override as one: anything but 'on' or 'off' follows the plan. */
export function toWeeklyTrackingOverride(value: unknown): WeeklyTrackingOverride {
  return value === 'on' || value === 'off' ? value : null;
}

/**
 * Whether a workspace's weekly prompts run weekly: staff's override when
 * set, else its plan. Where they don't, a prompt marked weekly runs and
 * counts as a daily one (its setting is kept). Mirrors SQL's
 * weekly_tracking_allowed (00659).
 */
export function weeklyTrackingAllowed(plan: Plan, override: unknown): boolean {
  const own = toWeeklyTrackingOverride(override);
  if (own !== null) return own === 'on';
  return hasFeature(plan, 'weekly_tracking');
}

/**
 * Prompt locations a brand's active prompts take on the plan: daily ones'
 * locations (times their runs) plus a fifth of weekly ones', rounded up.
 * Mirrors org_prompt_location_usage (00659), which rounds per brand.
 */
export function weightedLocations(dailyLocations: number, weeklyLocations: number): number {
  return (
    Math.max(0, dailyLocations) + Math.ceil(Math.max(0, weeklyLocations) / WEEKLY_PROMPT_DIVISOR)
  );
}

/**
 * A date on an ISO weekday, for naming the day in the person's language
 * (format it with timeZone 'UTC'): 2026-12-21 was a Monday.
 */
export function weeklyDayDate(day: number | null | undefined): Date {
  return new Date(Date.UTC(2026, 11, 20 + (isWeeklyDay(day) ? day : DEFAULT_WEEKLY_DAY)));
}
