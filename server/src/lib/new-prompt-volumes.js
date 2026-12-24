import supabaseAdmin from '../config/supabase.js';
import { brandStopReasons } from './active-subscriptions.js';
import { selectInChunks } from './chunked-in.js';
import { isDataForSeoConfigured } from './dataforseo.js';
import { recordJobUnits } from './automation-jobs.js';
import { logger } from './logger.js';
import { sweepBudgetCheck } from './sweep-ai-budget.js';
import { analyzeBrandVolumes } from './volume-analysis.js';
import {
  claimVolumeAnalysis,
  releaseVolumeAnalysis,
  trackVolumeProgress,
} from './volume-claims.js';

/**
 * A prompt added after a brand's setup gets its keyword analysis within
 * minutes, not at the nightly sweep (owner, 2026-12-14): the analysis reads
 * the prompt's intent, which is its funnel stage on the Prompts page, and its
 * keywords, which are its Demand. Typed, pasted, imported, from Chat or MCP,
 * a prompt otherwise showed no stage and "Not enough data" until the next
 * morning.
 *
 * Two ways in, both the analysis the end of setup runs (only the prompts
 * with none), outside the volume quota as that one and the nightly sweep
 * are:
 *   - queueNewPromptVolumes: the web app asks for it once it has saved
 *     prompts (POST /api/internal/new-prompt-volumes). The run starts
 *     NEW_PROMPT_DELAY_MS after the last ask for the brand, so prompts added
 *     one at a time make one run. The brand is claimed from the first ask,
 *     so the Prompts page sees it going and fills the stages in when it ends.
 *   - sweepNewPromptVolumes, every ten minutes: the active prompts added in
 *     the last NEW_PROMPT_WINDOW_MS with no analysis, for any way in that
 *     didn't ask, or whose ask was lost. Older ones are the nightly sweep's.
 * Never for a demo or paused brand (one staff stopped is paused too, 00624),
 * nor a workspace whose plan ended (brandStopReasons).
 */

/** How long after the last ask a brand's run starts. */
export const NEW_PROMPT_DELAY_MS = 30_000;
/** How far back the ten-minute sweep looks for a prompt with no analysis. */
export const NEW_PROMPT_WINDOW_MS = 2 * 86_400_000;
/** Prompts a sweep analyzes at most, so ten minutes' model spend has a ceiling. */
export const SWEEP_PROMPT_LIMIT = 500;

/** Rows a page of recent prompts reads. */
const PAGE_SIZE = 1000;

/**
 * The active prompts added since `since` with no analysis yet, counted per
 * brand.
 *
 * @returns {Promise<Map<string, number>>}
 */
export async function newPromptsWithoutAnalysis(since) {
  const prompts = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabaseAdmin
      .from('prompts')
      .select('id, prompt_sets!inner(brand_id)')
      .eq('is_active', true)
      .gte('created_at', since)
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`recent prompts read: ${error.message}`);
    prompts.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  if (prompts.length === 0) return new Map();

  const { data: analyzed, error } = await selectInChunks(
    prompts.map((prompt) => prompt.id),
    (chunk) => supabaseAdmin.from('prompt_volumes').select('prompt_id').in('prompt_id', chunk),
  );
  if (error) throw new Error(`prompt volumes read: ${error.message}`);
  const done = new Set((analyzed ?? []).map((row) => row.prompt_id));

  const missing = new Map();
  for (const prompt of prompts) {
    if (done.has(prompt.id)) continue;
    const brandId = prompt.prompt_sets?.brand_id;
    if (brandId) missing.set(brandId, (missing.get(brandId) ?? 0) + 1);
  }
  return missing;
}

/** Each brand's workspace, for the sweep's per-workspace check. */
async function orgsOfBrands(brandIds) {
  const { data, error } = await selectInChunks(brandIds, (chunk) =>
    supabaseAdmin.from('brands').select('id, organization_id').in('id', chunk),
  );
  if (error) throw new Error(`brands read: ${error.message}`);
  return new Map((data ?? []).map((brand) => [brand.id, brand.organization_id]));
}

const defaultDeps = {
  configured: isDataForSeoConfigured,
  orgsOf: orgsOfBrands,
  jobCheck: () => sweepBudgetCheck('[volumes]', { job: 'demand_analysis' }),
  record: recordJobUnits,
  stopReasons: brandStopReasons,
  newPrompts: newPromptsWithoutAnalysis,
  analyze: analyzeBrandVolumes,
  claim: claimVolumeAnalysis,
  track: trackVolumeProgress,
  release: releaseVolumeAnalysis,
};

/** Brands asked for and not started yet: their timer, and whether they hold the claim. */
const waiting = new Map();

/** The brand's run: its prompts with no analysis, then the claim given back. */
async function runBrand(brandId, deps) {
  try {
    const results = await deps.analyze(brandId, {
      onlyMissing: true,
      onProgress: (progress) => deps.track(brandId, progress),
    });
    return (results ?? []).filter((result) => !result.error).length;
  } finally {
    deps.release(brandId);
  }
}

/**
 * Analyze the brand's new prompts NEW_PROMPT_DELAY_MS after the last ask.
 * Claims the brand at once when no run holds it, so the Prompts page shows
 * the analysis from the first ask; one already running leaves the new
 * prompts to the ten-minute sweep.
 *
 * @returns {Promise<{ queued: true } | { queued: false, reason: string }>}
 */
export async function queueNewPromptVolumes(
  brandId,
  { delayMs = NEW_PROMPT_DELAY_MS, deps = defaultDeps } = {},
) {
  if (!deps.configured()) return { queued: false, reason: 'off' };
  const reason = (await deps.stopReasons([brandId], { paused: true }))(brandId);
  if (reason) return { queued: false, reason };

  const asked = waiting.get(brandId);
  if (asked) clearTimeout(asked.timer);
  const held = asked?.held || deps.claim(brandId);
  const timer = setTimeout(() => {
    waiting.delete(brandId);
    if (!held && !deps.claim(brandId)) {
      logger.info({ brandId }, '[volumes] new prompts left to the sweep: a run holds the brand');
      return;
    }
    runBrand(brandId, deps)
      .then((analyzed) => logger.info({ brandId, analyzed }, '[volumes] new prompts analyzed'))
      .catch((err) => logger.error({ err, brandId }, '[volumes] new prompts run failed'));
  }, delayMs);
  timer.unref?.();
  waiting.set(brandId, { timer, held });
  return { queued: true };
}

let sweeping = false;

/**
 * Every ten minutes: the brands whose recent prompts have no analysis, the
 * most first, up to `limit` prompts. A brand asked for already, or with a
 * run in flight, is skipped: its run is coming, or the next sweep has it.
 *
 * @returns {Promise<{ analyzed: number, brands: number, deferred: number, busy: number, skipped: number, failed: number } | { skipped: 'off' | 'running' }>}
 */
export async function sweepNewPromptVolumes({
  now = Date.now(),
  limit = SWEEP_PROMPT_LIMIT,
  deps = defaultDeps,
} = {}) {
  if (!deps.configured()) return { skipped: 'off' };
  // A sweep longer than ten minutes isn't joined by the next.
  if (sweeping) return { skipped: 'running' };
  sweeping = true;
  const outcome = { analyzed: 0, brands: 0, deferred: 0, busy: 0, skipped: 0, failed: 0 };
  try {
    const missing = await deps.newPrompts(new Date(now - NEW_PROMPT_WINDOW_MS).toISOString());
    if (missing.size === 0) return outcome;
    const reasonOf = await deps.stopReasons([...missing.keys()], { paused: true });
    const due = [...missing]
      .filter(([brandId]) => !reasonOf(brandId) && !waiting.has(brandId))
      .sort((a, b) => b[1] - a[1]);

    // A workspace whose demand analysis staff turned off or capped, or
    // whose AI budget is used up, waits (scale plan PR 6 and 7).
    const orgOf = due.length > 0 ? await deps.orgsOf(due.map(([brandId]) => brandId)) : new Map();
    const skip = deps.jobCheck();

    let budget = limit;
    for (const [brandId, count] of due) {
      const orgId = orgOf.get(brandId);
      if (!orgId || (await skip(orgId))) {
        outcome.skipped += 1;
        continue;
      }
      if (count > budget) {
        outcome.deferred += 1;
        continue;
      }
      if (!deps.claim(brandId)) {
        outcome.busy += 1;
        continue;
      }
      budget -= count;
      try {
        const analyzed = await runBrand(brandId, deps);
        outcome.analyzed += analyzed;
        await deps.record(orgId, 'demand_analysis', analyzed);
        outcome.brands += 1;
      } catch (err) {
        outcome.failed += 1;
        logger.error({ err, brandId }, '[volumes] new prompts sweep failed for brand');
      }
    }
    if (due.length > 0) logger.info({ ...outcome, due: due.length }, '[volumes] new prompts sweep');
    return outcome;
  } finally {
    sweeping = false;
  }
}
