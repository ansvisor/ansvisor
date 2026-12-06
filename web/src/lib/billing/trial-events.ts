import { createHash } from 'node:crypto';
import type Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { capturePostHog } from '@/lib/posthog-server';
import { TRIAL_OFFER_METADATA_KEY } from './trial-offer';

/**
 * The trial's and the plan's life in PostHog, from Stripe's webhook: what
 * Stripe did, not what was clicked. The onboarding's `onboarding_plan_selected`
 * is sent on the click, before Checkout and the card; these are sent once
 * Stripe has the subscription (docs/analytics/billing-events.md).
 *
 * - `trial_started`: a Checkout finished with a trialing subscription.
 * - `plan_purchased`: a Checkout finished with an active subscription (paid at
 *   once), or a delayed payment went through (incomplete → active).
 * - `trial_converted`: trialing → active, the first paid invoice.
 * - `trial_canceled`: set to cancel at its period end while trialing; or
 *   ended during its trial without having been set to (canceled at once).
 *   A trial set to cancel that then ends is counted once, when it was set.
 *
 * The person is the user who started the Checkout (the subscription's
 * `checkout_user_id`, the id the browser identifies with), else the
 * organization's first admin, so the events join the browser's funnel.
 *
 * Once per Stripe event: the PostHog `uuid` is made from the Stripe event's
 * id and the timestamp is the Stripe event's, so a webhook Stripe sends again
 * is the same event to PostHog, which keeps one. Never throws: a failure is
 * logged (`[billing-events]`, the subscription id, never an e-mail or a
 * name) and the webhook goes on.
 *
 * Plain module, server only.
 */

export const BILLING_EVENTS = {
  trialStarted: 'trial_started',
  trialConverted: 'trial_converted',
  trialCanceled: 'trial_canceled',
  planPurchased: 'plan_purchased',
} as const;

export type BillingEventName = (typeof BILLING_EVENTS)[keyof typeof BILLING_EVENTS];

/** The subscription's metadata key for the user who started its Checkout. */
export const CHECKOUT_USER_METADATA_KEY = 'checkout_user_id';

type Subscription = Pick<
  Stripe.Subscription,
  | 'id'
  | 'status'
  | 'metadata'
  | 'items'
  | 'trial_end'
  | 'discounts'
  | 'cancel_at_period_end'
  | 'canceled_at'
  | 'ended_at'
>;

/** What is read of a Stripe event: any `Stripe.Event` is one. */
type StripeEvent = {
  id: string;
  type: string;
  created: number;
  data: { previous_attributes?: unknown };
};

export type BillingEvent = { name: BillingEventName; properties: Record<string, unknown> };

function log(line: string, level: 'log' | 'warn' = 'log'): void {
  console[level](`[billing-events] ${line}`);
}

const isoOf = (seconds: number | null | undefined): string | null =>
  seconds ? new Date(seconds * 1000).toISOString() : null;

/** The plan's billing period: month or year, or null when Stripe doesn't say. */
function intervalOf(sub: Subscription): string | null {
  return sub.items?.data?.[0]?.price?.recurring?.interval ?? null;
}

const hasDiscount = (sub: Subscription) => (sub.discounts ?? []).length > 0;

/**
 * Which event a Stripe webhook event is, if any: the rules above. The
 * organization's id is the subscription's, else the one the webhook found.
 */
export function billingEventOf(
  event: StripeEvent,
  sub: Subscription,
  orgId: string | null = null,
): BillingEvent | null {
  const previous = (event.data.previous_attributes ?? {}) as Partial<Stripe.Subscription>;
  const base = {
    organization_id: sub.metadata?.organization_id || orgId,
    plan_id: sub.metadata?.plan_id || null,
    interval: intervalOf(sub),
  };
  const withName = (name: BillingEventName, more: Record<string, unknown>): BillingEvent => ({
    name,
    properties: { ...base, ...more },
  });

  switch (event.type) {
    case 'checkout.session.completed':
      if (sub.status === 'trialing') {
        return withName(BILLING_EVENTS.trialStarted, {
          trial_end: isoOf(sub.trial_end),
          has_first_month_offer: Boolean(sub.metadata?.[TRIAL_OFFER_METADATA_KEY]),
        });
      }
      if (sub.status === 'active') {
        return withName(BILLING_EVENTS.planPurchased, {
          has_discount: hasDiscount(sub),
          source: 'checkout',
        });
      }
      // Incomplete (a delayed payment): its update to active is the purchase.
      return null;

    case 'customer.subscription.updated':
      if (previous.status === 'trialing' && sub.status === 'active') {
        return withName(BILLING_EVENTS.trialConverted, { has_discount: hasDiscount(sub) });
      }
      if (previous.status === 'incomplete' && sub.status === 'active') {
        return withName(BILLING_EVENTS.planPurchased, {
          has_discount: hasDiscount(sub),
          source: 'delayed_payment',
        });
      }
      if (
        sub.status === 'trialing' &&
        sub.cancel_at_period_end &&
        previous.cancel_at_period_end === false
      ) {
        return withName(BILLING_EVENTS.trialCanceled, {
          trial_end: isoOf(sub.trial_end),
          when: 'scheduled',
        });
      }
      return null;

    case 'customer.subscription.deleted': {
      // Ended during its trial, and not one set to cancel (counted when it was set).
      const endedAt = sub.ended_at ?? sub.canceled_at;
      if (sub.trial_end && endedAt && endedAt <= sub.trial_end && !sub.cancel_at_period_end) {
        return withName(BILLING_EVENTS.trialCanceled, {
          trial_end: isoOf(sub.trial_end),
          when: 'ended',
        });
      }
      return null;
    }

    default:
      return null;
  }
}

/**
 * The PostHog uuid for one Stripe event's PostHog event: the same on every
 * delivery of that Stripe event, so PostHog keeps one.
 */
export function dedupeUuid(stripeEventId: string, name: string): string {
  const hex = createHash('sha256').update(`stripe:${stripeEventId}:${name}`).digest('hex');
  // Shaped as a version-5 style UUID, which PostHog's uuid field takes.
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `${((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

/** The organization's first admin, the person who signed up with it; null if none. */
async function firstAdminOf(orgId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('organization_id', orgId)
    .eq('role', 'admin')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`admin read failed: ${error.message}`);
  return (data as { id: string } | null)?.id ?? null;
}

/**
 * Send the event a Stripe webhook event is, if any, to PostHog. Never
 * throws, and never makes the webhook fail.
 */
export async function sendBillingEvent(
  event: StripeEvent,
  sub: Subscription,
  orgId: string | null = null,
): Promise<void> {
  const sub$ = `sub=${sub.id}`;
  try {
    const billing = billingEventOf(event, sub, orgId);
    if (!billing) return;
    if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) return;
    const org = billing.properties.organization_id as string | null;
    if (!org) {
      log(`skip: ${billing.name} no_org ${sub$}`, 'warn');
      return;
    }
    const distinctId = sub.metadata?.[CHECKOUT_USER_METADATA_KEY] || (await firstAdminOf(org));
    if (!distinctId) {
      log(`skip: ${billing.name} no_person ${sub$}`, 'warn');
      return;
    }
    const outcome = await capturePostHog(billing.name, distinctId, billing.properties, {
      uuid: dedupeUuid(event.id, billing.name),
      timestamp: new Date(event.created * 1000).toISOString(),
    });
    if (outcome.result === 'accepted') {
      log(`sent: ${billing.name} ${sub$}`);
    } else {
      log(`posthog_${outcome.reason}: ${billing.name} ${sub$}`, 'warn');
    }
  } catch (err) {
    log(
      `failed: ${err instanceof Error ? err.message : 'error'} ${sub$} (webhook goes on)`,
      'warn',
    );
  }
}
