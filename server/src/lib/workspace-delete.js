/**
 * Deleting a whole workspace (organization) and its last person, when that
 * person deletes their account (Settings › Account › Delete account). The
 * web cancels the Stripe subscription first; this deletes the data.
 *
 * The organization row cascades to everything under it, but deleting it in
 * one statement would reach every answer of every brand and outrun the
 * statement timeout, as deleting a brand once did. So each brand goes first,
 * the way Brands › Delete does it (brand-delete.js: answers in batches, then
 * the brand row), the demo brand too; then the organization row, with what
 * little is left under it; then the person's sign-in, whose profile cascades.
 *
 * Restartable: a run that stopped part way leaves fewer brands, and the next
 * run carries on from there.
 */

import supabaseAdmin from '../config/supabase.js';
import { deleteBrand } from './brand-delete.js';
import { logger } from './logger.js';

/** Workspaces being deleted right now, so a second click does not start a second run. */
const inProgress = new Map();

async function run(orgId, userId) {
  const started = Date.now();
  const { data: brands, error } = await supabaseAdmin
    .from('brands')
    .select('id')
    .eq('organization_id', orgId);
  if (error) throw new Error(error.message);

  for (const brand of brands ?? []) await deleteBrand(brand.id);

  const { error: orgError } = await supabaseAdmin.from('organizations').delete().eq('id', orgId);
  if (orgError) throw new Error(orgError.message);

  const { error: userError } = await supabaseAdmin.auth.admin.deleteUser(userId);
  if (userError) throw new Error(userError.message);

  logger.info(
    { orgId, brands: brands?.length ?? 0, ms: Date.now() - started },
    '[account] workspace deleted',
  );
}

/**
 * Starts deleting a workspace and its last person, or returns the run
 * already in progress for it.
 * @returns {Promise<void>}
 */
export function deleteWorkspace(orgId, userId) {
  if (!inProgress.has(orgId)) {
    const job = run(orgId, userId)
      .catch((err) => {
        logger.error({ err, orgId }, '[account] workspace delete failed');
        throw err;
      })
      .finally(() => inProgress.delete(orgId));
    inProgress.set(orgId, job);
  }
  return inProgress.get(orgId);
}
