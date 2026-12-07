/**
 * Brands with a volume analysis in flight in this process. The work outlives
 * the request that starts it, so nothing else would stop a double-click from
 * starting a second pass over the same prompts.
 *
 * Shared by every way a run starts (routes/volumes.js, and the first run
 * after a purchase in routes/internal-trigger-tracking.js), so the Prompts
 * page's status read (GET /api/volumes/status) sees each of them: a run it
 * doesn't see shows Analyze, and a click there starts a second, paid run.
 */
const runningBrands = new Map();

/**
 * Claim the brand, or report that someone already holds it. Claiming and
 * testing are one step on purpose: a check followed by an await leaves a gap
 * two clicks can both pass through.
 */
export function claimVolumeAnalysis(brandId) {
  if (runningBrands.has(brandId)) return false;
  runningBrands.set(brandId, { done: 0, total: 0 });
  return true;
}

export function trackVolumeProgress(brandId, progress) {
  if (runningBrands.has(brandId)) runningBrands.set(brandId, progress);
}

export function releaseVolumeAnalysis(brandId) {
  runningBrands.delete(brandId);
}

/** The brand's run in flight, `{ done, total }`, or undefined. */
export function liveVolumeAnalysis(brandId) {
  return runningBrands.get(brandId);
}
