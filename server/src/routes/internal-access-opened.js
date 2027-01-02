/**
 * POST /api/internal/access-opened { requestId }: staff opened the simulation
 * for a workspace that asked for it, so tell the person who asked (CRON_SECRET
 * auth, lib/access-opened-email.js). Answers 200 with `sent`, and the status
 * where nothing surely went out.
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { z } from 'zod';
import { sendAccessOpened } from '../lib/access-opened-email.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const router = Router();

const body = z.object({ requestId: z.guid() });

router.post('/', async (req, res) => {
  const secret = req.headers.authorization?.replace('Bearer ', '');
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  const parsed = body.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'requestId must be a uuid' });
  }
  try {
    const status = await sendAccessOpened(parsed.data.requestId);
    return res.json({ success: true, sent: status === 'sent', status });
  } catch (err) {
    req.log.error({ err, requestId: parsed.data.requestId }, 'internal access-opened error');
    return res.status(500).json({ success: false, message: 'Could not send the e-mail' });
  }
});

export default router;
