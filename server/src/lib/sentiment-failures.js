/**
 * Sentiment analyses that failed, counted so that a failure is loud.
 *
 * analyzeSentimentAI (sentiment.js) saves an answer as neutral when its
 * analysis fails, so a tracking result is never lost. From 12 Dec 2026 every
 * analysis failed for days: every answer naming a brand was saved neutral,
 * Net sentiment read 0, and nothing said so; the error logged per answer
 * went unread among the rest. Each answer analysed is noted here, with the
 * reason of a failure, and the failures are said where someone looks:
 *
 *   - per brand, when its tracking run settles (run-settlement.js): one
 *     error naming the brand, the run, how many answers were saved neutral
 *     that way since the brand's last report, and the last reason;
 *   - over this server, in the daily health report (health/report.js) and on
 *     the staff's Sentiment page (routes/internal-sentiment-repair.js): the
 *     last TALLY_HOURS' analyses and failures, and the last failure, each
 *     model's step with its provider, model, status and message
 *     (sentimentTally), flagged in the report past a share.
 *
 * The counts are in memory, per server, like out-of-run-rollups.js: a
 * restart (a release) forgets them, and the next tracking run fills them in
 * again; the report and the page say when the server started. Nothing here
 * throws.
 */

import { logger } from './logger.js';

const HOUR_MS = 3_600_000;

/** Hours the health report's tally covers. */
export const TALLY_HOURS = 24;

/** Per brand: answers saved neutral because their analysis failed since its last report, and the last reason. */
const failedByBrand = new Map();

/** Per hour (Date.now() / HOUR_MS, floored): answers analysed, and how many failed. */
const hours = new Map();

/** The last failure on this server: when, its reason, and each model's step. */
let lastFailure = null;

/** For tests: forget every count. */
export function resetSentimentFailures() {
  failedByBrand.clear();
  hours.clear();
  lastFailure = null;
}

/**
 * Notes one answer's analysis for the brand: analyzeSentimentAI's result,
 * which carries `failed: true`, `error` (the reason) and `steps` when the
 * answer was saved neutral because the analysis failed.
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
  if (!failed) return;
  const error = typeof result.error === 'string' && result.error ? result.error : null;
  lastFailure = {
    error,
    at: new Date(now).toISOString(),
    steps: Array.isArray(result.steps) ? result.steps : [],
  };
  if (!brandId) return;
  const kept = failedByBrand.get(brandId) ?? { failed: 0, lastError: null };
  kept.failed += 1;
  if (error) kept.lastError = error;
  failedByBrand.set(brandId, kept);
}

/**
 * Takes the brand's answers saved neutral because their analysis failed since
 * its last report, starting its count again, and logs one error with `fields`
 * (its run) when there were any. Returns `{ failed, lastError }`.
 */
export function reportSentimentFailures(brandId, fields = {}) {
  const kept = failedByBrand.get(brandId) ?? { failed: 0, lastError: null };
  failedByBrand.delete(brandId);
  if (kept.failed > 0) {
    logger.error(
      { brandId, ...fields, failed: kept.failed, lastError: kept.lastError },
      `[sentiment-ai] ${kept.failed} answer(s) naming the brand saved as neutral because the ` +
        'sentiment analysis failed: check the sentiment models (DECIDER_PROVIDER, ' +
        'SENTIMENT_MODEL) and their keys',
    );
  }
  return kept;
}

/**
 * The last TALLY_HOURS' analyses on this server, how many failed, and the
 * last failure: its reason, when, and its steps. No failure in that time,
 * no last failure.
 */
export function sentimentTally(now = Date.now()) {
  const hour = Math.floor(now / HOUR_MS);
  let analysed = 0;
  let failed = 0;
  for (const [kept, counts] of hours) {
    if (kept <= hour - TALLY_HOURS || kept > hour) continue;
    analysed += counts.analysed;
    failed += counts.failed;
  }
  const last = failed > 0 && lastFailure ? lastFailure : null;
  return {
    analysed,
    failed,
    hours: TALLY_HOURS,
    lastError: last?.error ?? null,
    lastErrorAt: last?.at ?? null,
    lastSteps: last?.steps ?? [],
  };
}
