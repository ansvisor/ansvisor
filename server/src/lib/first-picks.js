/**
 * The prompts picked on a brand's first day, and its first 25, asked within
 * a minute.
 *
 * Setup is two steps now (brand, competitors; owner, 2026-12-27): it ends on
 * Prompt Suggestions with nothing tracked yet, and tracking starts with the
 * first prompt picked there, not at the next nightly run. The web app says so
 * each time it saves prompts (POST /api/internal/new-prompt-volumes with
 * `firstPicks`); the picks made close together go in one run,
 * FIRST_PICKS_DELAY_MS after the last.
 *
 * The first of these is the brand's first run (first-run.js): every prompt
 * tracked by then, with what a first run sets off. Later ones ask only the
 * prompts with no answers yet. Until the brand's first day is over
 * (isFirstDay), at most FIRST_PICKS_RUNS more runs. After it, only for the
 * picks of Prompt Suggestions (`untilGoal`; owner, 2026-12-29), whose bar
 * counts a brand's first FIRST_PICKS_GOAL prompts for FIRST_PICKS_DAYS days:
 * while it tracks no more than those, at most FIRST_PICKS_GOAL_RUNS runs in
 * all. One answer a day (answered-today.js) holds as for any run, so nothing
 * is asked that the plan's daily answers don't cover. The nightly run has
 * whatever is left.
 */

import supabaseAdmin from '../config/supabase.js';
import { brandStopReasons } from './active-subscriptions.js';
import { readActivePrompts } from './active-prompts.js';
import { selectInChunks } from './chunked-in.js';
import { isFirstDay } from './first-run-rollups.js';
import { startFirstRun } from './first-run.js';
import { createJob } from './job-manager.js';
import { logger } from './logger.js';

/** How long after the last pick its run starts: long enough to pick a few more. */
export const FIRST_PICKS_DELAY_MS = 30_000;

/** Runs after the first one on the first day, so swapping prompts can't ask without end. */
export const FIRST_PICKS_RUNS = 6;

/** The first prompts a new brand is led to pick, and for how long (web/src/lib/onboarding/first-prompts.ts). */
export const FIRST_PICKS_GOAL = 25;
export const FIRST_PICKS_DAYS = 14;

/** The same guard over those days, the first day's runs included. */
export const FIRST_PICKS_GOAL_RUNS = 12;

/** Brand id → its next run: the timer, and whether a pick toward the first 25 is in it. */
const waiting = new Map();

const DAY_MS = 24 * 60 * 60 * 1000;

/** The ids of the brand's active prompts. */
async function activePromptIds(brandId) {
  const { data: sets, error } = await supabaseAdmin
    .from('prompt_sets')
    .select('id')
    .eq('brand_id', brandId);
  if (error) throw new Error(`prompt sets: ${error.message}`);
  if (!sets?.length) return [];
  const read = await readActivePrompts(
    supabaseAdmin,
    sets.map((set) => set.id),
  );
  if (read.error) throw new Error(`prompts: ${read.error.message}`);
  return (read.data ?? []).map((prompt) => prompt.id);
}

/** Those among `ids` with no answer yet. */
async function withoutAnswers(brandId, ids) {
  const { data, error } = await selectInChunks(ids, (chunk) =>
    supabaseAdmin
      .from('prompt_results')
      .select('prompt_id')
      .eq('brand_id', brandId)
      .in('prompt_id', chunk),
  );
  if (error) throw new Error(`answers: ${error.message}`);
  const answered = new Set((data ?? []).map((row) => row.prompt_id));
  return ids.filter((id) => !answered.has(id));
}

/** How many runs of later picks the brand had. */
async function laterRuns(brandId) {
  const { count, error } = await supabaseAdmin
    .from('jobs')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brandId)
    .eq('type', 'tracking')
    .contains('data', { firstPicks: true });
  if (error) throw new Error(`jobs: ${error.message}`);
  return count ?? 0;
}

async function brandCreatedAt(brandId) {
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('created_at')
    .eq('id', brandId)
    .single();
  if (error) throw new Error(`brand: ${error.message}`);
  return new Date(data.created_at).toISOString();
}

const defaultDeps = {
  stopReasons: brandStopReasons,
  isFirstDay,
  activePromptIds,
  withoutAnswers,
  laterRuns,
  brandCreatedAt,
  startFirstRun,
  createJob,
};

/**
 * Starts the run the brand's picks are due, if any. Resolves to the job to
 * run, or why there is none.
 *
 * @param {string} brandId
 * @param {typeof defaultDeps} [deps]
 * @param {{ untilGoal?: boolean, now?: number }} [opts]
 * @returns {Promise<{ jobId: string, priority: boolean } | { skipped: string }>}
 */
export async function runFirstPicks(
  brandId,
  deps = defaultDeps,
  { untilGoal = false, now = Date.now() } = {},
) {
  // A demo brand, a paused one or a plan that ended starts nothing.
  const reason = (await deps.stopReasons([brandId], { paused: true }))(brandId);
  if (reason) return { skipped: reason };
  const firstDay = await deps.isFirstDay(brandId);
  if (!firstDay && !untilGoal) return { skipped: 'not_first_day' };
  const createdAt = await deps.brandCreatedAt(brandId);
  if (!firstDay && now - Date.parse(createdAt) >= FIRST_PICKS_DAYS * DAY_MS) {
    return { skipped: 'not_new' };
  }
  // Picked and taken off again: a run of nothing would pass for the first one.
  const ids = await deps.activePromptIds(brandId);
  if (ids.length === 0) return { skipped: 'no_prompts' };
  if (!firstDay && ids.length > FIRST_PICKS_GOAL) return { skipped: 'past_goal' };

  // Any full run since the brand was made is its first: this starts it, or finds it.
  const { job, created } = await deps.startFirstRun({
    brandId,
    since: createdAt,
  });
  if (created) return { jobId: job.id, priority: true };

  const left = await deps.withoutAnswers(brandId, ids);
  if (left.length === 0) return { skipped: 'answered' };
  const runs = firstDay ? FIRST_PICKS_RUNS : FIRST_PICKS_GOAL_RUNS;
  if ((await deps.laterRuns(brandId)) >= runs) return { skipped: 'enough_runs' };
  const later = await deps.createJob({
    type: 'tracking',
    brandId,
    data: { brandId, promptIds: left, immediate: true, firstPicks: true },
    maxAttempts: 3,
  });
  return { jobId: later.id, priority: false };
}

/**
 * Asks for the run of the brand's picks FIRST_PICKS_DELAY_MS after the last
 * ask; `untilGoal` once asked stays with it. `run` starts a job (job-runner.js's runTrackingJob). Never throws; an
 * ask lost to a restart is the nightly run's.
 *
 * @param {string} brandId
 * @param {{ run: (jobId: string, options: { priority: boolean }) => void, untilGoal?: boolean, delayMs?: number, deps?: object }} opts
 */
export function queueFirstPicks(
  brandId,
  { run, untilGoal = false, delayMs = FIRST_PICKS_DELAY_MS, deps = defaultDeps },
) {
  const before = waiting.get(brandId);
  clearTimeout(before?.timer);
  const toGoal = untilGoal || before?.untilGoal === true;
  const timer = setTimeout(() => {
    waiting.delete(brandId);
    runFirstPicks(brandId, deps, { untilGoal: toGoal })
      .then((outcome) => {
        if (!outcome.jobId) return;
        run(outcome.jobId, { priority: outcome.priority });
        logger.info({ brandId, ...outcome }, '[first-picks] run started');
      })
      .catch((err) => logger.error({ err, brandId }, '[first-picks] run failed to start'));
  }, delayMs);
  timer.unref?.();
  waiting.set(brandId, { timer, untilGoal: toGoal });
}
