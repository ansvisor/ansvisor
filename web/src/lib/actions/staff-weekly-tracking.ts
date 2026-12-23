'use server';

import { revalidatePath } from 'next/cache';
import { PLANS, toPlanId } from '@/config/plans';
import { isChatStaff } from '@/lib/chat/staff';
import { isUuid } from '@/lib/staff-accounts';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { toWeeklyTrackingOverride, weeklyTrackingAllowed } from '@/lib/weekly-tracking';

/**
 * Set a workspace's weekly tracking (00659) from Ansvisor staff's page for
 * its account: 'plan' follows its plan (Growth and Enterprise have it),
 * 'on' gives it to a plan without it, 'off' takes it away. Where the
 * workspace no longer has it, every weekly prompt goes back to daily at
 * once (it counts and runs as daily anyway); nothing is deleted.
 *
 * Only the server writes the column (the 00631 guard refuses it from an end
 * user's JWT), so this writes with the admin client, keyed by the
 * workspace's id from the page. Each change is logged with the workspace's
 * other staff changes (staff_account_changes, 00661).
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. A refusal comes back as a reason the card words; an error from
 * the database is thrown.
 */

export type WeeklyTrackingSaveResult =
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

/** Rows updated per call, so a large workspace never sends one huge list. */
const SET_CHUNK = 200;

/** Saves the workspace's override, moves its weekly prompts back where it lost it, and logs it. */
export async function saveWeeklyTracking(
  organizationId: string,
  choice: unknown,
): Promise<WeeklyTrackingSaveResult> {
  const email = await staffEmail();
  if (!isUuid(organizationId) || (choice !== 'plan' && choice !== 'on' && choice !== 'off')) {
    return { ok: false, reason: 'invalid' };
  }
  const next = choice === 'plan' ? null : choice;

  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('id, plan, weekly_tracking')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return { ok: false, reason: 'not_found' };
  const row = org as { id: string; plan: string | null; weekly_tracking: unknown };
  const before = toWeeklyTrackingOverride(row.weekly_tracking);
  if (before === next) return { ok: true };

  const { error: updateError } = await supabaseAdmin
    .from('organizations')
    .update({ weekly_tracking: next })
    .eq('id', row.id);
  if (updateError) throw new Error(updateError.message);

  if (!weeklyTrackingAllowed(PLANS[toPlanId(row.plan)], next)) await promptsBackToDaily(row.id);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: row.id,
    staff_email: email,
    action: 'weekly_tracking_changed',
    details: { before: { weekly_tracking: before }, after: { weekly_tracking: next } },
  });
  // The change stays; a failed log line is said in the server's log.
  if (logError) {
    console.error('[staff-weekly-tracking] Could not log the change for account', row.id, logError);
  }

  revalidatePath(`/dashboard/admin/accounts/${row.id}`);
  return { ok: true };
}

/** Every weekly prompt of the workspace back to daily. */
async function promptsBackToDaily(organizationId: string): Promise<void> {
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
        .update({ tracking_frequency: 'daily' })
        .in('prompt_set_id', setIds.slice(j, j + SET_CHUNK))
        .eq('tracking_frequency', 'weekly');
      if (promptError) throw new Error(promptError.message);
    }
  }
}
