/**
 * POST /api/internal/invite-email — the web app invited an address that
 * already has an account, so Supabase sent no invite mail: send ours
 * (CRON_SECRET auth, lib/invite-email.js). The web app calls it only for an
 * invitation it just created or resent in the caller's own workspace.
 *
 * Answers 200 with `sent: true` when Resend accepted it, else `sent: false`
 * and the status (refused, unknown, skipped, not_pending).
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { z } from 'zod';
import { sendInviteEmail } from '../lib/invite-email.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const router = Router();

const body = z.object({ invitationId: z.guid() });

router.post('/', async (req, res) => {
  const secret = req.headers.authorization?.replace('Bearer ', '');
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const parsed = body.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'invitationId must be a uuid' });
  }

  try {
    const status = await sendInviteEmail(parsed.data.invitationId);
    return res.json({ success: true, sent: status === 'sent', status });
  } catch (err) {
    req.log.error({ err, invitationId: parsed.data.invitationId }, 'internal invite-email error');
    return res.status(500).json({ success: false, message: 'Could not send the invite e-mail' });
  }
});

export default router;
