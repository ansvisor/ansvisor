import { addMonthsUtc } from '@/lib/billing/add-ons';
import { boughtOfferOf } from '@/lib/plan-offer';
import {
  dealPrompts,
  madeByHand,
  ONCE_PROMPTS,
  planPrompts,
  simulationAccess,
  trialPrompts,
  type AccessRow,
  type SimulationAccess,
} from '@/lib/simulation/access';
import { simulationEnabled } from '@/lib/simulation/flag';
import { isUuid } from '@/lib/staff-accounts';
import { writingWindowEnd } from '@/lib/staff-prompt-writing-load';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** What the account's page shows of its simulated prompts (00823, 00827). */
export interface StaffSimulationState {
  /** Made by hand on Enterprise: a few prompts to try it until staff say whether it pays. */
  byHand: boolean;
  kind: SimulationAccess['kind'];
  open: boolean;
  limit: number;
  /** Staff's own number, for a month or for once; null for the plan's. */
  own: number | null;
  /** The number without staff's. */
  planNumber: number;
  /** What its paid deal says, 0 for not included; null for no such number. */
  deal: number | null;
  /** What the trial rights staff gave it say, for the whole trial; null without them. */
  trial: number | null;
  /** It paid for a deal that says no number. */
  dealWithout: boolean;
  used: number;
  /** What the counted simulations cost us. */
  costUsd: number;
  /** When the count starts again; null for a number given once. */
  resetsAt: string | null;
  /** When the free days end, or ended. */
  endsAt: string | null;
}

/**
 * A workspace's simulated prompts and the number it may simulate. Null when
 * there is no such workspace, or while simulation is off.
 */
export async function loadSimulationAllowance(id: string): Promise<StaffSimulationState | null> {
  if (!simulationEnabled() || !isUuid(id)) return null;
  const [org, own] = await Promise.all([
    supabaseAdmin
      .from('organizations')
      .select(
        'plan, contract_plan, subscription_status, subscription_ends_at, trial_without_card, plan_overrides',
      )
      .eq('id', id)
      .maybeSingle(),
    supabaseAdmin
      .from('simulation_allowances')
      .select('monthly_prompts, free_from')
      .eq('organization_id', id)
      .maybeSingle(),
  ]);
  if (org.error) throw new Error(org.error.message);
  if (own.error) throw new Error(own.error.message);
  if (!org.data) return null;
  const row = own.data as AccessRow | null;
  const byHand = madeByHand(org.data);
  const access = simulationAccess(org.data, row);
  const deal = dealPrompts(org.data);
  const end = writingWindowEnd(org.data);
  const { data, error } = await supabaseAdmin.rpc('simulation_prompts_used', {
    p_organization_id: id,
    p_since: access.since ?? addMonthsUtc(end, -1).toISOString(),
  });
  if (error) throw new Error(error.message);
  const [used] = (data ?? []) as { prompts: number; cost_usd: number }[];
  return {
    byHand,
    kind: access.kind,
    open: access.open,
    limit: access.limit,
    // Free days given before it had a plan say nothing on one.
    own: row && (byHand || !row.free_from) ? row.monthly_prompts : null,
    planNumber: access.kind === 'trial' ? ONCE_PROMPTS : planPrompts(org.data),
    deal,
    trial: deal === null ? (trialPrompts(org.data)?.limit ?? null) : null,
    // A deal's purchase keeps its name; Starter's and Growth's have none.
    dealWithout: byHand && deal === null && Boolean(boughtOfferOf(org.data.plan_overrides)?.name),
    used: Number(used?.prompts ?? 0),
    costUsd: Number(used?.cost_usd ?? 0),
    resetsAt: access.since ? null : end.toISOString(),
    endsAt: access.endsAt,
  };
}
