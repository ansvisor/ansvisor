/**
 * The hours a prompt's runs a day start at (00638), as the tracking server
 * spreads them (server/src/lib/daily-runs.js): from the daily run's 03:00 in
 * the brand's tracking time zone, or 02:00 UTC for a brand without one, then
 * evenly over the day. Approximate: a run starts within its hour, and one
 * that would fall in the three hours before UTC midnight starts at 20:00 UTC.
 * Plain module, for the Runs a day dialog.
 */

/** A zoned brand's first run, its local hour. */
const ZONED_FIRST_HOUR = 3;
/** A brand without a zone: the nightly batch's UTC hour. */
const UTC_FIRST_HOUR = 2;

/**
 * The run hours of a prompt on `runs` runs a day, as HH:MM, in the brand's
 * zone (or UTC with none).
 */
export function runTimes(runs: number, zone: string | null | undefined): string[] {
  const count = Number.isInteger(runs) && runs >= 1 && runs <= 4 ? runs : 1;
  const first = zone ? ZONED_FIRST_HOUR : UTC_FIRST_HOUR;
  const step = 24 / count;
  return Array.from({ length: count }, (_, i) => {
    const hour = (first + i * step) % 24;
    return `${String(hour).padStart(2, '0')}:00`;
  });
}
