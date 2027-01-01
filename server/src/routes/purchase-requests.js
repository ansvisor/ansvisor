import { Router } from 'express';
import { z } from 'zod';
import { isCloud } from '../config/plans.js';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import {
  MAX_AMOUNT,
  MAX_NOTE,
  REQUEST_KINDS,
  REQUEST_PERIODS,
  requestPurchase,
} from '../lib/purchase-requests.js';
import { simulationEnabled } from '../lib/simulation/flag.js';

/**
 * POST /api/purchase-requests { brandId, kind, amount, period, note? }: an
 * admin or manager asks to buy more than the plan holds. Answers 201
 * { email }, where the team will reply. 429 `too_many` past the day's limit.
 *
 * Only on Ansvisor's own cloud, where there is something to sell, and only
 * for what is switched on: simulations are the one thing so far.
 */

const router = Router();

const requestBody = z.object({
  brandId: z.uuid(),
  kind: z.enum(REQUEST_KINDS),
  amount: z.number().int().min(1).max(MAX_AMOUNT),
  period: z.enum(REQUEST_PERIODS),
  note: z.string().trim().max(MAX_NOTE).optional(),
});

router.post('/', async (req, res) => {
  if (!isCloud() || !simulationEnabled()) {
    return res.status(404).json({ error: 'Not available', code: 'off' });
  }
  const parsed = requestBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
  const { brandId, ...wants } = parsed.data;
  try {
    const { brand, orgId } = await assertBrandAccess(brandId, req.user.id, { columns: 'name' });
    await assertRole(
      req.user.id,
      MANAGER_ROLES,
      'Only admins and managers can ask for more.',
      'prompts',
    );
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
