import { toPlanId } from '@/config/plans';
import { contractPlanOf } from '@/lib/agency-plans';
import { addMonthsUtc } from '@/lib/billing/add-ons';
import { planPrompts } from '@/lib/simulation/allowance';
import { simulationEnabled } from '@/lib/simulation/flag';
import { isUuid } from '@/lib/staff-accounts';
import { writingWindowEnd } from '@/lib/staff-prompt-writing-load';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** What the account's page shows of its simulated prompts (00823). */
export interface StaffSimulationState {
  /** Its own monthly number; null for the plan's. */
  own: number | null;
  planMonthly: number;
  used: number;
  /** What this month's simulations cost us. */
  costUsd: number;
  resetsAt: string;
}

/**
 * A workspace's simulated prompts this month and the number it may simulate.
 * Null when there is no such workspace, or while simulation is off.
 */
export async function loadSimulationAllowance(id: string): Promise<StaffSimulationState | null> {
  if (!simulationEnabled() || !isUuid(id)) return null;
  const [org, own] = await Promise.all([
    supabaseAdmin
      .from('organizations')
      .select('plan, contract_plan, subscription_status, subscription_ends_at')
      .eq('id', id)
      .maybeSingle(),
    supabaseAdmin
      .from('simulation_allowances')
      .select('monthly_prompts')
      .eq('organization_id', id)
      .maybeSingle(),
  ]);
  if (org.error) throw new Error(org.error.message);
  if (own.error) throw new Error(own.error.message);
  if (!org.data) return null;
  const end = writingWindowEnd(org.data);
  const { data, error } = await supabaseAdmin.rpc('simulation_prompts_used', {
    p_organization_id: id,
    p_since: addMonthsUtc(end, -1).toISOString(),
  });
  if (error) throw new Error(error.message);
  const [row] = (data ?? []) as { prompts: number; cost_usd: number }[];
  return {
    own: own.data?.monthly_prompts ?? null,
    planMonthly: planPrompts(toPlanId(org.data.plan), contractPlanOf(org.data)),
    used: Number(row?.prompts ?? 0),
    costUsd: Number(row?.cost_usd ?? 0),
    resetsAt: end.toISOString(),
  };
}
