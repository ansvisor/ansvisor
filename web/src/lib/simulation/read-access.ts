import { isCloud } from '@/config/plans';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { simulationAccess, type AccessOrg, type AccessRow, type ClosedCode } from './access';

/**
 * Whether a workspace may use the simulation (access.ts), for what the web
 * app reads itself; the API asks the same of all its own routes. Read each
 * time, as free days end by themselves. Self-hosted is always open.
 */

/** What MCP, Chat and the routes answer; the screens have texts of their own. */
export const CLOSED_MESSAGE: Record<ClosedCode, string> = {
  not_open: "Customer Simulation isn't open on this account. Write to us to use it.",
  free_ended:
    "This account's free days of Customer Simulation have ended. Its results are kept. Write to us to go on.",
};

/** Null where it is open. The caller found the organization by the signed-in person or the key. */
export async function simulationClosedFor(
  organizationId: string | null,
): Promise<ClosedCode | null> {
  if (!isCloud()) return null;
  if (!organizationId) return 'not_open';
  const [org, own] = await Promise.all([
    supabaseAdmin
      .from('organizations')
      .select('plan, contract_plan, subscription_status, trial_without_card')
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
  if (!org.data) return 'not_open';
  const access = simulationAccess(org.data as AccessOrg, own.data as AccessRow | null);
  if (access.open) return null;
  return access.kind === 'free' ? 'free_ended' : 'not_open';
}

/** The same for the signed-in person's workspace. */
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
