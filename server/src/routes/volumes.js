import { Router } from 'express';
import { requireFeature, getVolumeQuotaStatus, PlanLimitError } from '../lib/plan-guard.js';
import supabaseAdmin from '../config/supabase.js';
import { selectInChunks } from '../lib/chunked-in.js';
import { MANAGER_ROLES, allowRole, assertBrandAccess } from '../lib/access.js';
import { mapVolumeRow, analyzeBrandVolumes, getVolumeProgress } from '../lib/volume-analysis.js';
import {
  claimVolumeAnalysis,
  liveVolumeAnalysis,
  releaseVolumeAnalysis,
  trackVolumeProgress,
} from '../lib/volume-claims.js';
import logger from '../lib/logger.js';

const router = Router();

/** Volumes are bought from DataForSEO per prompt: admins and managers ask for them (2026-11-03). */
const VOLUMES_REFUSAL = 'Only admins and managers can analyze search volumes.';

/** PostgREST answers an un-ranged select with at most this many rows. */
const PROMPTS_PAGE = 1000;

/**
 * Every prompt in these sets, a page at a time. One plain select stopped at
 * PostgREST's 1000 rows, so a brand past 1000 prompts got no volumes for the
 * rest and Tracked Prompts showed "Not enough data" for them, newest first.
 *
 * @returns {Promise<{ data: object[] | null, error: object | null }>}
 */
async function readBrandPrompts(setIds) {
  const rows = [];
  for (let from = 0; ; from += PROMPTS_PAGE) {
    const { data, error } = await supabaseAdmin
      .from('prompts')
      .select('id, text, category, prompt_set_id')
      .in('prompt_set_id', setIds)
      .order('id', { ascending: true })
      .range(from, from + PROMPTS_PAGE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PROMPTS_PAGE) return { data: rows, error: null };
  }
}

/**
 * POST /api/volumes/bootstrap
 * The one automatic run a brand gets, at the end of its setup.
 *
 * Tracking starts the moment setup finishes, so Cloro is already scraping
 * while the user watches. Volumes were only ever started from the Stripe
 * success route, which meant a paying org's first brand got them and every
 * brand added afterwards got nothing until someone ran an analysis by hand.
 *
 * Outside any quota: the user did not ask for this run. What bounds it is
 * `analyzed`: a brand with volumes has already had its run, so the endpoint
 * declines. From then on the nightly sweep (volume-sweep.js) analyzes new
 * prompts and refreshes old ones; nobody starts or refreshes an analysis by
 * hand, so POST /analyze, /analyze-batch and /refresh are gone (2026-12-14).
 */
router.post('/bootstrap', requireFeature('prompt_volumes'), async (req, res) => {
  try {
    const { brandId, locationCode, languageCode } = req.body;

    if (!brandId) {
      return res.status(400).json({ error: 'brandId is required' });
    }

    await assertBrandAccess(brandId, req.user.id);
    if (!(await allowRole(res, req.user.id, MANAGER_ROLES, VOLUMES_REFUSAL, 'prompts'))) return;

    // Claim before reading the counts, not after: the read is awaited, and a
    // check that finishes before the claim leaves a gap two calls can both
    // pass through — which for a free run means paying DataForSEO twice.
    if (!claimVolumeAnalysis(brandId)) {
      return res.status(202).json({ started: 0, running: true });
    }

    let total;
    try {
      const progress = await getVolumeProgress(brandId);
      total = progress.total;
      if (progress.analyzed > 0 || total === 0) {
        releaseVolumeAnalysis(brandId);
        return res.json({ started: 0, running: false });
      }
    } catch (err) {
      releaseVolumeAnalysis(brandId);
      throw err;
    }

    analyzeBrandVolumes(brandId, {
      locationCode,
      languageCode,
      onlyMissing: true,
      onProgress: (progress) => trackVolumeProgress(brandId, progress),
    })
      .then((results) => {
        const successCount = results.filter((r) => !r.error).length;
        logger.info(
          { brandId, analyzed: successCount, of: results.length },
          'volume bootstrap finished',
        );
      })
      .catch((err) => {
        logger.error({ err, brandId }, 'volume bootstrap failed');
      })
      .finally(() => releaseVolumeAnalysis(brandId));

    return res.status(202).json({ started: total, running: true });
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return res.status(error.statusCode).json({
        success: false,
        error: 'quota_exceeded',
        message: error.message,
      });
    }
    logger.error({ err: error }, 'volume bootstrap error');
    return res.status(error.status || 500).json({
      error: 'Failed to start volume analysis',
      details: error.message,
    });
  }
});

/**
 * GET /api/volumes/status/:brandId
 * Progress of a running analysis: { running, total, analyzed, done }.
 *
 * `done` is what the page counts against: during a run it is the number of
 * prompts whose keywords have been worked out, which is where the minutes go.
 * `analyzed` stays the number of rows on disk, which only moves at the end.
 *
 * `running` is per-process, so a server restart mid-run reports false while
 * rows are still being written. The client treats that as "stopped" and shows
 * what actually landed, which is the honest reading — the counts come from the
 * table either way.
 */
// Reads only: a workspace whose plan ended still sees what was analyzed.
const readVolumes = requireFeature('prompt_volumes', { readOnly: true });
router.get('/status/:brandId', readVolumes, async (req, res) => {
  try {
    const { brandId } = req.params;
    await assertBrandAccess(brandId, req.user.id);

    const { total, analyzed } = await getVolumeProgress(brandId);
    const live = liveVolumeAnalysis(brandId);

    // While a run is going, `analyzed` counts rows that are all written at the
    // very end — it would read 0 for the whole wait and then jump to the total.
    // The live counter tracks the work itself, so it moves throughout.
    return res.json({
      running: Boolean(live),
      total: live?.total || total,
      analyzed,
      done: live ? live.done : analyzed,
    });
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return res.status(error.statusCode).json({
        success: false,
        error: 'quota_exceeded',
        message: error.message,
      });
    }
    logger.error({ err: error }, 'volume status error');
    return res.status(error.status || 500).json({ error: 'Failed to read volume status' });
  }
});

/**
 * GET /api/volumes/brand/:brandId
 */
router.get('/brand/:brandId', async (req, res) => {
  try {
    const { brandId } = req.params;
    await assertBrandAccess(brandId, req.user.id);

    const { data: promptSets, error: psError } = await supabaseAdmin
      .from('prompt_sets')
      .select('id')
      .eq('brand_id', brandId);

    if (psError) {
      req.log.error({ err: psError, brandId }, 'fetch prompt sets error');
      return res.status(500).json({
        error: 'Failed to fetch prompt sets',
        details: psError.message,
      });
    }

    if (!promptSets || promptSets.length === 0) {
      return res.json({ volumes: [] });
    }

    const setIds = promptSets.map((ps) => ps.id);

    const { data: prompts, error: pError } = await readBrandPrompts(setIds);

    if (pError) {
      req.log.error({ err: pError, brandId }, 'fetch prompts error');
      return res.status(500).json({ error: 'Failed to fetch prompts', details: pError.message });
    }

    if (!prompts || prompts.length === 0) {
      return res.json({ volumes: [] });
    }

    const promptIds = prompts.map((p) => p.id);

    // Chunked because this is the one filter that scales with the brand: the
    // largest brand's 402 prompts made a 15,792-character URL that the edge
    // rejected about a quarter of the time, and the page lost its volume and
    // competition columns whenever it did (see lib/chunked-in.js).
    const { data: volumes, error: vError } = await selectInChunks(promptIds, (chunk) =>
      supabaseAdmin.from('prompt_volumes').select('*').in('prompt_id', chunk),
    );

    if (vError) {
      req.log.error({ err: vError, brandId, promptCount: promptIds.length }, 'fetch volumes error');
      return res.status(500).json({ error: 'Failed to fetch volumes', details: vError.message });
    }

    // Ordering moved off the query now that rows arrive per chunk.
    // `est_ai_volume` is NOT NULL, so this reproduces the previous
    // `.order('est_ai_volume', { ascending: false })` exactly.
    volumes.sort((a, b) => b.est_ai_volume - a.est_ai_volume);

    const promptMap = {};
    for (const p of prompts) {
      promptMap[p.id] = { text: p.text, category: p.category };
    }

    const enriched = (volumes || []).map((v) => ({
      ...mapVolumeRow(v),
      promptText: promptMap[v.prompt_id]?.text || '',
      promptCategory: promptMap[v.prompt_id]?.category || '',
    }));

    // Read-only once the plan has ended (2026-10-27): the volumes still come
    // back, with a quota of nothing left.
    const quota = await getVolumeQuotaStatus(req.user.id, { readOnly: true });

    return res.json({ volumes: enriched, quota });
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return res.status(error.statusCode).json({
        success: false,
        error: 'plan_limit',
        message: error.message,
      });
    }
    req.log.error({ err: error }, 'fetch volumes error');
    return res.status(error.status || 500).json({
      error: 'Failed to fetch volume data',
      details: error.message,
    });
  }
});

export default router;
