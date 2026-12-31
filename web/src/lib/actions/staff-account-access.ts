'use server';

import { revalidatePath } from 'next/cache';
import { isSubscriptionActive } from '@/config/plans';
import { isChatStaff } from '@/lib/chat/staff';
import { handOverEnded, handOverOf } from '@/lib/hand-over';
import { isUuid } from '@/lib/staff-accounts';
import { accessColumns, accessOf, parseAccess } from '@/lib/staff-account-access';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** Why it was refused, as the page words it. */
export type AccountAccessResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'not_found' | 'not_by_hand' | 'days_over' };

/**
 * Sets what an account set up by hand may do: closed, read only, a trial's rights or
 * everything (lib/staff-account-access.ts). Only an Enterprise account
 * without a contract plan or a Stripe subscription: any other plan's limits
 * and state are Stripe's.
 *
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there. An error from the database is thrown.
 */
export async function saveAccountAccess(
  organizationId: string,
  input: unknown,
): Promise<AccountAccessResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  const access = parseAccess(input);
  if (!isUuid(organizationId) || !access) return { ok: false, reason: 'invalid' };

  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select(
      'id, plan, contract_plan, stripe_subscription_id, subscription_status, staff_stopped_at, staff_stopped_status, plan_overrides, automation_settings, prompt_writing',
    )
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return { ok: false, reason: 'not_found' };
  if (org.plan !== 'enterprise' || org.contract_plan || org.stripe_subscription_id) {
    return { ok: false, reason: 'not_by_hand' };
  }

  const now = new Date();
  const active = isSubscriptionActive(org.subscription_status);
  const before = accessOf(org, active);
  const opens = access.level === 'trial' || access.level === 'full';
  const columns = accessColumns(org, access, now);
  // Counted from the first sign-in: so few days would end it at once.
  if (handOverEnded(handOverOf(columns.plan_overrides), now.getTime())) {
    return { ok: false, reason: 'days_over' };
  }
  const { error: writeError } = await supabaseAdmin
    .from('organizations')
    .update({
      ...columns,
      ...(opens
        ? { subscription_status: 'active', staff_stopped_at: null, staff_stopped_status: null }
        : active
          ? {
              subscription_status: 'canceled',
              staff_stopped_at: now.toISOString(),
              staff_stopped_status: org.subscription_status,
            }
          : {}),
    })
    .eq('id', org.id);
  if (writeError) throw new Error(writeError.message);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: org.id,
    staff_email: (user.email ?? '').trim().toLowerCase(),
    action: 'account_access_changed',
    details: { before: { access: before.level }, after: { access: access.level } },
  });
  if (logError) throw new Error(logError.message);
  revalidatePath(`/dashboard/admin/accounts/${org.id}`);
  revalidatePath('/dashboard/admin/accounts');
  revalidatePath('/dashboard');
  return { ok: true };
}
