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
 *
 * The tab's 30-day view (00598) reads 90 days of rollups, so it is stored
 * apart (visibility_lost_month_snapshots), after a completed run and in the
 * nightly sweep only, and the database stores it again only for a new latest
 * day or after 6 hours: the tab shows when it was stored.
 *
 * One store of each kind per brand at a time: one asked while it runs is run
 * once more when it ends, as the rollups it read may be older than the
 * call's. No AI requests. Never throws: a failed store logs, and the reads
 * stay live.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

/** Per store and brand: the store running, and whether another was asked meanwhile. */
const running = new Map();

/** For tests: forget every store in flight. */
export function resetLostSnapshots() {
  running.clear();
}

async function storeOnce(fn, brandId) {
  try {
    const { error } = await supabaseAdmin.rpc(fn, { p_brand_id: brandId });
    // A database before 00595 or 00598: those reads are all live there.
    if (error?.code === 'PGRST202') return false;
    if (error) {
      logger.error({ err: error, brandId, fn }, '[lost-snapshot] store failed');
      return false;
    }
    return true;
  } catch (err) {
    logger.error({ err, brandId, fn }, '[lost-snapshot] store failed');
    return false;
  }
}

function queued(fn, brandId) {
  const key = `${fn}:${brandId}`;
  const current = running.get(key);
  if (current) {
    current.again = true;
    return current.done;
  }
  const state = { again: false, done: null };
  state.done = (async () => {
    let ok = false;
    try {
      do {
        state.again = false;
        ok = await storeOnce(fn, brandId);
      } while (state.again);
    } finally {
      running.delete(key);
    }
    return ok;
  })();
  running.set(key, state);
  return state.done;
}

/**
 * Store the brand's Lost this week view as its rollups now are. Resolves to
 * whether the last store succeeded; never rejects.
 */
export function refreshLostSnapshot(brandId) {
  return queued('refresh_visibility_lost_snapshot', brandId);
}

/**
 * Store the brand's Lost 30-day view, unless the database has one for the
 * same latest day from the last 6 hours (00598). Resolves to whether the call
 * succeeded, stored or not; never rejects.
 */
export function refreshLostMonthSnapshot(brandId) {
  return queued('refresh_visibility_lost_month_snapshot', brandId);
}
