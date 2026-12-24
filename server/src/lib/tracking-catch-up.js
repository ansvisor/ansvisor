/**
 * Missing answers caught up the same day (00692), with no one pressing a
 * button. A provider job that fails leaves its prompt × platform × location
 * empty; its cell is kept with why (tracking-misses.js), and two passes ask
 * it again:
 *
 *   retry     every five minutes: a failed job's cell is asked again about
 *             20 minutes after it failed, at most twice (Anakin doesn't bill
 *             a failed job). One tracking job per brand, with those cells only.
 *   catch-up  every hour: a day's run finished over CATCH_UP_AFTER_MS ago is
 *             asked once more, cell by cell, for what still has no answer:
 *             jobs that failed for good, and tasks that never came back.
 *
 * Neither asks a cell that has an answer today, or one still on its way
 * (one answer a day, answered-today.js): the worker reads them itself, as
 * for every run. A search Google shows no AI Overview for is a result, not
 * a failure: never asked again. Nor is a Google AI Overviews cell that only
 * never came back (Cloro sends nothing back when there is no overview).
 *
 * A brand is caught up only while it is tracked: active, not a demo, with a
 * plan that has daily monitoring (tracking-brands.js dailyRunEligible). The
 * jobs go through the same queue, slots and provider rate limits as every
 * run (job-runner.js, ANAKIN_SUBMIT_PER_MIN), and ask what the plan allows
 * (the worker's slotted platforms). Not while another run of the brand is
 * waiting or going: the next pass looks again. Both providers alike.
 *
 * TRACKING_CATCH_UP=off turns both passes off. Logs carry counts and ids.
 */
import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { answerKey, utcDayStart } from './answered-today.js';
import { dailyRunEligible } from './tracking-brands.js';
import { QUIET_UTC_HOURS } from './tracking-schedule.js';

const MINUTE_MS = 60_000;
const PAGE = 1000;

/** The retry pass: every five minutes. */
export const RETRY_SCHEDULE = '*/5 * * * *';
/** The catch-up pass: every hour, apart from the other hourly passes. */
export const CATCH_UP_SCHEDULE = '40 * * * *';
/** A day's run is caught up this long after it finished: its retries are done by then. */
export const CATCH_UP_AFTER_MS = 2 * 60 * MINUTE_MS;
/** A task sent this long ago and never answered isn't on its way any more. */
export const STALE_PENDING_MS = 60 * MINUTE_MS;
/** Empty cells kept this many days (Data health reads the last seven). */
export const KEEP_DAYS = 30;
/** Rows the retry pass reads at most at once; the rest wait for the next pass. */
const DUE_LIMIT = 5000;

/** Results, not failures: never asked again the same day. */
const RESULT_REASONS = new Set(['no_overview', 'wrong_location']);

/** Whether the passes run: on unless TRACKING_CATCH_UP is `off`. */
export function catchUpEnabled(env = process.env) {
  return (
    String(env.TRACKING_CATCH_UP ?? '')
      .trim()
      .toLowerCase() !== 'off'
  );
}

/** A kept cell's key, as the worker keys today's answers (answered-today.js). */
export const missKey = (row) =>
  answerKey({ promptId: row.prompt_id, platform: row.platform, region: row.region || null });

/**
 * Which cells a catch-up run leaves out, as `(key) => boolean`.
 *
 *   retry  every cell but its own (`cells`)
 *   day    the day's results (no AI Overview, another country), and the
 *          Google AI Overviews cells that didn't fail: one that never came
 *          back most likely had no overview
 *
 * @param {{ kind: 'retry' | 'day', cells?: string[] }} catchUp
 * @param {{ prompt_id: string, platform: string, region: string, reason: string }[]} misses today's
 */
export function catchUpSkips(catchUp, misses) {
  if (catchUp.kind === 'retry') {
    const own = new Set(catchUp.cells ?? []);
    return (key) => !own.has(key);
  }
  const results = new Set();
  const failed = new Set();
  for (const row of misses) {
    (RESULT_REASONS.has(row.reason) ? results : failed).add(missKey(row));
  }
  return (key) => results.has(key) || (key.split('|')[1] === 'google-aio' && !failed.has(key));
}

/**
 * The brand's empty cells kept today (UTC). Throws when they can't be read:
 * a catch-up run then asks nothing.
 */
export async function readTodayMisses(brandId, now = new Date()) {
  const day = utcDayStart(now).slice(0, 10);
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('tracking_cell_misses')
      .select('prompt_id, platform, region, reason')
      .eq('brand_id', brandId)
      .eq('day', day)
      .order('prompt_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`empty cells today: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

/**
 * Whether a brand may be caught up now: `go`; `stop` when it isn't tracked
 * (paused, a demo, no plan with daily monitoring, no active prompts); `busy`
 * while a run of it waits or goes.
 *
 * @returns {Promise<'go' | 'stop' | 'busy'>}
 */
export async function brandCatchUpState(brandId, orgPlanCache) {
  const { data: brand, error } = await supabaseAdmin
    .from('brands')
    .select('id, organization_id, is_active, is_demo')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(`catch-up brand: ${error.message}`);
  if (!brand || !brand.is_active || brand.is_demo) return 'stop';
  if (!(await dailyRunEligible(brand, orgPlanCache))) return 'stop';
  const { count, error: jobsError } = await supabaseAdmin
    .from('jobs')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brandId)
    .eq('type', 'tracking')
    .in('status', ['waiting', 'active']);
  if (jobsError) throw new Error(`catch-up jobs: ${jobsError.message}`);
  return (count ?? 0) > 0 ? 'busy' : 'go';
}

/** The brands with a failed cell of today whose retry is due. */
export async function listDueRetryBrands(now) {
  const { data, error } = await supabaseAdmin
    .from('tracking_cell_misses')
    .select('brand_id')
    .lte('next_retry_at', now.toISOString())
    .eq('day', utcDayStart(now).slice(0, 10))
    .limit(DUE_LIMIT);
  if (error) throw new Error(`due retries: ${error.message}`);
  return [...new Set((data ?? []).map((row) => row.brand_id))];
}

/** A brand's due retries, taken once (claim_tracking_retries). */
export async function claimRetries(brandId, now) {
  const { data, error } = await supabaseAdmin.rpc('claim_tracking_retries', {
    p_brand_id: brandId,
    p_now: now.toISOString(),
  });
  if (error) throw new Error(`claim retries: ${error.message}`);
  return data ?? [];
}

/**
 * One retry pass: each brand's failed cells whose time has come, asked
 * again in one job. A brand that isn't tracked any more has its retries
 * taken and dropped; a busy one keeps them for the next pass.
 *
 * @param {{
 *   now?: Date,
 *   queue: (brandId: string, catchUp: object, promptIds?: string[]) => Promise<void>,
 *   listBrands?: typeof listDueRetryBrands,
 *   claim?: typeof claimRetries,
 *   state?: typeof brandCatchUpState,
 * }} deps
 */
export async function runRetryPass({
  now = new Date(),
  queue,
  listBrands = listDueRetryBrands,
  claim = claimRetries,
  state = brandCatchUpState,
}) {
  const stats = { brands: 0, queued: 0, cells: 0, busy: 0, stopped: 0, failed: 0 };
  const brands = await listBrands(now);
  stats.brands = brands.length;
  const orgPlanCache = {};
  for (const brandId of brands) {
    try {
      const go = await state(brandId, orgPlanCache);
      if (go === 'busy') {
        stats.busy++;
        continue;
      }
      const cells = await claim(brandId, now);
      if (go === 'stop') {
        stats.stopped++;
        continue;
      }
      if (cells.length === 0) continue;
      const promptIds = [...new Set(cells.map((c) => c.prompt_id))];
      await queue(brandId, { kind: 'retry', cells: cells.map(missKey) }, promptIds);
      stats.queued++;
      stats.cells += cells.length;
    } catch (err) {
      stats.failed++;
      logger.error({ err, brandId }, '[catch-up] retry not queued');
    }
  }
  return stats;
}

/** Today's finished runs (UTC) whose catch-up is due and not queued yet. */
export async function listCatchUpRuns(now) {
  const { data, error } = await supabaseAdmin
    .from('tracking_runs')
    .select('id, brand_id, started_at, completed_at')
    .gte('started_at', utcDayStart(now))
    .lte('completed_at', new Date(now.getTime() - CATCH_UP_AFTER_MS).toISOString())
    .is('catch_up_at', null)
    .order('completed_at', { ascending: true })
    .limit(PAGE);
  if (error) throw new Error(`catch-up runs: ${error.message}`);
  return data ?? [];
}

/** Mark a run's catch-up as queued, once; whether this pass did. */
export async function claimCatchUpRun(run, now) {
  const { data, error } = await supabaseAdmin
    .from('tracking_runs')
    .update({ catch_up_at: now.toISOString() })
    .eq('id', run.id)
    .is('catch_up_at', null)
    .select('id');
  if (error) throw new Error(`claim catch-up: ${error.message}`);
  return (data ?? []).length > 0;
}

/**
 * One catch-up pass: each of today's finished runs, once, over
 * CATCH_UP_AFTER_MS after it finished. Never in the quiet UTC hours: the
 * day's answers count by UTC day, and a pass that crossed midnight would
 * ask cells of a day already over (tracking-schedule.js).
 *
 * @param {{
 *   now?: Date,
 *   queue: (brandId: string, catchUp: object) => Promise<void>,
 *   listRuns?: typeof listCatchUpRuns,
 *   claimRun?: typeof claimCatchUpRun,
 *   state?: typeof brandCatchUpState,
 * }} deps
 */
export async function runCatchUpPass({
  now = new Date(),
  queue,
  listRuns = listCatchUpRuns,
  claimRun = claimCatchUpRun,
  state = brandCatchUpState,
}) {
  const stats = { runs: 0, queued: 0, busy: 0, stopped: 0, failed: 0 };
  if (QUIET_UTC_HOURS.has(now.getUTCHours())) return stats;
  const runs = await listRuns(now);
  stats.runs = runs.length;
  const orgPlanCache = {};
  for (const run of runs) {
    try {
      const go = await state(run.brand_id, orgPlanCache);
      if (go === 'busy') {
        stats.busy++;
        continue;
      }
      if (!(await claimRun(run, now))) continue;
      if (go === 'stop') {
        stats.stopped++;
        continue;
      }
      await queue(run.brand_id, { kind: 'day', askedBefore: run.started_at });
      stats.queued++;
    } catch (err) {
      stats.failed++;
      logger.error({ err, brandId: run.brand_id }, '[catch-up] day pass not queued');
    }
  }
  return stats;
}

/** Drop the empty cells kept over KEEP_DAYS ago (the nightly cleanup). */
export async function cleanupOldMisses(now = new Date()) {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 24 * 60 * MINUTE_MS);
  const { error } = await supabaseAdmin
    .from('tracking_cell_misses')
    .delete()
    .lt('day', cutoff.toISOString().slice(0, 10));
  if (error) logger.error({ err: error }, '[catch-up] old empty cells not cleaned up');
}
