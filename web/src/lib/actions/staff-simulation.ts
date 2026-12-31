'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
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
 * Sets the prompts a workspace may simulate a month (00823), on any plan,
 * more or less than its plan's; null gives the plan's back. The server reads
 * it at the next start. Logged with the workspace's other staff changes.
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts). Written with the admin
 * client, keyed by the workspace's id from the page.
 */
export async function saveSimulationAllowance(
  organizationId: string,
  monthly: number | null,
): Promise<SimulationAllowanceResult> {
  const email = await staffEmail();
  const valid =
    monthly === null || (Number.isInteger(monthly) && monthly >= 0 && monthly <= MAX_WRITING);
  if (!isUuid(organizationId) || !valid) return { ok: false, reason: 'invalid' };

  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('id, simulation_allowances(monthly_prompts)')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return { ok: false, reason: 'not_found' };

  const own = org.simulation_allowances as unknown as { monthly_prompts: number } | null;
  const before = own?.monthly_prompts ?? null;
  if (before === monthly) return { ok: true };

  const table = supabaseAdmin.from('simulation_allowances');
  const { error: saveError } = await (monthly === null
    ? table.delete().eq('organization_id', org.id)
    : table.upsert({
        organization_id: org.id,
        monthly_prompts: monthly,
        updated_at: new Date().toISOString(),
      }));
  if (saveError) throw new Error(saveError.message);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: org.id,
    staff_email: email,
    action: 'simulation_allowance_changed',
    details: { before: { monthly_prompts: before }, after: { monthly_prompts: monthly } },
  });
  // The change stays; a failed log line is said in the server's log.
  if (logError) {
    console.error('[staff-simulation] Could not log the change for account', org.id, logError);
  }

  revalidatePath(`/dashboard/admin/accounts/${org.id}`);
  return { ok: true };
}
