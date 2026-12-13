/**
 * Sentiment analyses that failed, counted so that a failure is loud.
 *
 * analyzeSentimentAI (sentiment.js) saves an answer as neutral when its
 * analysis fails, so a tracking result is never lost. From 12 Dec 2026 every
 * analysis failed for days: every answer naming a brand was saved neutral,
 * Net sentiment read 0, and nothing said so; the error logged per answer
 * went unread among the rest. Each answer analysed is noted here, and the
 * failures are said where someone looks:
 *
 *   - per brand, when its tracking run settles (run-settlement.js): one
 *     error naming the brand, the run and how many answers were saved
 *     neutral that way since the brand's last report
 *     (reportSentimentFailures);
 *   - over this server, in the daily health report (health/report.js): the
 *     last TALLY_HOURS' analyses and failures (sentimentTally), flagged
 *     there past a share.
 *
 * In memory, per server, like out-of-run-rollups.js: a restart forgets them,
 * and the health report says how long the server has been up. Nothing here
 * throws.
 */

import { logger } from './logger.js';

const HOUR_MS = 3_600_000;

/** Hours the health report's tally covers. */
export const TALLY_HOURS = 24;

/** Per brand: answers saved neutral because their analysis failed, since its last report. */
const failedByBrand = new Map();

/** Per hour (Date.now() / HOUR_MS, floored): answers analysed, and how many failed. */
const hours = new Map();

/** For tests: forget every count. */
export function resetSentimentFailures() {
  failedByBrand.clear();
  hours.clear();
}

/**
 * Notes one answer's analysis for the brand: analyzeSentimentAI's result,
 * which carries `failed: true` when the answer was saved neutral because the
 * analysis failed.
 */
export function noteSentimentResult(brandId, result, now = Date.now()) {
  const failed = result?.failed === true;
  const hour = Math.floor(now / HOUR_MS);
  const counts = hours.get(hour) ?? { analysed: 0, failed: 0 };
  counts.analysed += 1;
  if (failed) counts.failed += 1;
  hours.set(hour, counts);
  for (const kept of hours.keys()) {
    if (kept <= hour - TALLY_HOURS) hours.delete(kept);
  }
  if (failed && brandId) failedByBrand.set(brandId, (failedByBrand.get(brandId) ?? 0) + 1);
}

/**
 * Logs one error when answers of the brand were saved neutral because their
 * analysis failed since its last report, with `fields` (its run), and starts
 * its count again. Returns how many there were.
 */
export function reportSentimentFailures(brandId, fields = {}) {
  const failed = failedByBrand.get(brandId) ?? 0;
  failedByBrand.delete(brandId);
  if (failed > 0) {
    logger.error(
      { brandId, ...fields, failed },
      `[sentiment-ai] ${failed} answer(s) naming the brand saved as neutral because the ` +
        'sentiment analysis failed: check the sentiment models (DECIDER_PROVIDER, ' +
        'SENTIMENT_MODEL) and their keys',
    );
  }
  return failed;
}

/** The last TALLY_HOURS' analyses on this server, and how many failed. */
export function sentimentTally(now = Date.now()) {
  const hour = Math.floor(now / HOUR_MS);
  let analysed = 0;
  let failed = 0;
  for (const [kept, counts] of hours) {
    if (kept <= hour - TALLY_HOURS || kept > hour) continue;
    analysed += counts.analysed;
    failed += counts.failed;
  }
  return { analysed, failed, hours: TALLY_HOURS };
}
