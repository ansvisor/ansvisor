import { isCloud } from '@/config/plans';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { simulationAccess, type AccessOrg, type AccessRow } from './access';

/**
 * Whether a workspace may use the simulation (access.ts), for what the web
 * app reads itself; the API asks the same of all its own routes. Read each
 * time, as free days end by themselves. Self-hosted is always open.
 */

export const NOT_OPEN = {
  code: 'not_open',
  message: "Customer Simulation isn't open on this account. Write to us to use it.",
} as const;

/** The caller found the organization by the signed-in person or the key. */
export async function simulationOpenFor(organizationId: string | null): Promise<boolean> {
  if (!isCloud()) return true;
  if (!organizationId) return false;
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
  if (!org.data) return false;
  return simulationAccess(org.data as AccessOrg, own.data as AccessRow | null).open;
}

/** The same for the signed-in person's workspace. */
export async function simulationOpen(): Promise<boolean> {
  if (!isCloud()) return true;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data, error } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return simulationOpenFor(data?.organization_id ?? null);
}
