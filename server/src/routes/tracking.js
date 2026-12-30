import { Router } from 'express';
import { createJob, getJob, cancelJob } from '../lib/job-manager.js';
import { runTrackingJob } from '../lib/job-runner.js';
import supabaseAdmin from '../config/supabase.js';
import {
  askedEnoughToday,
  enforceOnDemandTrackingQuota,
  TrackingQuotaError,
} from '../lib/tracking-quota.js';
import { splitByRoom } from '../lib/on-demand-ceiling.js';
import { readActivePrompts } from '../lib/active-prompts.js';
import { runPromptsFor, weeklyTrackingAllowed } from '../lib/weekly-tracking.js';
import { trackingZoneOf } from '../lib/tracking-schedule.js';
import { MANAGER_ROLES, allowRole, assertBrandAccess, assertRole } from '../lib/access.js';
import { selectInChunks } from '../lib/chunked-in.js';
import { readActivePrompts } from '../lib/active-prompts.js';
import { utcDayStart } from '../lib/answered-today.js';

const router = Router();

/**
 * The brand, once the caller may reach it (lib/access.js); else its refusal,
 * answered in this router's shape, and null. `columns`: more of its columns.
 */
async function brandFor(res, brandId, userId, columns) {
  try {
    const { brand } = await assertBrandAccess(brandId, userId, columns ? { columns } : {});
    return brand;
  } catch (err) {
    if (!err.status) throw err;
    res.status(err.status).json({
      success: false,
      message: err.message,
      ...(err.code ? { code: err.code } : {}),
    });
    return null;
  }
}

/** Of these prompts of the brand, the ids with an answer since `since` (null: ever). */
async function answeredIds(brandId, promptIds, since) {
  const { data, error } = await selectInChunks(promptIds, (chunk) => {
    const query = supabaseAdmin
      .from('prompt_results')
      .select('prompt_id')
      .eq('brand_id', brandId)
      .in('prompt_id', chunk);
    return since ? query.gte('created_at', since) : query;
  });
  if (error) throw error;
  return new Set((data || []).map((row) => row.prompt_id));
}

/**
 * The prompts a full run of the brand would ask now: active, due today and
 * without an answer today. For a workspace whose day has a limit
 * (on-demand-ceiling.js).
 */
async function promptsLeftToday(brand, org) {
  const { data: sets, error: setsError } = await supabaseAdmin
    .from('prompt_sets')
    .select('id')
    .eq('brand_id', brand.id);
  if (setsError) throw setsError;
  if (!sets?.length) return [];
  const { data: active, error } = await readActivePrompts(
    supabaseAdmin,
    sets.map((set) => set.id),
  );
  if (error) throw error;
  const due = runPromptsFor(active, {
    fullRun: true,
    allowed: weeklyTrackingAllowed(org?.plan, org?.weekly_tracking),
    zone: trackingZoneOf(brand),
    now: new Date(),
  });
  const answered = await answeredIds(
    brand.id,
    due.map((prompt) => prompt.id),
    utcDayStart(),
  );
  return due.filter((prompt) => !answered.has(prompt.id));
}

/** Runs on demand spend the plan's tracking: admins and managers start or stop them (2026-11-03). */
const RUN_TRACKING_REFUSAL = 'Only admins and managers can run tracking.';
const STOP_TRACKING_REFUSAL = 'Only admins and managers can stop a tracking run.';

/**
 * POST /api/tracking/check
 * Body: { brandId, platformId?, promptId? }
 * Enqueues an immediate tracking job.
 */
router.post('/check', async (req, res) => {
  try {
    const { brandId, promptId } = req.body;

    if (!brandId) {
      return res.status(400).json({ success: false, message: 'brandId is required' });
    }

    // The caller's brand, and whether it is paused.
    const brand = await brandFor(res, brandId, req.user.id, 'is_active, tracking_time_zone');
    if (!brand) return;
    if (!(await allowRole(res, req.user.id, MANAGER_ROLES, RUN_TRACKING_REFUSAL, 'tracking')))
      return;

    // A paused brand spends nothing — block on-demand runs too, not just the
    // daily cron. Resume the brand to track it again.
    if (brand.is_active === false) {
      return res.status(409).json({
        success: false,
        message: 'This brand is paused. Resume it to run tracking.',
      });
    }

    // Same cloud-mode cost controls as /analyze-new — this endpoint also
    // enqueues a real (full-brand when no promptId) tracking run.
    const quota = await enforceOnDemandTrackingQuota(brandId, brand.organization_id);
    const room = quota?.room ?? null;
    // A full run is measured whole, and goes ahead only when all of it fits.
    let counted = null;
    if (room !== null && !promptId) {
      const left = await promptsLeftToday(brand, quota.org);
      if (splitByRoom(left, room).later.length > 0) throw askedEnoughToday();
      counted = left.map((prompt) => prompt.id);
    }

    const job = await createJob({
      type: 'tracking',
      brandId,
      data: {
        brandId,
        promptId: promptId || null,
        immediate: true,
        onDemand: true,
        ...(counted ? { counted } : {}),
      },
      maxAttempts: 3,
    });

    const io = req.app.get('io');
    runTrackingJob(job.id, io);

    return res.json({
      success: true,
      jobId: job.id,
      message: 'Tracking job enqueued',
    });
  } catch (error) {
    if (error instanceof TrackingQuotaError) {
      return res.status(error.statusCode).json(error.body);
    }
    req.log.error({ err: error }, 'tracking check error');
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/tracking/analyze-new
 * Body: { brandId, promptIds?, resumed? }
 * Finds prompts with no results yet and runs tracking only for those.
 * With `resumed` (prompts just resumed, which may have answers from before
 * their pause), a prompt is left out only when it has an answer today (UTC):
 * the worker skips what was already asked today, so nothing is asked twice.
 * Enforces daily on-demand limit and cooldown in cloud mode.
 */
router.post('/analyze-new', async (req, res) => {
  try {
    const { brandId, promptIds: clientPromptIds, resumed: resumedRaw } = req.body;
    // Only for the ids the client sends: resuming names its prompts.
    const resumed =
      resumedRaw === true && Array.isArray(clientPromptIds) && clientPromptIds.length > 0;
    if (!brandId) {
      return res.status(400).json({ success: false, message: 'brandId is required' });
    }

    const brand = await brandFor(res, brandId, req.user.id, 'is_active');
    if (!brand) return;
    if (!(await allowRole(res, req.user.id, MANAGER_ROLES, RUN_TRACKING_REFUSAL, 'tracking')))
      return;

    // A paused brand spends nothing — block on-demand runs too, not just the
    // daily cron. Resume the brand to track it again.
    if (brand.is_active === false) {
      return res.status(409).json({
        success: false,
        message: 'This brand is paused. Resume it to run tracking.',
      });
    }

    // Build the candidate set: either the specific IDs the client picked
    // (validated against this brand) or every active prompt for the brand.
    let candidates;

    const { data: promptSets } = await supabaseAdmin
      .from('prompt_sets')
      .select('id')
      .eq('brand_id', brandId);

    if (!promptSets || promptSets.length === 0) {
      return res.json({ success: true, newCount: 0, message: 'No prompt sets found' });
    }

    const setIds = promptSets.map((s) => s.id);

    if (Array.isArray(clientPromptIds) && clientPromptIds.length > 0) {
      // Client sent specific prompt IDs — validate they belong to this brand.
      // A bulk import sends up to 1,000, more than one `in` filter carries.
      const { data: validPrompts, error: validErr } = await selectInChunks(
        clientPromptIds,
        (chunk) =>
          supabaseAdmin
            .from('prompts')
            .select('id, regions')
            .in('prompt_set_id', setIds)
            .in('id', chunk)
            .eq('is_active', true),
      );
      if (validErr) throw validErr;

      candidates = validPrompts || [];
    } else {
      // Auto-detect: every active prompt for the brand, read in pages: one
      // PostgREST select answers at most 1,000 rows, so the prompts past the
      // first 1,000 were never asked (lib/active-prompts.js). Regions come
      // along because the day's ceiling counts a prompt once per location.
      const { data: allPrompts } = await readActivePrompts(supabaseAdmin, setIds, {
        columns: 'id, regions',
      });

      if (!allPrompts || allPrompts.length === 0) {
        return res.json({ success: true, newCount: 0, message: 'No active prompts' });
      }

      candidates = allPrompts;
    }

    // Never (re)analyze a prompt that already has results for this brand — this
    // endpoint is "analyze NEW prompts" only (full re-runs go through /check and
    // the daily scheduled job). Applying the filter to BOTH branches is what
    // stops the client from re-submitting IDs read from a stale "unanalyzed"
    // dialog while an earlier on-demand run's async webhook results are still
    // landing, which previously caused duplicate Cloro/LLM spend.
    // Resumed prompts: only an answer from today (UTC) counts, as one answer
    // a day does.
    const analyzedIds = await answeredIds(
      brandId,
      candidates.map((p) => p.id),
      resumed ? utcDayStart() : null,
    );
    const newPrompts = candidates.filter((p) => !analyzedIds.has(p.id));

    if (newPrompts.length === 0) {
      return res.json({ success: true, newCount: 0, message: 'All prompts already analyzed' });
    }

    // --- Cloud-mode subscription gate + rate limiting (shared with /check) ---
    const quota = await enforceOnDemandTrackingQuota(brandId, brand.organization_id);
    // Past the day's limit (on-demand-ceiling.js), the rest wait for the daily run.
    const { now, later } = splitByRoom(newPrompts, quota?.room ?? null);
    if (now.length === 0) throw askedEnoughToday();
    const newPromptIds = now.map((p) => p.id);

    const job = await createJob({
      type: 'tracking',
      brandId,
      data: { brandId, promptIds: newPromptIds, immediate: true, onDemand: true },
      maxAttempts: 3,
    });

    const io = req.app.get('io');
    runTrackingJob(job.id, io);

    return res.json({
      success: true,
      jobId: job.id,
      newCount: newPromptIds.length,
      ...(later.length > 0 ? { laterIds: later.map((p) => p.id) } : {}),
      message: `Analyzing ${newPromptIds.length} new prompt${newPromptIds.length !== 1 ? 's' : ''}`,
    });
  } catch (error) {
    if (error instanceof TrackingQuotaError) {
      return res.status(error.statusCode).json(error.body);
    }
    req.log.error({ err: error }, 'tracking analyze-new error');
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/tracking/unanalyzed/:brandId
 * Returns the list of active prompts that have no results yet.
 */
router.get('/unanalyzed/:brandId', async (req, res) => {
  try {
    const { brandId } = req.params;
    await assertBrandAccess(brandId, req.user.id);

    const { data: promptSets } = await supabaseAdmin
      .from('prompt_sets')
      .select('id')
      .eq('brand_id', brandId);

    if (!promptSets || promptSets.length === 0) {
      return res.json({ success: true, count: 0, prompts: [] });
    }

    const setIds = promptSets.map((s) => s.id);
    // Every active prompt, read in pages: one select answers at most 1,000
    // rows, and the rest were never listed (lib/active-prompts.js).
    const { data: allPrompts } = await readActivePrompts(supabaseAdmin, setIds, {
      columns: 'id, text, category',
    });

    if (!allPrompts || allPrompts.length === 0) {
      return res.json({ success: true, count: 0, prompts: [] });
    }

    const allPromptIds = allPrompts.map((p) => p.id);

    // In id slices: one `in` filter over every prompt of a large brand is
    // longer than the URL PostgREST takes (as analyze-new's ids are read).
    const { data: existingResults } = await selectInChunks(allPromptIds, (chunk) =>
      supabaseAdmin
        .from('prompt_results')
        .select('prompt_id')
        .eq('brand_id', brandId)
        .in('prompt_id', chunk),
    );

    const analyzedIds = new Set((existingResults || []).map((r) => r.prompt_id));
    const unanalyzed = allPrompts.filter((p) => !analyzedIds.has(p.id));

    return res.json({ success: true, count: unanalyzed.length, prompts: unanalyzed });
  } catch (error) {
    req.log.error({ err: error }, 'tracking unanalyzed error');
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/tracking/results/:brandId
 * Query: ?limit=20&offset=0&promptId=xxx&platform=chatgpt
 */
router.get('/results/:brandId', async (req, res) => {
  try {
    const { brandId } = req.params;
    const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);
    const offset = parseInt(req.query.offset || '0', 10);
    const { promptId, platform } = req.query;

    if (!(await brandFor(res, brandId, req.user.id))) return;

    let query = supabaseAdmin
      .from('prompt_results')
      .select('*', { count: 'exact' })
      .eq('brand_id', brandId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (promptId) query = query.eq('prompt_id', promptId);
    if (platform) query = query.eq('platform', platform);

    const { data, error, count } = await query;
    if (error) throw error;

    return res.json({ success: true, results: data, total: count });
  } catch (error) {
    req.log.error({ err: error }, 'tracking results error');
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/tracking/status/:brandId
 * Returns the latest check timestamps per platform.
 */
router.get('/status/:brandId', async (req, res) => {
  try {
    const { brandId } = req.params;
    await assertBrandAccess(brandId, req.user.id);

    const { data: platforms, error } = await supabaseAdmin
      .from('brand_platforms')
      .select('id, platform, is_enabled, last_checked_at, check_frequency, api_model')
      .eq('brand_id', brandId)
      .eq('is_enabled', true);

    if (error) throw error;

    return res.json({ success: true, platforms: platforms || [] });
  } catch (error) {
    req.log.error({ err: error }, 'tracking status error');
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/tracking/job/:jobId
 * Returns job state and progress for live tracking UI.
 */
router.get('/job/:jobId', async (req, res) => {
  try {
    const job = await getJob(req.params.jobId);
    if (!job) {
      return res.json({ success: true, status: 'not_found' });
    }

    await assertBrandAccess(job.brand_id, req.user.id);

    return res.json({
      success: true,
      status: job.status,
      progress: job.progress || {},
      result: job.status === 'completed' ? job.result : null,
      failedReason: job.status === 'failed' ? job.failed_reason : null,
    });
  } catch (error) {
    req.log.error({ err: error }, 'tracking job status error');
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
});

/**
 * DELETE /api/tracking/job/:jobId
 * Cancels a tracking job.
 */
router.delete('/job/:jobId', async (req, res) => {
  try {
    const job = await getJob(req.params.jobId);
    if (job) {
      await assertBrandAccess(job.brand_id, req.user.id);
    }
    await assertRole(req.user.id, MANAGER_ROLES, STOP_TRACKING_REFUSAL, 'tracking');
    await cancelJob(req.params.jobId);
    return res.json({ success: true, message: 'Job cancelled' });
  } catch (error) {
    req.log.error({ err: error }, 'tracking job cancel error');
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
});

export default router;
