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
 * And what the analyses cost (noteSentimentUsage): each model's analyses,
 * the input and output tokens it reported and their estimated USD, over the
 * same hours, so the staff see the real cost of an answer and which model
 * runs. A repair job keeps its own (sentiment-repair-job.js, addSentimentUsage).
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

/** Per hour (Date.now() / HOUR_MS, floored): answers analysed, how many failed, and their usage per model. */
const hours = new Map();

/** The last failure on this server: when, its reason, and each model's step. */
let lastFailure = null;

/** For tests: forget every count. */
export function resetSentimentFailures() {
  failedByBrand.clear();
  hours.clear();
  lastFailure = null;
}

/** The counts of the hour `now` falls in, the hours past the tally dropped. */
function hourCounts(now) {
  const hour = Math.floor(now / HOUR_MS);
  const counts = hours.get(hour) ?? { analysed: 0, failed: 0, usage: {} };
  hours.set(hour, counts);
  for (const kept of hours.keys()) {
    if (kept <= hour - TALLY_HOURS) hours.delete(kept);
  }
  return counts;
}

/**
 * Adds one analysis's usage (sentiment.js sentimentUsage: `model`,
 * `inputTokens`, `outputTokens`, `costUsd`) to `byModel`, keyed by
 * "provider/model": `{ analyses, inputTokens, outputTokens, costUsd }`.
 * Returns `byModel`.
 */
export function addSentimentUsage(byModel, usage) {
  if (!usage?.model) return byModel;
  const kept = byModel[usage.model] ?? { analyses: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
  kept.analyses += 1;
  kept.inputTokens += Number(usage.inputTokens) || 0;
  kept.outputTokens += Number(usage.outputTokens) || 0;
  kept.costUsd += Number(usage.costUsd) || 0;
  byModel[usage.model] = kept;
  return byModel;
}

/** Notes one tracking analysis's usage (analyzeSentimentAI) in its hour. */
export function noteSentimentUsage(usage, now = Date.now()) {
  addSentimentUsage(hourCounts(now).usage, usage);
}

/**
 * Notes one answer's analysis for the brand: analyzeSentimentAI's result,
 * which carries `failed: true`, `error` (the reason) and `steps` when the
 * answer was saved neutral because the analysis failed.
 */
export function noteSentimentResult(brandId, result, now = Date.now()) {
  const failed = result?.failed === true;
  const counts = hourCounts(now);
  counts.analysed += 1;
  if (failed) counts.failed += 1;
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
 * The last TALLY_HOURS' analyses on this server, how many failed, the last
 * failure (its reason, when, and its steps; no failure in that time, no last
 * failure), and each model's usage (addSentimentUsage).
 */
export function sentimentTally(now = Date.now()) {
  const hour = Math.floor(now / HOUR_MS);
  let analysed = 0;
  let failed = 0;
  const usage = {};
  for (const [kept, counts] of hours) {
    if (kept <= hour - TALLY_HOURS || kept > hour) continue;
    analysed += counts.analysed;
    failed += counts.failed;
    for (const [model, used] of Object.entries(counts.usage)) {
      const total = usage[model] ?? { analyses: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
      total.analyses += used.analyses;
      total.inputTokens += used.inputTokens;
      total.outputTokens += used.outputTokens;
      total.costUsd += used.costUsd;
      usage[model] = total;
    }
  }
  const last = failed > 0 && lastFailure ? lastFailure : null;
  return {
    analysed,
    failed,
    hours: TALLY_HOURS,
    lastError: last?.error ?? null,
    lastErrorAt: last?.at ?? null,
    lastSteps: last?.steps ?? [],
    usage,
  };
}
