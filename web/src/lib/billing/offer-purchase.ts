import { NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import type { Json } from '@/types/supabase';
import { DEFAULT_ACCESS, accessColumns } from '@/lib/staff-account-access';
import {
  boughtOfferOf,
  dealPrice,
  parseDeal,
  planOfferOf,
  type OfferChoice,
  type OfferInterval,
  type PlanDeal,
} from '@/lib/plan-offer';
import { PICKABLE_PLATFORMS, overridesOf, withPlatforms } from '@/lib/staff-plan-overrides';
import { alignPromptsToPlanForOrg } from '@/lib/plan-engines';
import { resumeTracking } from '@/lib/prompt-capacity';
import { DEAL_KEY } from '@/lib/simulation/access';
import { simulationEnabled } from '@/lib/simulation/flag';
import { stripe } from '@/lib/stripe';
import { syncAddOns } from './add-on-sync';
import { CHECKOUT_CANCELED_PARAM, CHECKOUT_CANCELED_VALUE } from './checkout-canceled';
import { startFirstTrackingRun } from './first-run';
import { periodEndIso } from './period-end';
import { CHECKOUT_USER_METADATA_KEY } from './trial-events';

/**
 * Buying from the plans staff offer a handed-over account (lib/plan-offer.ts):
 * Stripe Checkout at the offer's price, and the plan opened once Stripe says
 * its first invoice is paid, by the webhook or the return page, whichever
 * comes first. Until then the account stays as it was: a payment still being
 * confirmed (a bank debit) opens nothing. Server only.
 */

/** What Stripe Checkout's create takes. */
type CheckoutSessionParams = NonNullable<Parameters<Stripe['checkout']['sessions']['create']>[0]>;

/** The subscription's metadata naming what was bought from an offer. */
export const OFFER_METADATA_KEY = 'plan_offer';
const DEAL_METADATA_KEY = 'plan_deal';

/** A deal in one metadata value (500 characters at most): its platforms as places in the list. */
export function dealMetadata(deal: PlanDeal): string {
  const { name, monthlyUsd, yearlyUsd, prompts, brands, platforms, simulatedPrompts } = deal;
  const places = platforms.map((id) => PICKABLE_PLATFORMS.indexOf(id));
  const simulated = simulatedPrompts === undefined ? [] : [simulatedPrompts];
  return JSON.stringify([name, monthlyUsd, yearlyUsd, prompts, brands, places, ...simulated]);
}

/** The deal a subscription was bought with; null for anything not of its shape. */
export function dealOfMetadata(metadata: Stripe.Metadata | null | undefined): PlanDeal | null {
  try {
    const [name, monthlyUsd, yearlyUsd, prompts, brands, places, simulatedPrompts] = JSON.parse(
      metadata?.[DEAL_METADATA_KEY] ?? '',
    ) as unknown[];
    const platforms = Array.isArray(places) ? places.map((i) => PICKABLE_PLATFORMS[i]) : null;
    return parseDeal({ name, monthlyUsd, yearlyUsd, prompts, brands, platforms, simulatedPrompts });
  } catch {
    return null;
  }
}

/** Whether a subscription was bought from an offer. */
export function boughtFromOffer(metadata: Stripe.Metadata | null | undefined): boolean {
  return Boolean(metadata?.[OFFER_METADATA_KEY]);
}

/**
 * Stripe Checkout for a plan of the offer: its price at full, a card taken,
 * billed from today, with no trial, discount or promotion code box. A deal's
 * price is made here from what staff saved, never from the browser.
 */
export function offerCheckoutParams({
  customerId,
  organizationId,
  userId,
  interval,
  appUrl,
  ...bought
}: {
  customerId: string;
  organizationId: string;
  userId: string;
  interval: OfferInterval;
  appUrl: string;
} & (
  | { choice: 'deal'; deal: PlanDeal }
  | { choice: Exclude<OfferChoice, 'deal'>; priceId: string }
)): CheckoutSessionParams {
  const usd = bought.choice === 'deal' ? dealPrice(bought.deal, interval) : null;
  if (bought.choice === 'deal' && usd === null) throw new Error('The deal has no such price');
  return {
    mode: 'subscription',
    customer: customerId,
    line_items: [
      bought.choice === 'deal'
        ? {
            quantity: 1,
            price_data: {
              currency: 'usd',
              unit_amount: Math.round((usd as number) * 100),
              recurring: { interval },
              product_data: { name: bought.deal.name },
            },
          }
        : { price: bought.priceId, quantity: 1 },
    ],
    subscription_data: {
      metadata: {
        organization_id: organizationId,
        plan_id: bought.choice === 'deal' ? 'enterprise' : bought.choice,
        [OFFER_METADATA_KEY]: bought.choice,
        ...(bought.choice === 'deal' ? { [DEAL_METADATA_KEY]: dealMetadata(bought.deal) } : {}),
        // Who started it: the webhook's PostHog events are theirs (lib/billing/trial-events.ts).
        [CHECKOUT_USER_METADATA_KEY]: userId,
      },
    },
    payment_method_collection: 'always',
    success_url: `${appUrl}/api/stripe/success?session_id={CHECKOUT_SESSION_ID}`,
    // Marked, so Billing says nothing was charged (CheckoutCanceledNote).
    cancel_url: `${appUrl}/dashboard/settings/billing?${CHECKOUT_CANCELED_PARAM}=${CHECKOUT_CANCELED_VALUE}`,
    billing_address_collection: 'required',
    tax_id_collection: { enabled: true },
    customer_update: { address: 'auto', name: 'auto' },
  };
}

/**
 * How a subscription bought from an offer stands: `opened` just now,
 * `open` since before, `pending` until its first invoice is paid, or `none`
 * for one not bought from an offer or whose workspace isn't its customer's.
 */
export type OfferOpenResult =
  | { state: 'none' | 'pending' }
  | { state: 'opened' | 'open'; orgId: string; trackingJobId: string | null };

/** Whether the subscription's plan is the workspace's, opened now or before. */
export function offerIsOpen(result: OfferOpenResult): boolean {
  return result.state === 'opened' || result.state === 'open';
}

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  !value ? null : typeof value === 'string' ? value : value.id;

/**
 * Opens the plan a subscription has paid for: the trial's limits and its days
 * go, a deal's own limits come, and tracking starts when the offer says so.
 * Once per subscription (plan_overrides.bought names it), so a renewal's
 * invoice never undoes what staff changed since. Throws on a database
 * failure, so Stripe sends the event again.
 */
export async function openPaidOffer(
  subscriptionId: string,
  ctx: string,
  now: Date = new Date(),
): Promise<OfferOpenResult> {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ['latest_invoice'],
  });
  const { metadata } = subscription;
  const orgId = metadata?.organization_id;
  const customerId = idOf(subscription.customer as string | { id: string } | null);
  if (!boughtFromOffer(metadata) || !orgId || !customerId) return { state: 'none' };

  const { data: org, error: readError } = await supabaseAdmin
    .from('organizations')
    .select('id, subscription_status, plan_overrides, automation_settings, prompt_writing')
    .eq('id', orgId)
    .eq('stripe_customer_id', customerId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!org) {
    console.error(`[${ctx}] Offer bought but no workspace has its customer:`, orgId);
    return { state: 'none' };
  }
  if (boughtOfferOf(org.plan_overrides)?.subscription === subscription.id) {
    return { state: 'open', orgId: org.id, trackingJobId: null };
  }
  const invoice = subscription.latest_invoice;
  const paid = invoice && typeof invoice !== 'string' && invoice.status === 'paid';
  if (subscription.status !== 'active' || !paid) return { state: 'pending' };

  const deal = metadata[OFFER_METADATA_KEY] === 'deal' ? dealOfMetadata(metadata) : null;
  const planId = deal
    ? 'enterprise'
    : metadata[OFFER_METADATA_KEY] === 'growth'
      ? 'growth'
      : metadata[OFFER_METADATA_KEY] === 'starter'
        ? 'starter'
        : null;
  if (!planId) throw new Error(`Offer subscription ${subscription.id} names no plan`);

  const offer = planOfferOf(org.plan_overrides);
  const columns = accessColumns(org, { ...DEFAULT_ACCESS, level: 'full' }, now);
  const kept = {
    // Starter and Growth are the public plans: no limit staff once set stays.
    ...(deal ? overridesOf(columns.plan_overrides) : {}),
    // Kept, so the account still sees no other plan.
    offer: offer as unknown as Json,
    bought: { subscription: subscription.id, name: deal?.name ?? null },
    ...(deal && {
      maxPrompts: deal.prompts,
      maxBrands: deal.brands,
      // Undefined takes out a deal's from before.
      [DEAL_KEY]: deal.simulatedPrompts,
    }),
  };
  if (deal?.simulatedPrompts !== undefined) await dropOlderAllowance(org.id, subscription.created);
  const endsAt = periodEndIso(subscription);
  const { error } = await supabaseAdmin
    .from('organizations')
    .update({
      ...columns,
      plan_overrides: (deal ? withPlatforms(kept, deal.platforms) : kept) as Json,
      plan: planId,
      stripe_subscription_id: subscription.id,
      subscription_status: subscription.status,
      staff_stopped_at: null,
      staff_stopped_status: null,
      ...(endsAt ? { subscription_ends_at: endsAt } : {}),
      cancel_at_period_end: subscription.cancel_at_period_end ?? false,
    })
    .eq('id', org.id);
  if (error) throw new Error(error.message);
  console.log(`[${ctx}] Offered plan ${planId} opened for org`, org.id);

  // The plan is open: none of these undoes it.
  const settle = async (what: string, step: () => Promise<unknown>) => {
    try {
      await step();
    } catch (err) {
      console.error(`[${ctx}] ${what} failed for org`, org.id, err);
    }
  };
  await settle('Plan-engine alignment', () => alignPromptsToPlanForOrg(org.id, planId));
  if (offer?.startTracking) await settle('Starting tracking', () => resumeTracking(org.id));
  await settle('Add-on sync', () => syncAddOns(subscription.id));
  const trackingJobId = offer?.startTracking
    ? await startFirstTrackingRun({
        orgId: org.id,
        subscriptionStatus: subscription.status,
        purchaseStarted: subscription.created,
        ctx,
      })
    : null;
  return { state: 'opened', orgId: org.id, trackingJobId };
}

/**
 * The number of simulated prompts staff set before the purchase: the deal's
 * takes its place. One set since the purchase began stays and wins, however
 * often or late Stripe sends its events.
 */
async function dropOlderAllowance(orgId: string, purchaseStarted: number) {
  if (!simulationEnabled()) return;
  const { error } = await supabaseAdmin
    .from('simulation_allowances')
    .delete()
    .eq('organization_id', orgId)
    .lt('updated_at', new Date(purchaseStarted * 1000).toISOString());
  if (error) throw new Error(error.message);
}

/** Stripe's states of a subscription that is running, or may still start. */
const LIVE = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete']);

/**
 * Whether the customer has a subscription that runs or waits for its first
 * payment, read from Stripe: a second Checkout would start a second one
 * beside it, and a payment being confirmed isn't on the workspace yet.
 */
export async function hasLiveSubscription(customerId: string): Promise<boolean> {
  const { data } = await stripe.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 20,
  });
  return data.some((subscription) => LIVE.has(subscription.status));
}

/**
 * Whether the organization buys only what staff offer it: every other way to
 * buy or change a plan refuses it. Read with the service role; the caller has
 * checked who asks.
 */
export async function buysFromOffer(organizationId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('plan_overrides')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return planOfferOf(data?.plan_overrides) !== null;
}

/** The refusal every other way to buy or change a plan gives such an account. */
export function offerOnly() {
  return NextResponse.json(
    { error: 'Contact us to change your plan', code: 'offer_only' },
    { status: 403 },
  );
}
