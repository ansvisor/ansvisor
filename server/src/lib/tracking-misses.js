/**
 * The empty cells of a day's tracking, and why (00692): a prompt × platform
 * × location the provider gave no answer for today. Kept in
 * tracking_cell_misses by record_tracking_miss, which counts a cell again
 * when it comes back empty twice and schedules a failed one to be asked
 * again (tracking-catch-up.js).
 *
 *   failed          the provider couldn't get an answer (its job failed or
 *                   timed out, or it refused the task): asked again
 *   no_overview     the platform showed none (Google's AI Overview, Naver's
 *                   AI Briefing, Meta AI on some product prompts): a result,
 *                   never asked again
 *   wrong_location  Gemini answered from another country, so nothing was
 *                   stored: not asked again the same day, as it is billed
 *   no_answer       nothing came back from the run: kept when the day's
 *                   catch-up asks it again, so its answer counts as caught up
 *
 * Writing one never throws: a cell that isn't kept is caught by the day's
 * catch-up pass all the same.
 */
import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

export const MISS_REASONS = ['failed', 'no_overview', 'wrong_location', 'no_answer'];

/** Minutes before a failed job is asked again, and how many times at most. */
export const RETRY_AFTER_MINUTES = 20;
export const MAX_RETRIES = 2;

/**
 * The reason an error of a provider task leaves its cell empty: the
 * provider's own "no answer" (`noAnswer`, cloro-scraper.js noAnswerError),
 * Gemini's other country (`wrongLocation`), else a failure.
 *
 * @param {unknown} err
 * @returns {'failed' | 'no_overview' | 'wrong_location'}
 */
export function missReasonOf(err) {
  if (err?.noAnswer === true) return 'no_overview';
  if (err?.wrongLocation === true) return 'wrong_location';
  return 'failed';
}

/**
 * Keep one empty cell of today (UTC), with its reason.
 *
 * @param {{ brandId: string, promptId: string, platform: string, region?: string | null, reason: string }} cell
 * @param {{ log?: { warn: Function } }} [opts]
 */
export async function recordMiss({ brandId, promptId, platform, region, reason }, opts = {}) {
  const log = opts.log ?? logger;
  if (!brandId || !promptId || !platform || !MISS_REASONS.includes(reason)) return;
  try {
    const { error } = await supabaseAdmin.rpc('record_tracking_miss', {
      p_brand_id: brandId,
      p_prompt_id: promptId,
      p_platform: platform,
      p_region: region ?? '',
      p_reason: reason,
      p_retry_after: `${RETRY_AFTER_MINUTES} minutes`,
      p_max_retries: MAX_RETRIES,
    });
    if (error) throw error;
  } catch (err) {
    log.warn({ err, brandId, platform, reason }, 'empty answer cell not kept');
  }
}
