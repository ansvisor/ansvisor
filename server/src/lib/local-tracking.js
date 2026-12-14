/**
 * The hourly scheduler of the brands' daily tracking in their own time zone
 * (00627). Every hour, on the cloud, it starts the daily run of each brand
 * with a tracking time zone whose run is due (tracking-schedule.js: about
 * 03:00 its time, once a local day). A brand without one stays in the 02:00
 * UTC batch (server.js runDailyTracking), which also runs the day's sweeps.
 *
 * In-process, as the hourly daily suggestions are (chat-suggestions/job.js),
 * rather than a second Vercel cron: a missed hour (a deploy, a restart) is
 * caught by the next in the brand's window, and the claim on
 * brands.daily_tracking_at keeps two servers, or two hours, from starting a
 * brand's day twice. Self-hosted installs keep their one daily cron
 * (DAILY_CRON_SCHEDULE) for every brand, and this isn't started there.
 *
 * Each due brand goes through the nightly run's own checks first (an active
 * plan with daily monitoring, and active prompts: server.js); one that fails
 * them isn't claimed, so a later hour in its window looks again. Logs carry
 * counts and brand ids, never names.
 */

import cron from 'node-cron';
import { logger } from './logger.js';
import { isDailyRunDue, trackingZoneOf } from './tracking-schedule.js';
import { claimDailyRun, listZonedTrackingBrands, releaseDailyRun } from './tracking-brands.js';

/** Every hour on the hour: a brand's 03:00 is caught in the hour it starts. */
export const SCHEDULE = '0 * * * *';

/**
 * One hour's pass: starts the due brands' daily runs.
 *
 * @param {{
 *   now?: Date,
 *   eligible: (brand: object, orgPlanCache: object) => Promise<boolean>,
 *   queue: (brandId: string) => Promise<void>,
 *   listBrands?: () => Promise<object[]>,
 *   claim?: (brand: object, now: Date) => Promise<boolean>,
 *   release?: (brand: object, claimedAt: Date) => Promise<void>,
 * }} deps `eligible` and `queue` are the nightly run's own (server.js)
 * @returns {Promise<{ zoned: number, due: number, started: number, skipped: number, failed: number }>}
 */
export async function runLocalTracking({
  now = new Date(),
  eligible,
  queue,
  listBrands = listZonedTrackingBrands,
  claim = claimDailyRun,
  release = releaseDailyRun,
}) {
  const stats = { zoned: 0, due: 0, started: 0, skipped: 0, failed: 0 };
  const brands = await listBrands();
  stats.zoned = brands.length;
  const orgPlanCache = {};

  for (const brand of brands) {
    // A zone this runtime doesn't know: the 02:00 UTC batch runs the brand.
    const zone = trackingZoneOf(brand);
    if (!zone) continue;
    if (!isDailyRunDue({ zone, lastRunAt: brand.daily_tracking_at, now })) continue;
    stats.due++;

    try {
      if (!(await eligible(brand, orgPlanCache))) {
        stats.skipped++;
        continue;
      }
      if (!(await claim(brand, now))) {
        // Another server, or an hour still going, started it.
        stats.skipped++;
        continue;
      }
    } catch (err) {
      stats.failed++;
      logger.error({ err, brandId: brand.id }, '[local-tracking] brand not checked');
      continue;
    }

    try {
      await queue(brand.id);
      stats.started++;
    } catch (err) {
      stats.failed++;
      logger.error({ err, brandId: brand.id }, '[local-tracking] run not queued');
      await release(brand, now).catch((releaseErr) => {
        logger.error({ err: releaseErr, brandId: brand.id }, '[local-tracking] claim not released');
      });
    }
  }

  return stats;
}

/**
 * Started with the cloud server (server.js): the pass every hour at
 * SCHEDULE. A pass still going when the next hour comes is left to finish;
 * that hour's is skipped, and the next in each brand's window catches up.
 *
 * @param {{ schedule?: string, run: () => Promise<object> }} opts
 */
export function startLocalTracking({ schedule = SCHEDULE, run }) {
  let running = false;
  cron.schedule(schedule, async () => {
    if (running) return;
    running = true;
    try {
      const stats = await run();
      logger.info(stats, '[local-tracking] hourly pass done');
    } catch (err) {
      logger.error({ err }, '[local-tracking] hourly pass crashed');
    } finally {
      running = false;
    }
  });
  logger.info({ schedule }, '[local-tracking] hourly scheduler started');
}
