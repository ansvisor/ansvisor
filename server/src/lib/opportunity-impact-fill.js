/**
 * Puts the impact of content opportunities written before 00605 in step with
 * their score (impactOfScore), on the deployed server's start, so no one has
 * to run a script. New and changed rows are kept in step by 00605's trigger.
 *
 * Brand by brand (CLAUDE.md rule 2): one call per brand, with a pause
 * between calls, as this shares the instance with live dashboards.
 * Idempotent and restartable: it asks which brands still have a row out of
 * step, so a restart picks up where the last run stopped, and once every row
 * is in step a start costs one read.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

/** Pause between brands on start. */
export const IMPACT_FILL_PAUSE_MS = 200;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fills every brand left; resolves to { brands, changed, failed }. A brand
 * that fails is logged and skipped: the next start tries it again.
 */
export async function fillOpportunityImpact({ pauseMs = IMPACT_FILL_PAUSE_MS } = {}) {
  const { data, error } = await supabaseAdmin.rpc('content_opportunity_impact_brands_left');
  if (error) throw new Error(`brands left not read: ${error.message}`);
  const brands = (data ?? []).map((row) => (typeof row === 'string' ? row : Object.values(row)[0]));
  let changed = 0;
  let failed = 0;
  for (const [i, brandId] of brands.entries()) {
    if (i > 0 && pauseMs > 0) await sleep(pauseMs);
    const { data: count, error: fillError } = await supabaseAdmin.rpc(
      'fill_content_opportunity_impact',
      { p_brand: brandId },
    );
    if (fillError) {
      failed += 1;
      logger.warn({ err: fillError, brandId }, '[opportunity-impact] brand failed');
      continue;
    }
    changed += Number(count) || 0;
  }
  return { brands: brands.length, changed, failed };
}

let startFillInFlight = null;

/** On start, in the background: never blocks the start, never throws. */
export function fillOpportunityImpactOnStart(options) {
  if (startFillInFlight) return startFillInFlight;
  startFillInFlight = fillOpportunityImpact(options)
    .then((res) => {
      if (res.brands > 0) logger.info(res, '[opportunity-impact] start fill complete');
      return res;
    })
    .catch((err) => {
      logger.error({ err }, '[opportunity-impact] start fill failed');
      return null;
    })
    .finally(() => {
      startFillInFlight = null;
    });
  return startFillInFlight;
}
