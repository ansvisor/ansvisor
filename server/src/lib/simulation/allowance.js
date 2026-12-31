import supabaseAdmin from '../../config/supabase.js';
import { isCloud } from '../../config/plans.js';
import { MONTHLY_SIMULATED_PROMPTS as MONTHLY } from '../../config/simulation-allowance.js';
import { logger } from '../logger.js';
import { quotaPeriodStart } from '../plan-guard.js';
import { shiftMonthClamped } from '../quota-period.js';

/**
 * The prompts a workspace may simulate a month (00823), counted on their own:
 * a simulation's model calls draw nothing from the plan's AI budget. A prompt
 * simulated once is one in each country, on however many platforms, and the workspace's
 * brands share the number. One that gave no result isn't counted, so a run
 * that failed uses none.
 *
 * A month is the plan's billing month (quotaPeriodStart). Self-hosted has no
 * allowance and counts nothing.
 */

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} failed: ${error.message}`);
  return data;
};

/** What the plan gives. An agency contract is an Enterprise row that names its plan. */
export function planPrompts(org) {
  if (org?.plan === 'enterprise') return MONTHLY[org.contract_plan] ?? MONTHLY.enterprise;
  return MONTHLY[org?.plan] ?? MONTHLY.starter;
}

/** The month's number, staff's own before the plan's, and since when it counts. */
async function monthOf(db, orgId) {
  const [org, own, since] = await Promise.all([
    db.from('organizations').select('plan, contract_plan').eq('id', orgId).maybeSingle(),
    db
      .from('simulation_allowances')
      .select('monthly_prompts')
      .eq('organization_id', orgId)
      .maybeSingle(),
    quotaPeriodStart(orgId),
  ]);
  return {
    limit: must(own, 'allowance read')?.monthly_prompts ?? planPrompts(must(org, 'plan read')),
    since,
  };
}

/** What the screens show: null without an allowance, else the month's count. */
export async function readAllowance(orgId, { db = supabaseAdmin } = {}) {
  if (!isCloud()) return null;
  const { limit, since } = await monthOf(db, orgId);
  const [row] = must(
    await db.rpc('simulation_prompts_used', {
      p_organization_id: orgId,
      p_since: since.toISOString(),
    }),
    'usage read',
  );
  const used = Number(row?.prompts ?? 0);
  return {
    limit,
    used,
    left: Math.max(0, limit - used),
    resetsAt: shiftMonthClamped(since, 1).toISOString(),
  };
}

/** Holds a run's prompts before it is made; false when fewer are left. */
export async function holdPrompts({ orgId, brandId, runId, prompts }, { db = supabaseAdmin } = {}) {
  if (!isCloud()) return true;
  const { limit, since } = await monthOf(db, orgId);
  return must(
    await db.rpc('hold_simulation_prompts', {
      p_organization_id: orgId,
      p_brand_id: brandId,
      p_run_id: runId,
      p_prompts: prompts,
      p_limit: limit,
      p_since: since.toISOString(),
    }),
    'prompts held',
  );
}

/**
 * Sets a run's hold to the prompts that gave a result, and what its model
 * calls cost us, or spent on the workspace's own key (`own`, reader.js). Never
 * throws: a hold left as it was counts by how its run ended (00823).
 */
export async function settlePrompts(
  { runId, prompts, costUsd = 0, own = null },
  { db = supabaseAdmin } = {},
) {
  if (!isCloud()) return;
  const { error } = await db
    .from('simulation_usage')
    .update({ prompts, cost_usd: costUsd, settled_at: new Date().toISOString(), ...own })
    .eq('run_id', runId);
  if (error) logger.error({ err: error, runId }, 'simulation prompts not settled');
}
