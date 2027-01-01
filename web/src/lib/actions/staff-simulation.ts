'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import {
  dealPrompts,
  madeByHand,
  simulationAccess,
  trialPrompts,
  type AccessRow,
} from '@/lib/simulation/access';
import { isUuid } from '@/lib/staff-accounts';
import { MAX_WRITING } from '@/lib/staff-prompt-writing';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export type SimulationAllowanceResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'not_found' };

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

/**
 * Sets the prompts a workspace may simulate (00823), on any plan, more or
 * less than its plan's; null gives the plan's or the paid deal's back. An
 * Enterprise account made by hand, without a deal's number, then has its trial
 * rights' number or its few prompts to try it, and is closed with 0. With `free` such an account is open
 * for 14 days from now, and the number is for all of them (00827); while they
 * run, another number leaves their end as it is, and once they
 * ended they start anew. The server reads it at each use. Logged with the
 * workspace's other staff changes.
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts). Written with the admin
 * client, keyed by the workspace's id from the page.
 */
export async function saveSimulationAllowance(
  organizationId: string,
  prompts: number | null,
  free = false,
): Promise<SimulationAllowanceResult> {
  const email = await staffEmail();
  const valid =
    prompts === null
      ? !free
      : Number.isInteger(prompts) && prompts >= (free ? 1 : 0) && prompts <= MAX_WRITING;
  if (!isUuid(organizationId) || !valid) return { ok: false, reason: 'invalid' };

  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select(
      'id, plan, contract_plan, subscription_status, trial_without_card, plan_overrides, simulation_allowances(monthly_prompts, free_from)',
    )
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return { ok: false, reason: 'not_found' };
  const byHand = madeByHand(org);
  const deal = dealPrompts(org);
  const trial = trialPrompts(org);
  // Free days are for those: any other account has a plan or a trial.
  if (free && !byHand) return { ok: false, reason: 'invalid' };

  const own = org.simulation_allowances as unknown as AccessRow | null;
  const before = {
    monthly_prompts: own?.monthly_prompts ?? null,
    free_from: own?.free_from ?? null,
  };
  const running = before.free_from !== null && simulationAccess(org, own).open;
  const after = {
    monthly_prompts: prompts,
    free_from: !free ? null : running ? before.free_from : new Date().toISOString(),
  };
  if (before.monthly_prompts === after.monthly_prompts && before.free_from === after.free_from)
    return { ok: true };

  const table = supabaseAdmin.from('simulation_allowances');
  const { error: saveError } = await (prompts === null
    ? table.delete().eq('organization_id', org.id)
    : table.upsert({
        organization_id: org.id,
        monthly_prompts: prompts,
        free_from: after.free_from,
        updated_at: new Date().toISOString(),
      }));
  if (saveError) throw new Error(saveError.message);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: org.id,
    staff_email: email,
    action: 'simulation_allowance_changed',
    details: {
      before,
      after: {
        ...after,
        by_hand: byHand,
        // Without a number of staff's, a paid deal's counts again.
        ...(prompts === null && deal !== null && { deal }),
        ...(prompts === null && deal === null && trial && { trial: trial.limit }),
      },
    },
  });
  // The change stays; a failed log line is said in the server's log.
  if (logError) {
    console.error('[staff-simulation] Could not log the change for account', org.id, logError);
  }

  revalidatePath(`/dashboard/admin/accounts/${org.id}`);
  return { ok: true };
}
