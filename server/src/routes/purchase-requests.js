import { Router } from 'express';
import { z } from 'zod';
import { isCloud } from '../config/plans.js';
import { EARLY_ACCESS } from '../config/simulation-access.js';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import { adsEnabled } from '../lib/ads-flag.js';
import {
  ACCESS_KINDS,
  MAX_AMOUNT,
  MAX_NOTE,
  REQUEST_KINDS,
  REQUEST_PERIODS,
  requestAccess,
  requestPurchase,
} from '../lib/purchase-requests.js';
import { simulationEnabled } from '../lib/simulation/flag.js';

/**
 * POST /api/purchase-requests { brandId, kind, amount, period, note? }: an
 * admin or manager asks to buy more than the plan holds. Answers 201
 * { email }, where the team will reply. 429 `too_many` past the day's limit.
 *
 * POST /api/purchase-requests { brandId, kind: 'simulation_access' | 'ads_access' }:
 * the same people ask to try an area in early access. 200 where the workspace
 * already asked: nothing new is kept or sent.
 *
 * Only on Ansvisor's own cloud, and only for what is there: more simulations
 * while they are switched on, simulation's early access also before that, and
 * Ads' early access while Ads itself is off.
 */

const router = Router();

const requestBody = z.union([
  z.object({
    brandId: z.uuid(),
    kind: z.enum(REQUEST_KINDS),
    amount: z.number().int().min(1).max(MAX_AMOUNT),
    period: z.enum(REQUEST_PERIODS),
    note: z.string().trim().max(MAX_NOTE).optional(),
  }),
  z.object({ brandId: z.uuid(), kind: z.enum(ACCESS_KINDS) }),
]);

const isThere = (kind) => {
  if (kind === 'ads_access') return !adsEnabled();
  return simulationEnabled() || (kind === 'simulation_access' && EARLY_ACCESS);
};

router.post('/', async (req, res) => {
  const off = () => res.status(404).json({ error: 'Not available', code: 'off' });
  if (!isCloud()) return off();
  const parsed = requestBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
  const { brandId, ...wants } = parsed.data;
  if (!isThere(wants.kind)) return off();
  try {
    const { brand, orgId } = await assertBrandAccess(brandId, req.user.id, { columns: 'name' });
    await assertRole(
      req.user.id,
      MANAGER_ROLES,
      'Only admins and managers can ask for more.',
      'prompts',
    );
    if (ACCESS_KINDS.includes(wants.kind)) {
      const asked = await requestAccess({ brand, orgId, user: req.user, kind: wants.kind });
      return res.status(asked.kept ? 201 : 200).json({ email: asked.email });
    }
    const { email } = await requestPurchase({ brand, orgId, user: req.user, wants });
    return res.status(201).json({ email });
  } catch (error) {
    const status = error.statusCode || error.status || 500;
    if (status >= 500) req.log.error({ err: error }, 'purchase request error');
    return res
      .status(status)
      .json({ error: status === 500 ? 'Failed' : error.message, code: error.code });
  }
});

export default router;
