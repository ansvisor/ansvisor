'use server';

import { revalidatePath } from 'next/cache';
import { getPlan, type PlanId } from '@/config/plans';
import { isChatStaff } from '@/lib/chat/staff';
import { dailyRunsAllowedOn, isDailyRuns } from '@/lib/daily-runs';
import { isUuid } from '@/lib/staff-accounts';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Set how many runs a day a workspace's prompts may have (00638), from
 * Ansvisor staff's page for its account: 1 turns it off, 2 to 4 let its
 * Admins and Managers ask a prompt that often. Only for a Growth or
 * Enterprise account (turning it off works on any plan). Lowering it brings
 * every prompt above the new allowance down to it at once, so the prompt
 * locations they count go down with it; nothing else is changed or deleted.
 *
 * Only the server writes the column (the 00631 guard refuses it from an end
 * user's JWT), so this writes with the admin client, keyed by the
 * workspace's id from the page. Each change is logged with the workspace's
 * other staff changes (staff_account_changes).
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. A refusal comes back as a reason the card words; an error from
 * the database is thrown.
 */

export type DailyRunsSaveResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'not_found' | 'plan' };

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

/** Rows updated per call, so a large workspace never sends one huge list. */
const SET_CHUNK = 200;

/** Saves the workspace's allowance, brings its prompts within it, and logs who did it. */
export async function saveDailyRuns(
  organizationId: string,
  allowance: unknown,
): Promise<DailyRunsSaveResult> {
  const email = await staffEmail();
  if (!isUuid(organizationId) || !isDailyRuns(allowance)) return { ok: false, reason: 'invalid' };

  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('id, plan, max_daily_runs')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return { ok: false, reason: 'not_found' };
  const row = org as { id: string; plan: string | null; max_daily_runs: number | null };
  const planId: PlanId = getPlan(row.plan).id;
  if (allowance > 1 && !dailyRunsAllowedOn(planId)) return { ok: false, reason: 'plan' };

  const before = isDailyRuns(row.max_daily_runs) ? row.max_daily_runs : 1;
  if (before === allowance) return { ok: true };

  const { error: updateError } = await supabaseAdmin
    .from('organizations')
    .update({ max_daily_runs: allowance })
    .eq('id', row.id);
  if (updateError) throw new Error(updateError.message);

  if (allowance < before) await lowerPrompts(row.id, allowance);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: row.id,
    staff_email: email,
    action: 'daily_runs_changed',
    details: { before: { max_daily_runs: before }, after: { max_daily_runs: allowance } },
  });
  // The change stays; a failed log line is said in the server's log.
  if (logError) {
    console.error('[staff-daily-runs] Could not log the change for account', row.id, logError);
  }

  revalidatePath(`/dashboard/admin/accounts/${row.id}`);
  return { ok: true };
}

/** Brings every prompt of the workspace above `allowance` runs a day down to it. */
async function lowerPrompts(organizationId: string, allowance: number): Promise<void> {
  const { data: brands, error: brandError } = await supabaseAdmin
    .from('brands')
    .select('id')
    .eq('organization_id', organizationId);
  if (brandError) throw new Error(brandError.message);
  const brandIds = (brands ?? []).map((brand) => brand.id as string);
  for (let i = 0; i < brandIds.length; i += SET_CHUNK) {
    const { data: sets, error: setError } = await supabaseAdmin
      .from('prompt_sets')
      .select('id')
      .in('brand_id', brandIds.slice(i, i + SET_CHUNK));
    if (setError) throw new Error(setError.message);
    const setIds = (sets ?? []).map((set) => set.id as string);
    for (let j = 0; j < setIds.length; j += SET_CHUNK) {
      const { error: promptError } = await supabaseAdmin
        .from('prompts')
        .update({ daily_runs: allowance })
        .in('prompt_set_id', setIds.slice(j, j + SET_CHUNK))
        .gt('daily_runs', allowance);
      if (promptError) throw new Error(promptError.message);
    }
  }
}
