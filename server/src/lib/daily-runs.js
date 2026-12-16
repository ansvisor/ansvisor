/**
 * Runs per day (00638): on the cloud, a prompt can be asked up to four times
 * a day on each engine and location, where Ansvisor staff allowed its
 * workspace more runs (organizations.max_daily_runs, Growth and Enterprise
 * only). A prompt's runs are spread over the day at fixed hours of its
 * brand's tracking time zone, from the daily run's 03:00 (02:00 UTC for a
 * brand without one, as the nightly batch):
 *
 *   2 runs: 03:00, 15:00   3 runs: 03:00, 11:00, 19:00
 *   4 runs: 03:00, 09:00, 15:00, 21:00
 *
 * "One answer a day" (answered-today.js) becomes "as many answers as the
 * runs due so far": a run asks a prompt × engine × location only while its
 * answers today (a UTC day, as Visibility counts) are fewer than the prompt's
 * run hours that have come today. So whatever starts a run (the daily run,
 * an hourly extra run, Track now, a retry), a prompt never gets more answers
 * a day than its runs, and a run that comes late tops it up by one.
 *
 * A run hour in the three UTC hours before midnight (QUIET_UTC_HOURS) moves
 * to 20:00 UTC, so a run never splits its answers over two UTC days.
 *
 * Pure functions of a prompt, a zone and an instant: no database.
 */

import { QUIET_UTC_HOURS, localClock, trackingZoneOf } from './tracking-schedule.js';

/** The most runs a day a prompt can have. */
export const MAX_DAILY_RUNS = 4;

/** The plans whose workspaces staff can give more runs a day. */
const DAILY_RUNS_PLANS = new Set(['growth', 'enterprise']);

/** A zoned brand's first run of the day, its local hour (the daily run's). */
const ZONED_FIRST_HOUR = 3;
/** A brand without a zone: the nightly batch's UTC hour. */
const UTC_FIRST_HOUR = 2;
/** Where a run hour in QUIET_UTC_HOURS moves to. */
const LAST_SAFE_UTC_HOUR = 20;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Whether `value` is a number of runs a day: a whole number from 1 to MAX_DAILY_RUNS. */
export function isDailyRuns(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_DAILY_RUNS;
}

/**
 * The most runs a day a workspace's prompts may have now: what staff
 * allowed, on a plan that has the feature, else 1. A workspace moved to
 * Starter keeps its prompts' settings stored, but runs them once a day.
 *
 * @param {string | null | undefined} planId the workspace's plan (organizations.plan)
 * @param {unknown} allowance organizations.max_daily_runs
 */
export function effectiveMaxDailyRuns(planId, allowance) {
  return DAILY_RUNS_PLANS.has(planId) && isDailyRuns(allowance) ? allowance : 1;
}

/**
 * The runs a day a prompt is asked: its own (prompts.daily_runs), never more
 * than its workspace may have.
 *
 * @param {{ daily_runs?: unknown }} prompt
 * @param {number} maxRuns effectiveMaxDailyRuns
 */
export function promptRuns(prompt, maxRuns) {
  const own = isDailyRuns(prompt?.daily_runs) ? prompt.daily_runs : 1;
  return Math.min(own, isDailyRuns(maxRuns) ? maxRuns : 1);
}

/**
 * The instants a prompt on `runs` runs a day is asked in the UTC day `now`
 * is in, each on the hour, earliest first. One for a prompt on one run (the
 * day's first run hour); the daily run itself may come later in its window.
 *
 * @param {number} runs 1 to MAX_DAILY_RUNS
 * @param {string | null} zone the brand's tracking zone (trackingZoneOf), null for UTC
 * @param {Date | number} now
 * @returns {Date[]}
 */
export function runHoursToday(runs, zone, now) {
  const count = isDailyRuns(runs) ? runs : 1;
  const step = 24 / count;
  const first = zone ? ZONED_FIRST_HOUR : UTC_FIRST_HOUR;
  const dayStart = Math.floor(new Date(now).getTime() / DAY_MS) * DAY_MS;
  const hours = new Set();
  // Each local hour once: where summer time ends, an hour comes twice.
  const seen = new Set();
  for (let t = dayStart; t < dayStart + DAY_MS; t += HOUR_MS) {
    const { day, hour } = zone ? localClock(t, zone) : { day: '', hour: new Date(t).getUTCHours() };
    if ((((hour - first) % step) + step) % step !== 0) continue;
    if (seen.has(`${day} ${hour}`)) continue;
    seen.add(`${day} ${hour}`);
    const utcHour = new Date(t).getUTCHours();
    hours.add(QUIET_UTC_HOURS.has(utcHour) ? dayStart + LAST_SAFE_UTC_HOUR * HOUR_MS : t);
  }
  return [...hours].sort((a, b) => a - b).map((t) => new Date(t));
}

/**
 * How many answers a prompt × engine × location should have by `now` today
 * (UTC): its run hours that have come, and at least one, so a run before the
 * day's first run hour (Track now at 01:00) still asks a prompt not yet
 * answered today, as before. Never more than its runs.
 *
 * @param {number} runs promptRuns
 * @param {string | null} zone
 * @param {Date | number} now
 */
export function runsDueNow(runs, zone, now) {
  if (!isDailyRuns(runs) || runs === 1) return 1;
  const at = new Date(now).getTime();
  const come = runHoursToday(runs, zone, now).filter((hour) => hour.getTime() <= at).length;
  return Math.min(runs, Math.max(1, come));
}

/**
 * Whether one of a prompt's run hours today starts in the hour `now` is in:
 * the hourly scheduler (extra-runs.js) asks its prompts then.
 *
 * @param {number} runs promptRuns, 2 or more
 * @param {string | null} zone
 * @param {Date | number} now
 */
export function isRunHour(runs, zone, now) {
  const hour = Math.floor(new Date(now).getTime() / HOUR_MS) * HOUR_MS;
  return runHoursToday(runs, zone, now).some((at) => at.getTime() === hour);
}

/** The zone a brand's run hours follow (null: UTC), as its daily run's. */
export function runZoneOf(brand) {
  return trackingZoneOf(brand);
}
