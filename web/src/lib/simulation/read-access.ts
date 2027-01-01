import { isCloud } from '@/config/plans';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  simulationAccess,
  type AccessOrg,
  type AccessRow,
  type SimulationAccess,
  type StoppedCode,
  type ClosedCode,
} from './access';

/**
 * Whether a workspace may use the simulation (access.ts), for what the web
 * app reads itself; the API asks the same of all its own routes. Read each
 * time, as free days end by themselves. Self-hosted is always open.
 */

/** What MCP, Chat and the routes answer; the screens have texts of their own. */
export const CLOSED_MESSAGE: Record<StoppedCode, string> = {
  not_open: "Customer Simulation isn't open on this account. Write to us to use it.",
  free_ended:
    "This account's free days of Customer Simulation have ended. Its results are kept. To go on, move to a paid plan: write to us.",
  used_up:
    'The free prompts of Customer Simulation are used. To go on, move to a paid plan: write to us. The results can still be read.',
};

/** Null for no such workspace. */
async function accessOf(organizationId: string): Promise<SimulationAccess | null> {
  const [org, own] = await Promise.all([
    supabaseAdmin
      .from('organizations')
      .select('plan, contract_plan, subscription_status, trial_without_card, plan_overrides')
      .eq('id', organizationId)
      .maybeSingle(),
    supabaseAdmin
      .from('simulation_allowances')
      .select('monthly_prompts, free_from')
      .eq('organization_id', organizationId)
      .maybeSingle(),
  ]);
  const failed = org.error ?? own.error;
  if (failed) throw new Error(failed.message);
  return org.data && simulationAccess(org.data as AccessOrg, own.data as AccessRow | null);
}

const closedBy = (access: SimulationAccess | null): ClosedCode | null => {
  if (access?.open) return null;
  return access?.kind === 'free' ? 'free_ended' : 'not_open';
};

/** Null where it is open. The caller found the organization by the signed-in person or the key. */
export async function simulationClosedFor(
  organizationId: string | null,
): Promise<ClosedCode | null> {
  if (!isCloud()) return null;
  return closedBy(organizationId ? await accessOf(organizationId) : null);
}

/** The same for what starts or saves something: also `used_up`, once the prompts to try it are. */
export async function simulationStoppedFor(organizationId: string): Promise<StoppedCode | null> {
  if (!isCloud()) return null;
  const access = await accessOf(organizationId);
  if (access?.kind !== 'try') return closedBy(access);
  const { data, error } = await supabaseAdmin.rpc('simulation_prompts_used', {
    p_organization_id: organizationId,
    p_since: access.since!,
  });
  if (error) throw new Error(error.message);
  const [used] = (data ?? []) as { prompts: number }[];
  if (Number(used?.prompts ?? 0) < access.limit) return null;
  // Packs bought on a plan it had before go on (00837).
  const packs = await supabaseAdmin.rpc('simulation_packs_left', {
    p_organization_id: organizationId,
  });
  if (packs.error) throw new Error(packs.error.message);
  const left = (packs.data ?? []) as { prompts_left: number }[];
  return left.some((p) => p.prompts_left > 0) ? null : 'used_up';
}

/** Whether it is closed for the signed-in person's workspace. */
export async function simulationClosed(): Promise<ClosedCode | null> {
  if (!isCloud()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return 'not_open';
  const { data, error } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return simulationClosedFor(data?.organization_id ?? null);
}

export const simulationOpen = async (): Promise<boolean> => !(await simulationClosed());
