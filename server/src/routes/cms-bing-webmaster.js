import { Router } from 'express';
import { z } from 'zod';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import { logIntegration } from '../lib/activity-log.js';
import {
  readBingWebmaster,
  removeBingWebmaster,
  saveBingWebmaster,
} from '../lib/bing-webmaster.js';
import { cmsLimiter } from '../middleware/rate-limiter.js';
import { brandOf } from './cms.js';

/**
 * A brand's Bing Webmaster Tools (#2381, 00694), on Settings › Integrations.
 * Members read it; admins and managers save the brand's API key (checked
 * with Bing on the brand's site first) and turn it off:
 *   GET    /api/cms/brands/:brandId/bing-webmaster   its site, when the key was saved, today's quota
 *   PUT    /api/cms/brands/:brandId/bing-webmaster   save or replace the key: { apiKey }
 *   DELETE /api/cms/brands/:brandId/bing-webmaster   turn it off
 * The key is never sent back, logged or put in an error.
 */

const router = Router();

const MANAGERS_ONLY = 'Only admins and managers can set up Bing Webmaster Tools.';

/** Bing's API keys are letters and digits; a little room either side of their 32. */
const saveBody = z.object({
  apiKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{16,128}$/),
});

const REFUSED = {
  not_configured: [409, 'This server can’t keep the key.'],
  no_domain: [409, 'The brand has no domain yet.'],
  key: [422, 'Bing didn’t accept this key.'],
  site: [422, 'The brand’s site isn’t verified for this key in Bing Webmaster Tools.'],
  unreachable: [502, 'Bing didn’t answer.'],
};

/** Answers a failure: an access refusal as it is, anything else logged by name. */
function fail(req, res, err, what) {
  if (err?.status && err.status < 500) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
    });
  }
  req.log.error({ err: { name: err?.name } }, what);
  return res
    .status(500)
    .json({ error: 'Something went wrong with Bing Webmaster Tools', code: 'failed' });
}

// GET — for every member of the brand.
router.get('/brands/:brandId/bing-webmaster', async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  try {
    await assertBrandAccess(id, req.user.id);
    return res.json({ bing: await readBingWebmaster(id) });
  } catch (err) {
    return fail(req, res, err, 'cms bing webmaster read error');
  }
});

// PUT — save or replace the key, once Bing let it read the brand's site.
router.put('/brands/:brandId/bing-webmaster', cmsLimiter, async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  const body = saveBody.safeParse(req.body ?? {});
  if (!body.success) {
    return res.status(400).json({ error: 'That isn’t an API key.', code: 'invalid_key' });
  }
  try {
    const access = await assertBrandAccess(id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, MANAGERS_ONLY, 'publish');
    const saved = await saveBingWebmaster(id, body.data.apiKey, { setBy: req.user.id });
    if (!saved.ok) {
      const [status, error] = REFUSED[saved.code] ?? REFUSED.unreachable;
      return res.status(status).json({ error, code: saved.code });
    }
    await logIntegration({
      orgId: access.orgId,
      brandId: id,
      actorId: req.user.id,
      provider: 'bing-webmaster',
      change: 'connected',
    });
    return res.json({ bing: await readBingWebmaster(id) });
  } catch (err) {
    return fail(req, res, err, 'cms bing webmaster save error');
  }
});

// DELETE — turn it off: the key goes, and nothing more is submitted.
router.delete('/brands/:brandId/bing-webmaster', cmsLimiter, async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  try {
    const access = await assertBrandAccess(id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, MANAGERS_ONLY, 'publish');
    await removeBingWebmaster(id);
    await logIntegration({
      orgId: access.orgId,
      brandId: id,
      actorId: req.user.id,
      provider: 'bing-webmaster',
      change: 'disconnected',
    });
    return res.json({ success: true });
  } catch (err) {
    return fail(req, res, err, 'cms bing webmaster off error');
  }
});

export default router;
