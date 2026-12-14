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
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { z } from 'zod';
import { queueNewPromptVolumes } from '../lib/new-prompt-volumes.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const router = Router();

const body = z.object({ brandId: z.guid() });

router.post('/', async (req, res) => {
  const secret = req.headers.authorization?.replace('Bearer ', '');
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const parsed = body.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'brandId must be a uuid' });
  }
  const { brandId } = parsed.data;

  try {
    const queued = await queueNewPromptVolumes(brandId);
    return res.status(202).json({ success: true, ...queued });
  } catch (err) {
    req.log.error({ err, brandId }, 'internal new-prompt-volumes error');
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
