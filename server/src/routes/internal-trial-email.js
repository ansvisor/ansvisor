/**
 * POST /api/internal/trial-email — the web app asks for one of the hybrid
 * trial's billing e-mails (lib/trial-extension-emails.js): `extended` right
 * after a card extended a trial without a card, `plan_starts` 3 days before
 * that trial's charge. CRON_SECRET auth; the web app passes what Stripe
 * knows (the trial's end, the amount due, the card's last 4), and the
 * workspace is read here by its id.
 *
 * Answers 200 with `sent: true` when Resend accepted it for at least one
 * admin, else `sent: false` and the status.
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { z } from 'zod';
import { TRIAL_EMAIL_KINDS, sendTrialBillingEmail } from '../lib/trial-extension-emails.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const router = Router();

export const trialEmailBody = z.object({
  organizationId: z.guid(),
  kind: z.enum(TRIAL_EMAIL_KINDS),
  endsAt: z.iso.datetime({ offset: true }).nullish(),
  amount: z.string().trim().min(1).max(32).nullish(),
  last4: z
    .string()
    .regex(/^\d{4}$/)
    .nullish(),
});

router.post('/', async (req, res) => {
  const secret = req.headers.authorization?.replace('Bearer ', '');
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  const parsed = trialEmailBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ success: false, message: 'Invalid request' });
  }

  const { organizationId, kind, endsAt, amount, last4 } = parsed.data;
  try {
    const status = await sendTrialBillingEmail({
      orgId: organizationId,
      kind,
      endsAt: endsAt ?? null,
      amount: amount ?? null,
      last4: last4 ?? null,
    });
    return res.json({ success: true, sent: status === 'sent', status });
  } catch (err) {
    req.log.error({ err, organizationId, kind }, 'internal trial-email error');
    return res.status(500).json({ success: false, message: 'Could not send the trial e-mail' });
  }
});

export default router;
