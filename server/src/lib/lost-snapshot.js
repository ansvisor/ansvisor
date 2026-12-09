/**
 * Visibility › Lost this week's stored view (00595). The view of every
 * country and topic is worked out from the brand's prompt-grain rollups once,
 * after they are refreshed, and kept in visibility_lost_snapshots: the tab,
 * the Portfolio and the weekly messages read that row instead of working it
 * out on every call, which took seconds for a brand with thousands of
 * prompts. A refresh of the rollups sets the row aside in the database
 * (refresh_insights_daily), so until it is stored again the reads work it
 * out live, never from older rollups.
 *
 * Called wherever the Insights rollups are refreshed: a completed run, answers
 * outside a run, the nightly sweep, the deleted-prompt rebuild and a recount.
 * One store per brand at a time: one asked while it runs is run once more
 * when it ends, as the rollups it read may be older than the call's. No AI
 * requests. Never throws: a failed store logs, and the reads stay live.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

/** Per brand: the store running, and whether another was asked meanwhile. */
const brands = new Map();

/** For tests: forget every store in flight. */
export function resetLostSnapshots() {
  brands.clear();
}

async function storeOnce(brandId) {
  try {
    const { error } = await supabaseAdmin.rpc('refresh_visibility_lost_snapshot', {
      p_brand_id: brandId,
    });
    // A database before 00595: the reads are all live there.
    if (error?.code === 'PGRST202') return false;
    if (error) {
      logger.error({ err: error, brandId }, '[lost-snapshot] store failed');
      return false;
    }
    return true;
  } catch (err) {
    logger.error({ err, brandId }, '[lost-snapshot] store failed');
    return false;
  }
}

/**
 * Store the brand's Lost this week view as its rollups now are. Resolves to
 * whether the last store succeeded; never rejects.
 */
export function refreshLostSnapshot(brandId) {
  const running = brands.get(brandId);
  if (running) {
    running.again = true;
    return running.done;
  }
  const state = { again: false, done: null };
  state.done = (async () => {
    let ok = false;
    try {
      do {
        state.again = false;
        ok = await storeOnce(brandId);
      } while (state.again);
    } finally {
      brands.delete(brandId);
    }
    return ok;
  })();
  brands.set(brandId, state);
  return state.done;
}
