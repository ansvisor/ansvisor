import type Stripe from 'stripe';
import { stripe } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * The nightly safety net for free trials without a card (00582): a trial
 * still marked trialing an hour after its end means Stripe's webhook was
 * missed; one read active with its flag on was set so by a $0 invoice's
 * event. Each is read again from Stripe and the workspace set to what it is
 * now: canceled (read-only, as the webhook would make it), or the plan a card
 * started. Server only.
 */

/** How long past its end a trial may still read trialing before it's checked. */
export const RECONCILE_GRACE_MS = 60 * 60 * 1000;

/** What a stale trial's workspace becomes, from its subscription now; null: leave it. */
export function reconciledUpdate(
  subscription: Pick<Stripe.Subscription, 'status' | 'metadata'>,
  current: string | null = 'trialing',
) {
  if (subscription.status === 'trialing') {
    // Read active by a $0 invoice's event: it's still the trial.
    return current === 'trialing' ? null : { subscription_status: 'trialing' };
  }
  if (subscription.status === 'canceled' || subscription.status === 'incomplete_expired') {
    return { subscription_status: 'canceled', plan: 'starter', cancel_at_period_end: false };
  }
  const plan = subscription.metadata?.plan_id === 'growth' ? 'growth' : 'starter';
  return { subscription_status: subscription.status, plan, trial_without_card: false };
}

/** Reads every stale no-card trial again; answers how many were checked and changed. */
export async function reconcileNoCardTrials(now = new Date()) {
  const before = new Date(now.getTime() - RECONCILE_GRACE_MS).toISOString();
  // Past its end and still trialing, or read active while the flag is on.
  const { data: stale, error } = await supabaseAdmin
    .from('organizations')
    .select('id, stripe_subscription_id, subscription_status')
    .eq('trial_without_card', true)
    .or(
      `subscription_status.eq.active,and(subscription_status.eq.trialing,subscription_ends_at.lt.${before})`,
    )
    .limit(200);
  if (error) throw error;

  let changed = 0;
  for (const org of stale ?? []) {
    if (!org.stripe_subscription_id) continue;
    try {
      const subscription = await stripe.subscriptions.retrieve(
        org.stripe_subscription_id as string,
      );
      const current = org.subscription_status as string | null;
      const update = reconciledUpdate(subscription, current);
      if (!update) continue;
      await supabaseAdmin
        .from('organizations')
        .update(update)
        .eq('id', org.id)
        .eq('subscription_status', current as string);
      changed += 1;
    } catch (err) {
      console.error('[no-card-reconcile] Could not read', org.id, err);
    }
  }
  return { checked: stale?.length ?? 0, changed };
}
