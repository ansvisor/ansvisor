import { activeOrgFilter } from './active-subscriptions.js';
import { isDataForSeoConfigured } from './dataforseo.js';
import { logger } from './logger.js';
import { listDailyTrackingBrands } from './tracking-brands.js';
import { recordJobUnits } from './automation-jobs.js';
import { sweepBudgetCheck } from './sweep-ai-budget.js';
import {
  analyzeBrandVolumes,
  getVolumeProgress,
  oldestVolumeFetch,
  refreshBrandVolumes,
} from './volume-analysis.js';
import {
  claimVolumeAnalysis,
  releaseVolumeAnalysis,
  trackVolumeProgress,
} from './volume-claims.js';

/**
 * Each tracked prompt's keyword analysis kept there and fresh by the nightly
 * run (2026-12-14), with no one pressing Analyze: users see a prompt's demand
 * as a level, never as a count of searches, and the analysis behind it is
 * ours to keep current. The priority score, the content opportunities and
 * the sorts read the same rows.
 *
 * Every night, for the brands the daily run tracks (active, not demo) whose
 * workspace is subscribed:
 *   - the active prompts with no analysis yet get one (a model call each for
 *     the keywords, then one DataForSEO request per brand), up to
 *     NIGHTLY_PROMPT_LIMIT prompts a night, the brand with the most first;
 *   - so do those analyzed before the prompt's own keywords were (00626,
 *     owner 2026-12-14): their keywords were the category's, and the Demand
 *     bars now count the prompt's own. Counted in the same limit, so a
 *     night's model spend keeps its ceiling, and done brand by brand until
 *     none is left: the rows still to do are the ones without them;
 *   - a brand whose oldest analysis was fetched over STALE_DAYS ago has its
 *     Google volumes read again (no model call: one request per 1,000
 *     keywords).
 * Outside the volume quota, like the analysis at the end of a brand's setup:
 * nobody asked for this run. A brand with a run in flight (volume-claims.js)
 * is left for the next night. Neither is the model asked for a workspace
 * whose AI budget is used up (`budgetSpent`, read once per workspace a
 * run): its new prompts wait, outside tonight's limit; its old volumes are
 * still read again (no model call). A workspace whose demand analysis staff
 * turned off, or whose monthly cap is reached (scale plan PR 6), gets
 * neither tonight; the prompts analyzed count toward its cap.
 */

/** Volumes this old are read again; the Prompts page counts them a level less (STALE_DAYS in web/src/lib/volume-estimate.ts). */
export const STALE_DAYS = 183;
/** Prompts analyzed a night, so a night's model spend has a ceiling. A brand holds at most 1,000. */
export const NIGHTLY_PROMPT_LIMIT = 2000;

const DAY_MS = 86_400_000;

const defaultDeps = {
  configured: isDataForSeoConfigured,
  listBrands: listDailyTrackingBrands,
  activeOrgs: activeOrgFilter,
  progress: getVolumeProgress,
  oldestFetch: oldestVolumeFetch,
  analyze: analyzeBrandVolumes,
  refresh: refreshBrandVolumes,
  claim: claimVolumeAnalysis,
  track: trackVolumeProgress,
  release: releaseVolumeAnalysis,
};

/**
 * @returns {Promise<{ analyzed: number, refreshed: number, deferred: number, busy: number, failed: number } | { skipped: 'off' }>}
 *   analyzed: prompts given an analysis, a new one or one made again;
 *   refreshed: brands read again;
 *   deferred: brands whose new prompts didn't fit tonight's limit; busy:
 *   brands with a run in flight; failed: brands whose read or run threw.
 */
export async function sweepPromptVolumes({
  now = Date.now(),
  limit = NIGHTLY_PROMPT_LIMIT,
  deps = defaultDeps,
  budgetSpent = sweepBudgetCheck('[volumes]', { job: 'demand_analysis' }),
  record = recordJobUnits,
} = {}) {
  // Without DataForSEO (a self-hosted install without its keys) every run
  // would fail at the lookup, after paying for the keywords.
  if (!deps.configured()) return { skipped: 'off' };

  const outcome = { analyzed: 0, refreshed: 0, deferred: 0, busy: 0, failed: 0 };
  const { data: brands, error } = await deps.listBrands();
  if (error) throw new Error(error.message);
  if (!brands?.length) return outcome;

  const subscribed = await deps.activeOrgs(brands.map((b) => b.organization_id));
  const staleBefore = now - STALE_DAYS * DAY_MS;

  const due = [];
  for (const brand of brands) {
    if (!subscribed(brand.organization_id)) continue;
    try {
      const { total, analyzed, outdated = 0 } = await deps.progress(brand.id);
      if (total === 0) continue;
      // New prompts, and those whose analysis is made again (00626).
      const missing = Math.max(0, total - analyzed) + outdated;
      const oldest = analyzed > outdated ? await deps.oldestFetch(brand.id) : null;
      const stale = oldest !== null && Date.parse(oldest) < staleBefore;
      if (missing > 0 || stale) {
        due.push({ id: brand.id, org: brand.organization_id, missing, stale });
      }
    } catch (err) {
      outcome.failed += 1;
      logger.error({ err, brandId: brand.id }, '[volumes] nightly read failed for brand');
    }
  }

  // The most prompts first, so a large brand isn't left behind night after
  // night by the small ones that fill the limit before it.
  due.sort((a, b) => b.missing - a.missing);

  let budget = limit;
  for (const brand of due) {
    let missing = brand.missing;
    const stop = await budgetSpent(brand.org);
    // Off or capped for the workspace: nothing tonight.
    if (stop === 'off' || stop === 'cap') continue;
    // The model's keywords wait while the workspace's AI budget is used up.
    if (missing > 0 && stop) {
      missing = 0;
      if (!brand.stale) continue;
    }
    if (missing > budget) {
      outcome.deferred += 1;
      missing = 0;
      if (!brand.stale) continue;
    }
    if (!deps.claim(brand.id)) {
      outcome.busy += 1;
      continue;
    }
    try {
      // Read again first, then the new prompts: they are fetched tonight
      // either way, and a refresh after them would look them up twice.
      if (brand.stale) {
        await deps.refresh(brand.id);
        outcome.refreshed += 1;
      }
      if (missing > 0) {
        budget -= missing;
        const results = await deps.analyze(brand.id, {
          onlyMissing: true,
          outdated: true,
          onProgress: (progress) => deps.track(brand.id, progress),
        });
        const analyzed = (results ?? []).filter((r) => !r.error).length;
        outcome.analyzed += analyzed;
        await record(brand.org, 'demand_analysis', analyzed);
      }
    } catch (err) {
      outcome.failed += 1;
      logger.error({ err, brandId: brand.id }, '[volumes] nightly run failed for brand');
    } finally {
      deps.release(brand.id);
    }
  }

  logger.info({ ...outcome, due: due.length }, '[volumes] nightly sweep finished');
  return outcome;
}
