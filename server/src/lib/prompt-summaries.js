/**
 * Tracked Prompts' stored 30 days (00630). For a brand with many prompts the
 * table's Visibility and Positions figures over the last 30 days (and the 30
 * before, for the Positions trend) are worked out from its answers once a
 * day and kept in prompt_summaries_30d: the page reads those rows instead of
 * 2.4 million answers for a brand tracking 10,000 prompts, which timed out.
 * The database leaves a brand with fewer prompts out (it reads its answers
 * live, quickly) and removes its rows.
 *
 * Called after a tracking run settles (insights-rollups.js
 * refreshForCompletedRun) and in the nightly sweep, so a brand's rows are
 * never more than a day old; the page reads them only when stored in the
 * last 36 hours. One store per brand at a time: one asked while it runs is
 * run once more when it ends. No AI requests. Never throws: a failed store
 * logs, and the page reads the answers.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

/** Per brand: the store running, and whether another was asked meanwhile. */
const running = new Map();

/** For tests: forget every store in flight. */
export function resetPromptSummaries() {
  running.clear();
}

/** One store; resolves to whether rows were stored (false for a small brand). */
async function storeOnce(brandId) {
  try {
    const { data, error } = await supabaseAdmin.rpc('refresh_prompt_summaries_30d', {
      p_brand_id: brandId,
    });
    // A database before 00630: the page reads the answers there.
    if (error?.code === 'PGRST202') return false;
    if (error) {
      logger.error({ err: error, brandId }, '[prompt-summaries] store failed');
      return false;
    }
    return data === true;
  } catch (err) {
    logger.error({ err, brandId }, '[prompt-summaries] store failed');
    return false;
  }
}

/**
 * Store the brand's Tracked Prompts 30 days as its answers now are. Resolves
 * to whether rows were stored; never rejects.
 */
export function refreshPromptSummaries(brandId) {
  const current = running.get(brandId);
  if (current) {
    current.again = true;
    return current.done;
  }
  const state = { again: false, done: null };
  state.done = (async () => {
    let stored = false;
    try {
      do {
        state.again = false;
        stored = await storeOnce(brandId);
      } while (state.again);
    } finally {
      running.delete(brandId);
    }
    return stored;
  })();
  running.set(brandId, state);
  return state.done;
}

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Store every brand's Tracked Prompts 30 days (or `brand`'s), one brand at a
 * time with a pause, as src/scripts/refresh-prompt-summaries.js does by hand.
 * Demo brands are left out. Resolves to how many brands were listed, stored
 * and left out (or failed: the log says which).
 */
export async function refreshEveryPromptSummary({
  brand = null,
  pauseMs = 500,
  dryRun = false,
  log = console.log,
  sleep = sleepFor,
} = {}) {
  let query = supabaseAdmin.from('brands').select('id').eq('is_demo', false);
  if (brand) query = query.eq('id', brand);
  const { data: brands, error } = await query.order('id');
  if (error) throw new Error(`brands: ${error.message}`);

  const list = brands ?? [];
  log(`${list.length} brand(s)${dryRun ? ' (dry run)' : ''}`);
  if (dryRun) return { brands: list.length, stored: 0, skipped: 0 };

  let stored = 0;
  for (const [i, { id }] of list.entries()) {
    const t0 = Date.now();
    const ok = await refreshPromptSummaries(id);
    if (ok) stored++;
    log(`[${i + 1}/${list.length}] ${id} ${ok ? 'stored' : 'left out'} ${Date.now() - t0} ms`);
    if (pauseMs > 0) await sleep(pauseMs);
  }
  return { brands: list.length, stored, skipped: list.length - stored };
}
