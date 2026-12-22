import { Router } from 'express';
import { z } from 'zod';
import { isCloud } from '../config/plans.js';
import { assertBrandAccess } from '../lib/access.js';
import { adsEnabled } from '../lib/ads-flag.js';
import { requestEarlyAccess } from '../lib/ads/early-access.js';
import { DEMO_BRAND } from '../middleware/demo-brand.js';

/**
 * POST /api/ads/early-access { brandId } — "Contact us" on the cloud's Ads
 * page while Ads is off (ADS_ENABLED): any member who reaches the brand, on
 * any plan, since nothing runs or costs. Logged once per person in the
 * workspace and e-mailed to the team (lib/ads/early-access.js): 201 the first
 * time, 200 with nothing logged after. Mounted before /ads, whose routes are
 * all not found while Ads is off. Not found self-hosted or with Ads on, where
 * the page has no Contact us; never on the demo brand (402 demo_brand).
 */
const router = Router();

router.post('/', async (req, res) => {
  if (!isCloud() || adsEnabled()) {
    return res.status(404).json({ error: 'Not available', code: 'off' });
  }
  const body = z.object({ brandId: z.guid() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid', code: 'invalid' });
  try {
    const { brand, orgId } = await assertBrandAccess(body.data.brandId, req.user.id, {
      columns: 'name',
    });
    if (brand?.is_demo) return res.status(402).json(DEMO_BRAND);
    const { logged } = await requestEarlyAccess({
      orgId,
      brand,
      user: { id: req.user.id, email: req.user.email },
      log: req.log,
    });
    return res.status(logged ? 201 : 200).json({ logged });
  } catch (err) {
    if (err?.status === 403 || err?.status === 404) {
      return res
        .status(err.status)
        .json({ error: err.message, code: err.status === 404 ? 'not_found' : 'forbidden' });
    }
    req.log.error(
      { err: { name: err?.name, message: err?.message, stack: err?.stack } },
      'ads early access error',
    );
    return res.status(500).json({ error: 'Failed to send', code: 'failed' });
  }
});

export default router;
