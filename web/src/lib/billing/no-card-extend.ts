import type Stripe from 'stripe';
import { NO_CARD_TRIAL } from '@/config/plans';
import { stripe, priceIdFor } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { alignPromptsToPlanForOrg } from '@/lib/plan-engines';
import { capturePostHog } from '@/lib/posthog-server';
import { planItemOf } from './add-ons';
import { TRIAL_DAYS } from './trial';
import { askTrialBillingEmail } from './trial-billing-email';
import { firstCharge } from './trial-ending';

/**
 * The no-card trial's one-time extension (00655; owner, 2026-12-22), the
 * "hybrid trial": sign-up stays without a card, and while that trial runs an
 * admin adds a card once per workspace. Then:
 *
 * - the trial runs NO_CARD_TRIAL.extension.days more, to TRIAL_DAYS + 7 days
 *   from its start (Stripe's trial_start), $0 today, no proration;
 * - it tracks NO_CARD_TRIAL.extension.maxPrompts on the platforms of the
 *   plan chosen (config/plans applyNoCardTrial, by
 *   organizations.no_card_trial_extended_at and no_card_trial_plan); agents
 *   and the API stay withheld;
 * - the plan and period chosen are charged on the card when it ends (full
 *   price: the extension is the offer), as a saved card's are.
 *
 * Once only, whoever finishes it (Checkout's return page, the webhook, a
 * retry): the database claims the extension first
 * (no_card_trial_extended_at is null → now), and Stripe's trial end is
 * computed from the trial's start, never added to the current end, so a
 * second update can't move it again. A Stripe update that fails releases the
 * claim. Never offered once the trial ended: then a card starts the plan
 * (lib/billing/no-card-add-card.ts `now`).
 *
 * After it: the trial_extended PostHog event and the "trial extended"
 * e-mail (lib/billing/trial-billing-email.ts). Plain module, server only.
 */

/** Marks the Stripe subscription as extended, for whoever reads it there. */
export const EXTENDED_METADATA_KEY = 'trial_extended';

const DAY_S = 24 * 60 * 60;

/** The extended trial's end, in Unix seconds: TRIAL_DAYS + the extension from its start. */
export function extendedTrialEnd(trialStart: number): number {
  return trialStart + (TRIAL_DAYS + NO_CARD_TRIAL.extension.days) * DAY_S;
}

export type ExtendPlan = 'starter' | 'growth';
export type ExtendInterval = 'month' | 'year';

/** How extending went: `extended` also when it had been, by this card. */
export type ExtendResult =
  | { kind: 'extended'; endsAt: string | null }
  /** Used before, or not a running trial without a card: nothing changed. */
  | { kind: 'unavailable' }
  /** Stripe refused the update: the claim was released, nothing changed. */
  | { kind: 'failed' };

/** The trial, as extending reads it. */
export interface ExtendTrial {
  id: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  no_card_trial_plan?: string | null;
}

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  !value ? null : typeof value === 'string' ? value : value.id;

/**
 * Extends the trial once, on `paymentMethod` (the card just added) or the
 * one saved to it. The caller read the organization (a running trial
 * without a card, its own) and checked the card is the customer's.
 */
export async function extendNoCardTrial(
  org: ExtendTrial,
  { planId, interval }: { planId: ExtendPlan; interval: ExtendInterval },
  paymentMethod: string | null,
): Promise<ExtendResult> {
  const claimedAt = new Date().toISOString();
  const { data: claimed } = await supabaseAdmin
    .from('organizations')
    .update({ no_card_trial_extended_at: claimedAt, no_card_trial_plan: planId })
    .eq('id', org.id)
    .eq('trial_without_card', true)
    .eq('subscription_status', 'trialing')
    .is('no_card_trial_extended_at', null)
    .select('id');
  if (!claimed?.length) {
    // Claimed before: by this card's other finisher, or used already.
    const { data: row } = await supabaseAdmin
      .from('organizations')
      .select('no_card_trial_extended_at, subscription_ends_at')
      .eq('id', org.id)
      .maybeSingle();
    return row?.no_card_trial_extended_at
      ? { kind: 'extended', endsAt: (row.subscription_ends_at as string | null) ?? null }
      : { kind: 'unavailable' };
  }
  const release = () =>
    supabaseAdmin
      .from('organizations')
      .update({
        no_card_trial_extended_at: null,
        no_card_trial_plan: org.no_card_trial_plan ?? null,
      })
      .eq('id', org.id)
      .eq('no_card_trial_extended_at', claimedAt);

  let updated: Stripe.Subscription;
  try {
    const subscription = await stripe.subscriptions.retrieve(org.stripe_subscription_id);
    if (subscription.status !== 'trialing' || !subscription.trial_start) {
      await release();
      return { kind: 'unavailable' };
    }
    const card =
      paymentMethod ?? idOf(subscription.default_payment_method as string | { id: string } | null);
    if (!card) {
      // Without a card Stripe would cancel it at the new end: never extended so.
      await release();
      return { kind: 'unavailable' };
    }
    const item = planItemOf(subscription.items.data);
    const priceId = priceIdFor(planId, interval);
    if (!priceId) console.error('[extend] Missing the price for', planId, interval);
    const switchTo = item && priceId && item.price.id !== priceId ? { id: item.id, priceId } : null;
    updated = await stripe.subscriptions.update(
      subscription.id,
      {
        default_payment_method: card,
        trial_end: extendedTrialEnd(subscription.trial_start),
        proration_behavior: 'none',
        ...(switchTo ? { items: [{ id: switchTo.id, price: switchTo.priceId }] } : {}),
        metadata: { plan_id: planId, [EXTENDED_METADATA_KEY]: 'true' },
      },
      { idempotencyKey: `no-card-extend-${org.id}-${claimedAt}` },
    );
  } catch (err) {
    console.error('[extend] Stripe refused the extension:', err);
    await release();
    return { kind: 'failed' };
  }

  const endsAt = updated.trial_end ? new Date(updated.trial_end * 1000).toISOString() : null;
  if (endsAt) {
    await supabaseAdmin
      .from('organizations')
      .update({ subscription_ends_at: endsAt })
      .eq('id', org.id);
  }
  // Its prompts run on the chosen plan's platforms now (the trial stays on Starter).
  try {
    await alignPromptsToPlanForOrg(org.id, 'starter');
  } catch (err) {
    console.error('[extend] Plan-engine alignment threw:', err);
  }
  return { kind: 'extended', endsAt };
}

/**
 * What follows a new extension: the trial_extended PostHog event, and the
 * "trial extended" e-mail with Stripe's first charge. Never throws.
 */
export async function afterExtension(
  org: { id: string; stripe_subscription_id: string },
  {
    userId,
    planId,
    interval,
    endsAt,
  }: { userId: string | null; planId: ExtendPlan; interval: ExtendInterval; endsAt: string | null },
): Promise<void> {
  if (userId) {
    await capturePostHog('trial_extended', userId, {
      organization_id: org.id,
      plan_id: planId,
      interval,
      trial_end: endsAt,
    }).catch(() => {});
  }
  try {
    const charge = await firstCharge(stripe, org.stripe_subscription_id);
    const outcome = await askTrialBillingEmail({
      organizationId: org.id,
      kind: 'extended',
      endsAt,
      amount: charge?.amount ?? null,
    });
    if (outcome.result !== 'accepted') console.warn(`[extend] e-mail ${outcome.reason}`);
  } catch (err) {
    console.error('[extend] The e-mail threw:', err);
  }
}
