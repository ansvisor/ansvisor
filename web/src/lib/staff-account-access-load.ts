import { isSubscriptionActive } from '@/config/plans';
import { accessOf, type AccountAccessState } from '@/lib/staff-account-access';
import { isUuid } from '@/lib/staff-accounts';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * What an account may do, for its staff page. Null for one that isn't an
 * Enterprise account set up by hand without a Stripe subscription: its
 * access follows its plan (saveAccountAccess refuses it too).
 */
export async function loadAccountAccess(id: string): Promise<AccountAccessState | null> {
  if (!isUuid(id)) return null;
  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select(
      'plan, contract_plan, stripe_subscription_id, subscription_status, plan_overrides, automation_settings, prompt_writing',
    )
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org || org.plan !== 'enterprise' || org.contract_plan || org.stripe_subscription_id) {
    return null;
  }
  return accessOf(org, isSubscriptionActive(org.subscription_status));
}
