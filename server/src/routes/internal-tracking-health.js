/**
 * The staff Tracking health page's read (web /dashboard/admin/tracking-health,
 * which checks the person is Ansvisor staff): each brand's daily run, what the
 * scraping provider used and refused, and the database's size
 * (lib/health/tracking-health.js). Server to server, CRON_SECRET auth, as the
 * other internal endpoints.
 *
 * GET /api/internal/tracking-health → 200 { success, health }
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { collectTrackingHealth } from '../lib/health/tracking-health.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const router = Router();

router.use((req, res, next) => {
  const auth = req.headers.authorization;
  const secret = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  return next();
});

router.get('/', async (req, res) => {
  try {
    return res.json({ success: true, health: await collectTrackingHealth() });
  } catch (err) {
    req.log?.error({ err }, '[tracking-health] read failed');
    return res.status(500).json({ success: false, message: 'Could not read tracking health' });
  }
});

export default router;
