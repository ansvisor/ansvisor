/**
 * When a brand's daily tracking runs (00627). A brand with a time zone
 * (brands.tracking_time_zone, Settings › Brands › a brand) runs at about
 * 03:00 there, so its customer has fresh answers by their morning and brands
 * in different parts of the world don't all queue at once. A brand without
 * one stays in the 02:00 UTC batch with the day's sweeps (server.js
 * runDailyTracking), as before.
 *
 * The hourly scheduler (local-tracking.js) starts a brand when:
 *   1. its local hour is in the window, 03:00 to 08:59 (LOCAL_HOUR,
 *      WINDOW_HOURS): not "exactly 03:00", so a day whose 03:00 never comes
 *      (where summer time starts at 03:00, as in Athens or Kyiv) runs at
 *      04:00, and a missed hour (a deploy, a restart) is caught the next;
 *   2. the UTC hour isn't one of the three before UTC midnight
 *      (QUIET_UTC_HOURS): Visibility and "one answer a day"
 *      (answered-today.js) count UTC days, and a run that starts at 23:00 UTC
 *      and outlasts the hour would split its answers over two of them. The
 *      zones whose 03:00 falls there (UTC+4 to UTC+6:30, such as Dubai or
 *      Kolkata) start at 00:00 UTC instead, 04:00 to 06:30 their time;
 *   3. it hasn't run yet on its local day: its last start
 *      (brands.daily_tracking_at), read in its zone now, is an earlier date.
 *      So an hour that comes twice (where summer time ends) runs it once, and
 *      a changed zone neither skips a day nor runs one twice.
 *
 * Pure functions of a zone and an instant: no database, no clock of its own.
 */

/** A zoned brand's daily run starts at about this local hour. */
export const LOCAL_HOUR = 3;
/** ...and is caught up within this many hours of it: until 08:59 local. */
export const WINDOW_HOURS = 6;
/** UTC hours a daily run never starts in: the three before UTC midnight. */
export const QUIET_UTC_HOURS = new Set([21, 22, 23]);

const HOUR_MS = 3_600_000;

/** zone → its wall-clock format (null for a zone this runtime doesn't know). */
const clocks = new Map();

function clockFormat(zone) {
  if (typeof zone !== 'string' || zone.length === 0 || zone.length > 64) return null;
  if (clocks.has(zone)) return clocks.get(zone);
  let format = null;
  try {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
    });
  } catch {
    format = null;
  }
  clocks.set(zone, format);
  return format;
}

/**
 * The zone a brand's daily run follows: its tracking_time_zone when it is
 * one this runtime knows, else null (the 02:00 UTC batch). The database
 * checks the name against its own list (00627); one the two lists disagree
 * on runs in the batch rather than not at all.
 *
 * @param {{ tracking_time_zone?: string | null }} brand
 * @returns {string | null}
 */
export function trackingZoneOf(brand) {
  const zone = brand?.tracking_time_zone ?? null;
  return clockFormat(zone) ? zone : null;
}

/**
 * The calendar day (YYYY-MM-DD) and hour an instant reads in `zone`.
 *
 * @param {Date | number | string} at
 * @param {string} zone a zone this runtime knows
 * @returns {{ day: string, hour: number }}
 */
export function localClock(at, zone) {
  const fields = {};
  for (const part of clockFormat(zone).formatToParts(new Date(at))) {
    if (part.type !== 'literal') fields[part.type] = part.value;
  }
  return { day: `${fields.year}-${fields.month}-${fields.day}`, hour: Number(fields.hour) };
}

/**
 * Whether `at` is in a zoned brand's window: 03:00 to 08:59 in `zone`, and
 * not one of the quiet UTC hours.
 *
 * @param {string} zone
 * @param {Date | number} at
 */
export function inRunWindow(zone, at) {
  const instant = new Date(at);
  if (QUIET_UTC_HOURS.has(instant.getUTCHours())) return false;
  const { hour } = localClock(instant, zone);
  return hour >= LOCAL_HOUR && hour < LOCAL_HOUR + WINDOW_HOURS;
}

/**
 * Whether a zoned brand's daily run is due at `now`: in its window, and not
 * started yet on its local day.
 *
 * @param {{ zone: string, lastRunAt: string | Date | null | undefined, now: Date | number }} opts
 *   `lastRunAt` is brands.daily_tracking_at
 */
export function isDailyRunDue({ zone, lastRunAt, now }) {
  if (!inRunWindow(zone, now)) return false;
  if (!lastRunAt) return true;
  const last = new Date(lastRunAt).getTime();
  if (!Number.isFinite(last)) return true;
  return localClock(last, zone).day < localClock(now, zone).day;
}

/**
 * When a zoned brand's latest daily run should have started, at or before
 * `at`: the first hour of its window on its latest local day whose window had
 * begun by then (the hour the scheduler starts it when every hour runs). The
 * health report reads it, so a brand whose time hasn't come isn't missing.
 *
 * @param {string} zone
 * @param {Date | number} at
 * @returns {Date | null} null when none in the last three days (never, for a real zone)
 */
export function lastDueStart(zone, at) {
  const end = Math.floor(new Date(at).getTime() / HOUR_MS) * HOUR_MS;
  // Walk the last three days hour by hour, oldest first, keeping each local
  // day's first hour in the window; the latest of them is the answer.
  const firstOfDay = new Map();
  for (let t = end - 72 * HOUR_MS; t <= end; t += HOUR_MS) {
    if (!inRunWindow(zone, t)) continue;
    const { day } = localClock(t, zone);
    if (!firstOfDay.has(day)) firstOfDay.set(day, t);
  }
  let latest = null;
  for (const t of firstOfDay.values()) if (latest === null || t > latest) latest = t;
  return latest === null ? null : new Date(latest);
}
