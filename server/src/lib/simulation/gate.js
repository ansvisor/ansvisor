import { z } from 'zod';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../access.js';
import { getOrgPlan } from '../plan-guard.js';
import { assertOpen } from './access.js';
import { assertNotUsedUp } from './allowance.js';

/**
 * Who may do what with a brand's simulation, for its routes: the customers'
 * (routes/simulations.js) and the AI agents' (routes/simulation-agents.js).
 */

/** A row's id from the path; one that is no uuid is no row. */
export function rowId(req) {
  const id = z.guid().safeParse(req.params.id);
  if (!id.success) throw Object.assign(new Error('Not found'), { code: 'not_found', status: 404 });
  return id.data;
}

/** The person may see the brand, and its workspace may use the simulation: every route starts here. */
export async function seeBrand(req, options) {
  const found = await assertBrandAccess(req.params.brandId, req.user.id, options);
  await assertOpen(found.orgId);
  return found;
}

/** The person may work on the brand, as whoever may change its prompts; its workspace in req.orgId. */
export async function openBrand(req) {
  const { brand, orgId } = await seeBrand(req, {
    columns: 'name, industry, description, language, region, site_type',
  });
  req.role = await assertRole(
    req.user.id,
    MANAGER_ROLES,
    'Only admins and managers can run a simulation.',
    'prompts',
  );
  await getOrgPlan(orgId);
  req.orgId = orgId;
  return brand;
}

/** The same for what starts a simulation or changes one's set-up: not once the prompts to try it are used. */
export async function changeBrand(req) {
  const brand = await openBrand(req);
  await assertNotUsedUp(req.orgId);
  return brand;
}

export function fail(req, res, error, label) {
  const status = error.statusCode || error.status || 500;
  if (status >= 500) req.log.error({ err: error }, label);
  return res
    .status(status)
    .json({ error: status === 500 ? 'Failed' : error.message, code: error.code });
}
