import supabaseAdmin from '../../config/supabase.js';
import { isCloud } from '../../config/plans.js';
import { simulationAccess } from '../../config/simulation-access.js';

/**
 * Whether a workspace may use the simulation (config/simulation-access.js),
 * read each time it is used: free days end by themselves. Self-hosted is
 * always open. A run under way when they end finishes; its results are kept
 * and are there again once it opens.
 */

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} failed: ${error.message}`);
  return data;
};

/** Null on a self-hosted server, which counts nothing. */
export async function readAccess(orgId, { db = supabaseAdmin } = {}) {
  if (!isCloud()) return null;
  const [org, own] = await Promise.all([
    db
      .from('organizations')
      .select('plan, contract_plan, subscription_status, trial_without_card, plan_overrides')
      .eq('id', orgId)
      .maybeSingle(),
    db
      .from('simulation_allowances')
      .select('monthly_prompts, free_from')
      .eq('organization_id', orgId)
      .maybeSingle(),
  ]);
  return simulationAccess(must(org, 'plan read'), must(own, 'allowance read'));
}

/** Why a workspace may not use it, as lib/simulation/read-access.ts has them. */
const CLOSED = {
  not_open: "Customer Simulation isn't open on this account. Write to us to use it.",
  free_ended:
    "This account's free days of Customer Simulation have ended. Its results are kept. To go on, move to a paid plan: write to us.",
};

/** Refuses with 403 where the workspace may not use it: `not_open`, or `free_ended` once its free days are over. */
export async function assertOpen(orgId, deps) {
  const access = await readAccess(orgId, deps);
  if (access && !access.open) {
    const code = access.kind === 'free' ? 'free_ended' : 'not_open';
    throw Object.assign(new Error(CLOSED[code]), { code, status: 403 });
  }
}
