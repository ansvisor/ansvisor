import { Router } from 'express';
import { z } from 'zod';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import { getOrgPlan, requireFeature } from '../lib/plan-guard.js';
import { FILL_MAX, FILL_SOURCES, LATER_SOURCES } from '../lib/prompt-fill-plan.js';
import { readFillPlan, reviewFill, startFill } from '../lib/prompt-fill.js';

/**
 * The Playbook's "Fill your prompt quota" (00785, lib/prompt-fill.js):
 *
 *   - GET /api/prompt-fills/:brandId/plan?free=: the split of `free` slots
 *     over the brand's sources to start from. Stored data only, no model;
 *   - POST /api/prompt-fills/:brandId { mix, own?, later? }: writes the split
 *     the person settled on, in the background (202 { runId }). `later`: the
 *     sources left for the next daily run. 409 `writing` while one runs;
 *   - POST /api/prompt-fills/:brandId/reviewed { runId }: the person has
 *     decided on its list.
 *
 * The web reads the fill itself (prompt_fills, by row-level security).
 * Nothing is tracked here: tracking the reviewed ones is the web's
 * trackAllSuggestions. Admins and managers, as every prompt generator.
 */

const router = Router();
const REFUSAL = 'Only admins and managers can generate prompt suggestions.';

const count = z.number().int().min(0).max(FILL_MAX);
const fillBody = z
  .object({
    mix: z.partialRecord(z.enum(FILL_SOURCES), count),
    own: z.array(z.string().trim().min(1).max(500)).max(FILL_MAX).default([]),
    later: z.array(z.enum(LATER_SOURCES)).max(LATER_SOURCES.length).default([]),
  })
  .refine(({ mix }) => {
    const total = Object.values(mix).reduce((sum, n) => sum + n, 0);
    return total > 0 && total <= FILL_MAX;
  });

const fail = (req, res, error, label) => {
  const status = error.status || 500;
  if (status >= 500) req.log.error({ err: error }, label);
  return res
    .status(status)
    .json({ error: status === 500 ? 'Failed' : error.message, code: error.code });
};

router.get('/:brandId/plan', requireFeature('prompt_suggestions'), async (req, res) => {
  try {
    const free = Number(req.query.free);
    if (!Number.isInteger(free) || free < 0) {
      return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    }
    const { brand } = await assertBrandAccess(req.params.brandId, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'ai');
    const plan = await getOrgPlan(brand.organization_id);
    return res.json(await readFillPlan(brand.id, { free, plan }));
  } catch (error) {
    return fail(req, res, error, 'prompt fill plan error');
  }
});

router.post('/:brandId', requireFeature('prompt_suggestions'), async (req, res) => {
  try {
    const parsed = fillBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brand } = await assertBrandAccess(req.params.brandId, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'ai');
    const { fill } = await startFill(brand.id, {
      ...parsed.data,
      orgId: brand.organization_id,
      userId: req.user.id,
      plan: await getOrgPlan(brand.organization_id),
      log: req.log,
    });
    return res.status(202).json({ runId: fill.run_id });
  } catch (error) {
    return fail(req, res, error, 'prompt fill error');
  }
});

router.post('/:brandId/reviewed', async (req, res) => {
  try {
    const runId = z.guid().safeParse(req.body?.runId);
    if (!runId.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brand } = await assertBrandAccess(req.params.brandId, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'ai');
    return res.json({ ok: await reviewFill(brand.id, runId.data) });
  } catch (error) {
    return fail(req, res, error, 'prompt fill review error');
  }
});

export default router;
