/**
 * POST /api/internal/new-prompt-volumes — the web app saved prompts for a
 * brand: analyze those with no analysis yet, so their funnel stage and
 * Demand show within minutes (CRON_SECRET auth, lib/new-prompt-volumes.js).
 *
 * Answers at once, before the run: 202 with `queued`, or `queued: false`
 * and why not (a demo, paused or stopped brand, a workspace whose plan
 * ended, or no DataForSEO). The caller doesn't wait on it; the ten-minute
 * sweep covers an ask that never arrives.
 *
 * With `firstPicks` (prompts a person added, not setup's own), a brand on its
 * first day also has them asked within a minute (lib/first-picks.js); with
 * `untilGoal` too (picked on Prompt Suggestions), until its first 25.
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { z } from 'zod';
import { queueFirstPicks } from '../lib/first-picks.js';
import { runTrackingJob } from '../lib/job-runner.js';
import { queueNewPromptVolumes } from '../lib/new-prompt-volumes.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const router = Router();

const body = z.object({
  brandId: z.guid(),
  firstPicks: z.boolean().optional(),
  untilGoal: z.boolean().optional(),
});

router.post('/', async (req, res) => {
  const secret = req.headers.authorization?.replace('Bearer ', '');
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const parsed = body.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'brandId must be a uuid' });
  }
  const { brandId, firstPicks, untilGoal } = parsed.data;

  // Its own timer and checks: the picks are asked whether or not the
  // keyword analysis can run.
  if (firstPicks) {
    const io = req.app.get('io');
    queueFirstPicks(brandId, {
      run: (jobId, options) => runTrackingJob(jobId, io, options),
      ...(untilGoal && { untilGoal }),
    });
  }

  try {
    const queued = await queueNewPromptVolumes(brandId);
    return res.status(202).json({ success: true, ...queued });
  } catch (err) {
    req.log.error({ err, brandId }, 'internal new-prompt-volumes error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
