/**
 * Answers that land outside a stamped run, folded into the rollups at once.
 *
 * Every Visibility page (Overview, Mentions, Citations, Topics, Perception)
 * reads daily rollups, which take a run's days when the run stamps
 * (run-settlement.js), and a brand's first run's (or first day's) while its
 * answers land (first-run-rollups.js). Answers outside such a run waited for
 * the morning sweep (insights-rollups.js): Track now on Tracked Prompts, a
 * prompt analyzed the moment it was added (#754), any run of some prompts
 * only, and an answer landing after its run stamped. The pages showed nothing
 * for answers that were in, until the next morning.
 *
 * Now each such answer is noted here, and the brand's days, from the first
 * one noted through today, are refreshed (refreshBrandDays): a minute after
 * the first answer since the last refresh, so at most once a minute per brand
 * while answers keep landing, and at once when the batch is in (flush). A
 * batch that is in within the minute is refreshed once.
 *
 * Per brand, on this server. Best-effort like every rollup refresh: nothing
 * here throws, and a refresh that fails costs freshness until the next one or
 * the morning sweep.
 */

import supabaseAdmin from '../config/supabase.js';
import { refreshBrandDays, utcDay } from './insights-rollups.js';
import { logger } from './logger.js';

/** How long after an answer its brand's days are refreshed, unless the batch's flush comes first. */
export const OUT_OF_RUN_REFRESH_MS = 60_000;

/** How long a brand's "a full run is in progress" answer is reused. */
export const RUN_CHECK_MEMO_MS = 30_000;

/**
 * Per brand: `from`, the first UTC day noted since the last refresh started
 * (null: nothing to refresh); the timer of the next refresh; the refresh
 * running.
 */
const brands = new Map();

/** Per brand: whether a full run was in progress, and when that was read. */
const runChecks = new Map();

/** For tests: forget every brand's notes, timers and checks. */
export function resetOutOfRunRollups() {
  for (const state of brands.values()) clearTimeout(state.timer);
  brands.clear();
  runChecks.clear();
}

function arm(brandId, state) {
  if (state.timer || state.inFlight || !state.from) return;
  state.timer = setTimeout(() => {
    state.timer = null;
    void refreshNoted(brandId, state);
  }, OUT_OF_RUN_REFRESH_MS);
  state.timer.unref?.();
}

/** Refreshes the days noted, if any; resolves to whether all the rollups refreshed. */
async function refreshNoted(brandId, state) {
  const from = state.from;
  if (!from) return false;
  state.from = null;
  const started = Date.now();
  state.inFlight = refreshBrandDays(brandId, from, utcDay())
    .then((done) => {
      const ok = done.insights && done.citations && done.mentions;
      logger.info(
        { brandId, dayFrom: from, ...done, ms: Date.now() - started },
        '[out-of-run-rollups] refreshed',
      );
      return ok;
    })
    .catch((err) => {
      logger.warn({ err, brandId }, '[out-of-run-rollups] refresh failed');
      return false;
    });
  try {
    return await state.inFlight;
  } finally {
    state.inFlight = null;
    // Answers noted meanwhile wait for the next one, a minute on.
    if (state.from) arm(brandId, state);
    else if (!state.timer && brands.get(brandId) === state) brands.delete(brandId);
  }
}

/**
 * Notes an answer of the brand stored outside a stamped run, `at` its
 * created_at (now by default): its day is refreshed within
 * OUT_OF_RUN_REFRESH_MS, or at the batch's flush. Never throws.
 */
export function noteOutOfRunAnswer(brandId, at = undefined) {
  try {
    if (!brandId) return;
    const day = utcDay(at);
    let state = brands.get(brandId);
    if (!state) {
      state = { from: null, timer: null, inFlight: null };
      brands.set(brandId, state);
    }
    if (!state.from || day < state.from) state.from = day;
    arm(brandId, state);
  } catch (err) {
    logger.warn({ err, brandId }, '[out-of-run-rollups] answer not noted');
  }
}

/**
 * Refreshes the brand's noted days now, once the refresh running (if any) is
 * done: for a batch whose answers are all in. Resolves to whether a refresh
 * ran and all its rollups refreshed; false with nothing noted. Never rejects.
 */
export async function flushOutOfRunRollups(brandId) {
  const state = brands.get(brandId);
  if (!state) return false;
  for (;;) {
    clearTimeout(state.timer);
    state.timer = null;
    if (!state.inFlight) break;
    await state.inFlight;
  }
  return refreshNoted(brandId, state);
}

/** A full run's drain ceiling: an unstamped row older than this is a crashed run. */
const STALE_RUN_MS = 2 * 3600_000;

/** Whether the brand has a full run in progress (its ledger row not stamped yet). */
async function fullRunInProgress(brandId) {
  const now = Date.now();
  const kept = runChecks.get(brandId);
  if (kept && now - kept.at < RUN_CHECK_MEMO_MS) return kept.inRun;
  const { data, error } = await supabaseAdmin
    .from('tracking_runs')
    .select('id')
    .eq('brand_id', brandId)
    .is('completed_at', null)
    // A row unstamped for longer than a run drains is a crashed run, not an
    // active one (as getTrackingWindow reads it): it must not hold back every
    // later answer's refresh.
    .gte('started_at', new Date(now - STALE_RUN_MS).toISOString())
    .limit(1);
  // Unread: as if outside a run. A refresh too many costs a few calls; one
  // too few leaves the pages without the answer until the morning.
  const inRun = !error && (data ?? []).length > 0;
  runChecks.set(brandId, { at: now, inRun });
  if (runChecks.size > 1000) {
    for (const [id, check] of runChecks)
      if (now - check.at >= RUN_CHECK_MEMO_MS) runChecks.delete(id);
  }
  return inRun;
}

/**
 * For an answer a provider's callback stored (cloro-result-handler.js): noted
 * unless the brand has a full run in progress, whose stamp (or first-day
 * refresher) folds it in. A run of some prompts only stamps no row, so its
 * answers are noted. Never throws.
 */
export async function noteAnswerOutsideRun(brandId, at = undefined) {
  try {
    if (!brandId || (await fullRunInProgress(brandId))) return;
    noteOutOfRunAnswer(brandId, at);
  } catch (err) {
    logger.warn({ err, brandId }, '[out-of-run-rollups] answer not noted');
  }
}
