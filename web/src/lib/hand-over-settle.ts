import type { Json } from '@/types/supabase';
import { isSubscriptionActive } from '@/config/plans';
import { handOverEnd, handOverEnded, handOverOf } from '@/lib/hand-over';
import { overridesOf } from '@/lib/staff-plan-overrides';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** The columns a trial's days are kept in. */
interface SettleRow {
  plan?: string | null;
  subscription_status?: string | null;
  plan_overrides?: unknown;
}

/**
 * A handed-over account's trial as someone opens the dashboard: its days
 * start with the customer's first visit, and once they are over the account
 * stops here, before the page decides what it shows (the server's sweep does
 * the same within minutes, for an account nobody opens). Answers the columns
 * that changed, or null. Never throws: a write that failed is tried on the
 * next page. Server only; the caller has read the row for its own member.
 */
export async function settleHandOver(
  organizationId: string,
  row: SettleRow | null,
  now: Date = new Date(),
): Promise<{ subscription_status: string; plan_overrides: unknown } | null> {
  if (row?.plan !== 'enterprise' || !isSubscriptionActive(row.subscription_status)) return null;
  const handOver = handOverOf(row.plan_overrides);
  if (handOver?.access !== 'trial') return null;

  if (handOverEnded(handOver, now.getTime())) {
    const { error } = await supabaseAdmin
      .from('organizations')
      .update({
        subscription_status: 'canceled',
        staff_stopped_at: now.toISOString(),
        staff_stopped_status: 'active',
      })
      .eq('id', organizationId)
      .is('stripe_subscription_id', null)
      .eq('plan_overrides->handOver->>until', handOver.until as string);
    if (error) console.error('[hand-over] could not end a trial:', error.message);
    return { subscription_status: 'canceled', plan_overrides: row.plan_overrides };
  }

  if (handOver.opened || handOver.days === null) return null;
  const opened = now.toISOString();
  const overrides = {
    ...overridesOf(row.plan_overrides),
    handOver: { ...handOver, opened, until: handOverEnd(opened, handOver.days) },
  };
  const { error } = await supabaseAdmin
    .from('organizations')
    .update({ plan_overrides: overrides as unknown as Json })
    .eq('id', organizationId)
    .is('plan_overrides->handOver->>opened', null);
  if (error) {
    console.error('[hand-over] could not start a trial’s days:', error.message);
    return null;
  }
  return { subscription_status: row.subscription_status as string, plan_overrides: overrides };
}
