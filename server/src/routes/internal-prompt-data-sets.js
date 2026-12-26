/**
 * The staff's Prompt data sets page's endpoint (web
 * /dashboard/admin/prompt-data-sets, which checks the person is Ansvisor
 * staff): starts writing an industry's set from a keyword list
 * (lib/prompt-data-sets.js). Server to server, CRON_SECRET auth, as the
 * other internal routes.
 *
 * POST /api/internal/prompt-data-sets  { industry, language, keywords }
 *   → 202 { success, id }: started, in the background; its row says where it stands.
 *   → 400: a bad body, or no keyword Google takes.
 *   → 409 { reason: 'running' }: another set is being written.
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { z } from 'zod';
import { isLanguageCode } from '../lib/languages.js';
import { MAX_KEYWORDS, cleanKeywords, startDataSet } from '../lib/prompt-data-sets.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

const bodySchema = z.strictObject({
  industry: z.string().trim().min(2).max(60),
  language: z.string().refine((code) => isLanguageCode(code), 'a language code'),
  keywords: z.array(z.string().max(200)).min(1).max(MAX_KEYWORDS),
});

const router = Router();

router.use((req, res, next) => {
  const auth = req.headers.authorization;
  const secret = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  return next();
});

router.post('/', async (req, res) => {
  const parsed = bodySchema.safeParse(req.body ?? {});
  const keywords = parsed.success ? cleanKeywords(parsed.data.keywords) : [];
  if (!keywords.length) {
    return res.status(400).json({
      success: false,
      message: parsed.success
        ? 'No usable keyword'
        : parsed.error.issues.map((i) => i.message).join('; '),
    });
  }
  try {
    const set = await startDataSet({ ...parsed.data, keywords });
    if (!set) return res.status(409).json({ success: false, reason: 'running' });
    return res.status(202).json({ success: true, id: set.id });
  } catch (error) {
    req.log?.error({ err: error }, '[prompt-data-sets] not started');
    return res.status(500).json({ success: false, message: 'Not started' });
  }
});

export default router;
