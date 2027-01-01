'use server';

import { isCloud } from '@/config/plans';
import { trialRightsUsage, type TrialRightUsage } from '@/lib/account-trial-usage';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export interface MyTrialRights {
  rights: TrialRightUsage[];
  /** New actions and signals wait for the plan. */
  dailyClosed: boolean;
}

/**
 * What the caller's own workspace has used of the trial Ansvisor gave it
 * (lib/account-trial.ts), for the band's list. Null without such a trial.
 */
export async function getMyTrialRights(): Promise<MyTrialRights | null> {
  if (!isCloud()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');
  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .single();
  const organizationId = profile?.organization_id;
  if (!organizationId) return null;

  // The caller's own workspace only: its id never comes from the browser.
  const [plan, { data: org, error }] = await Promise.all([
    getOrgPlan(organizationId),
    supabaseAdmin
      .from('organizations')
      .select('prompt_writing, automation_settings')
      .eq('id', organizationId)
      .maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const rights = await trialRightsUsage(plan.limits, org?.prompt_writing, organizationId);
  if (!rights) return null;
  const jobs = org?.automation_settings as { action_center?: { enabled?: boolean } } | null;
  return { rights, dailyClosed: jobs?.action_center?.enabled === false };
}
