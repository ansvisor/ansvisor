/**
 * Ends the trials of handed-over accounts whose days are over (owner,
 * 2026-12-31): the account stops as when staff stop it by hand, so nothing
 * is tracked, written or spent for it any more. The web ends one too, as
 * soon as someone opens it (web/src/lib/hand-over-settle.ts); this is for
 * those nobody opens.
 */

import supabaseAdmin from '../config/supabase.js';
import { isCloud } from '../config/plans.js';

/**
 * @param {Date} [now]
 * @returns {Promise<number>} How many were ended.
 */
export async function endDueHandOvers(now = new Date()) {
  if (!isCloud()) return 0;
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .update({
      subscription_status: 'canceled',
      staff_stopped_at: now.toISOString(),
      staff_stopped_status: 'active',
    })
    .eq('plan', 'enterprise')
    .eq('subscription_status', 'active')
    .is('stripe_subscription_id', null)
    .eq('plan_overrides->handOver->>access', 'trial')
    // Both are ISO times in UTC, so their text sorts as they do.
    .lte('plan_overrides->handOver->>until', now.toISOString())
    .select('id');
  if (error) throw new Error(`hand-overs: ${error.message}`);
  return (data ?? []).length;
}
