import type Stripe from 'stripe';
import { stripe, priceIdFor } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { alignPromptsToPlanForOrg } from '@/lib/plan-engines';
import { capturePostHog } from '@/lib/posthog-server';
import { firstMonthOfferOn } from '@/config/plans';
import { planItemOf } from './add-ons';
import { FIRST_MONTH_CODE } from './plan-purchase';
import { findPromotionCode } from './promo-code';
import { NO_CARD_METADATA_KEY } from './no-card-trial';
import { isContractPlanId, type ContractPlanId } from '@/lib/agency-plans';
import { agencyPriceId, agencySwitchParams } from './agency-purchase';
import { openAgencyPlan } from './agency-open';
import { afterExtension, extendNoCardTrial } from './no-card-extend';

/**
 * A card added to a free trial that started without one (00582,
 * lib/billing/no-card-trial.ts). Two ways, as the owner set them on
 * 2026-12-04, since more than the trial tracks is paid for:
 *
 * - `now`: the plan chosen starts today. The trial ends, the first period is
 *   charged on the card (a monthly plan with the first-month offer, while
 *   it's on), and the plan's own limits open. Nothing changes unless it's
 *   paid.
 * - `later`: the card is saved and the trial goes on with its smaller limits;
 *   the plan chosen starts on the card when the trial ends, billed as chosen
 *   (a monthly plan with the first-month offer, while it's on), instead of
 *   the trial being canceled (owner, 2026-12-12). The trial is Starter
 *   monthly: another plan or period switches its price now, charged only at
 *   the trial's end (saveForTrialEnd).
 * - `extend`: the hybrid trial's one-time extension (00655; owner,
 *   2026-12-22, lib/billing/no-card-extend.ts): the card is saved as for
 *   `later`, and the trial runs 7 days more with larger limits, once per
 *   workspace. A card added for it after the extension was used is saved
 *   as for `later`.
 *
 * Stripe Checkout in setup mode takes the card (addCardSessionParams); its
 * return page (api/stripe/add-card) and the webhook's
 * checkout.session.completed both finish it, whichever comes first. A trial
 * whose card is saved starts now with that card (startNoCardPlanNow), no
 * Checkout.
 *
 * An agency plan bought from such a trial (api/stripe/agency, agency PR 1)
 * comes this way too, `now` only: the trial never runs at agency size. It
 * opens once the first invoice is paid (lib/billing/agency-open.ts).
 * Server only.
 */

/** The Checkout Session's metadata marking it as a no-card trial's card. */
export const ADD_CARD_METADATA_KEY = 'no_card_add_card';

export type AddCardPlan = 'starter' | 'growth' | ContractPlanId;
export type AddCardInterval = 'month' | 'year';
export type AddCardStart = 'now' | 'later' | 'extend';

/** The plan that starts, how it's billed, and when: today, or when the trial ends. */
export interface AddCardChoice {
  planId: AddCardPlan;
  interval: AddCardInterval;
  start: AddCardStart;
}

/** The Checkout Session that takes the card: setup mode, the choice in its metadata. */
export function addCardSessionParams({
  customerId,
  organizationId,
  choice,
  userId,
  appUrl,
}: {
  customerId: string;
  organizationId: string;
  choice: AddCardChoice;
  userId: string;
  appUrl: string;
}): NonNullable<Parameters<typeof stripe.checkout.sessions.create>[0]> {
  const { planId, interval, start } = choice;
  const metadata = {
    [ADD_CARD_METADATA_KEY]: 'true',
    organization_id: organizationId,
    plan_id: planId,
    interval,
    start,
    user_id: userId,
  };
  return {
    mode: 'setup',
    customer: customerId,
    payment_method_types: ['card'],
    metadata,
    setup_intent_data: { metadata },
    success_url: `${appUrl}/api/stripe/add-card?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/dashboard/settings/billing`,
  };
}

/** How finishing the card went. */
export type AddCardResult =
  | { kind: 'started'; planId: AddCardPlan }
  | { kind: 'saved' }
  /** The trial extended once with the card (00655). */
  | { kind: 'extended' }
  /** The card was refused for the first payment: nothing changed but the saved card. */
  | { kind: 'payment_failed' }
  /** An agency plan charged, its payment not confirmed yet: it opens when Stripe confirms it. */
  | { kind: 'pending' }
  /** Not a no-card trial's card, not complete, or already finished. */
  | { kind: 'none' };

function asPlan(value: unknown): AddCardPlan | null {
  return value === 'starter' || value === 'growth' || isContractPlanId(value) ? value : null;
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value.id;
}

/** The first-month offer's promotion code for a monthly plan, while the offer is on. */
async function firstMonthDiscount(
  interval: AddCardInterval,
  customerId: string,
): Promise<Stripe.SubscriptionUpdateParams['discounts']> {
  if (interval !== 'month' || !firstMonthOfferOn()) return undefined;
  const found = await findPromotionCode(stripe, FIRST_MONTH_CODE, customerId).catch(() => null);
  return found ? [{ promotion_code: found.id }] : undefined;
}

/** A trial without a card, read for the card: null when it isn't one. */
async function readTrial(organizationId: string) {
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select(
      'id, stripe_customer_id, stripe_subscription_id, subscription_status, trial_without_card, no_card_trial_card_at, no_card_trial_plan, no_card_trial_extended_at',
    )
    .eq('id', organizationId)
    .single();
  if (
    !org?.stripe_customer_id ||
    !org.stripe_subscription_id ||
    org.trial_without_card !== true ||
    org.subscription_status !== 'trialing'
  ) {
    return null;
  }
  return org as {
    id: string;
    stripe_customer_id: string;
    stripe_subscription_id: string;
    no_card_trial_card_at: string | null;
    no_card_trial_plan: string | null;
    no_card_trial_extended_at: string | null;
  };
}

/**
 * Starts the plan today on the trial's card: the trial ends and the first
 * period is charged. Nothing else changes unless it's paid. The caller holds
 * the trial (it's the organization's, without a card's limits lifted yet).
 */
async function startNow(
  org: { id: string; stripe_customer_id: string; stripe_subscription_id: string },
  { planId, interval }: { planId: AddCardPlan; interval: AddCardInterval },
  paymentMethod: string | null,
): Promise<AddCardResult> {
  const agency = isContractPlanId(planId);
  const priceId = agency ? agencyPriceId(planId, interval) : priceIdFor(planId, interval);
  if (!priceId) {
    console.error('[add-card] Missing the price for', planId, interval);
    return { kind: 'none' };
  }
  const subscription = await stripe.subscriptions.retrieve(org.stripe_subscription_id);
  const itemId = planItemOf(subscription.items.data)?.id;
  if (!itemId) return { kind: 'none' };
  // Ending the trial with no card on file makes Stripe cancel it, with no
  // error (trial_settings' missing_payment_method, tried in test mode): never
  // without one.
  const card =
    paymentMethod ?? idOf(subscription.default_payment_method as string | { id: string } | null);
  const customer = card ? null : await stripe.customers.retrieve(org.stripe_customer_id);
  const customerCard =
    customer && !customer.deleted
      ? idOf(customer.invoice_settings?.default_payment_method as string | { id: string } | null)
      : null;
  if (!card && !customerCard) return { kind: 'payment_failed' };
  if (agency)
    return startAgencyNow(org, subscription, { preset: planId, priceId, itemId }, paymentMethod);
  const discounts = await firstMonthDiscount(interval, org.stripe_customer_id);

  let updated: Stripe.Subscription;
  try {
    updated = await stripe.subscriptions.update(subscription.id, {
      items: [{ id: itemId, price: priceId }],
      trial_end: 'now',
      proration_behavior: 'none',
      // A declined card (or one its bank wants confirmed) is an error, and
      // the trial carries on, as Billing's "start now" has it.
      payment_behavior: 'error_if_incomplete',
      ...(paymentMethod ? { default_payment_method: paymentMethod } : {}),
      metadata: { plan_id: planId, [NO_CARD_METADATA_KEY]: '' },
      ...(discounts ? { discounts } : {}),
    });
  } catch (err) {
    console.error('[add-card] The first payment failed:', err);
    return { kind: 'payment_failed' };
  }

  await supabaseAdmin
    .from('organizations')
    .update({ trial_without_card: false, plan: planId, subscription_status: updated.status })
    .eq('id', org.id);
  try {
    await alignPromptsToPlanForOrg(org.id, planId);
  } catch (err) {
    console.error('[add-card] Plan-engine alignment threw:', err);
  }
  return { kind: 'started', planId };
}

/**
 * An agency plan bought from the trial: the trial ends today on the agency
 * price, paid at once at full price (no offer), and the plan opens only once
 * that invoice is paid. A refused card changes nothing.
 */
async function startAgencyNow(
  org: { id: string },
  subscription: Stripe.Subscription,
  { preset, priceId, itemId }: { preset: ContractPlanId; priceId: string; itemId: string },
  paymentMethod: string | null,
): Promise<AddCardResult> {
  let updated: Stripe.Subscription;
  try {
    updated = await stripe.subscriptions.update(
      subscription.id,
      agencySwitchParams({
        organizationId: org.id,
        preset,
        priceId,
        itemId,
        trialing: subscription.status === 'trialing',
        paymentMethod,
      }),
    );
  } catch (err) {
    console.error('[add-card] The agency plan payment failed:', err);
    return { kind: 'payment_failed' };
  }
  const opened = await openAgencyPlan(updated, 'add-card');
  return opened.opened ? { kind: 'started', planId: preset } : { kind: 'pending' };
}

/**
 * Saves the card for the trial's end: the plan chosen starts on it then. The
 * trial is Starter monthly; another plan or period switches its price now,
 * with no proration, so nothing is charged until the trial ends, and then
 * the plan chosen is. Its plan_id follows, which the webhook leaves alone
 * while the trial runs (updatedSubscriptionPlan): the trial keeps Starter and
 * its limits until it ends. Only while the subscription trials.
 */
async function saveForTrialEnd(
  org: { stripe_customer_id: string; stripe_subscription_id: string },
  { planId, interval }: { planId: AddCardPlan; interval: AddCardInterval },
  paymentMethod: string,
): Promise<AddCardResult> {
  const subscription = await stripe.subscriptions.retrieve(org.stripe_subscription_id);
  const item = planItemOf(subscription.items.data);
  const priceId = priceIdFor(planId, interval);
  if (!priceId) console.error('[add-card] Missing the price for', planId, interval);
  const switchTo =
    subscription.status === 'trialing' && item && priceId && item.price.id !== priceId
      ? { itemId: item.id, priceId }
      : null;
  // The period that starts: the one chosen, or the trial's own (monthly).
  const discounts = await firstMonthDiscount(switchTo ? interval : 'month', org.stripe_customer_id);
  const newPeriod = switchTo !== null && item?.price.recurring?.interval !== interval;

  await stripe.subscriptions.update(org.stripe_subscription_id, {
    default_payment_method: paymentMethod,
    ...(switchTo
      ? {
          items: [{ id: switchTo.itemId, price: switchTo.priceId }],
          proration_behavior: 'none' as const,
          // Another period would move the billing date to today; the trial's
          // own end, given again, keeps the trial and the first charge there.
          ...(newPeriod && subscription.trial_end ? { trial_end: subscription.trial_end } : {}),
          metadata: { plan_id: planId },
        }
      : {}),
    ...(discounts ? { discounts } : {}),
  });
  return { kind: 'saved' };
}

/**
 * Finishes a card added in Checkout. A `now` card starts the plan; a `later`
 * one is saved for the plan chosen to start at the trial's end. Never twice
 * for one session.
 */
export async function finishAddCard(sessionId: string): Promise<AddCardResult> {
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ['setup_intent'],
  });
  const meta = session.metadata ?? {};
  if (session.mode !== 'setup' || session.status !== 'complete') return { kind: 'none' };
  if (meta[ADD_CARD_METADATA_KEY] !== 'true') return { kind: 'none' };

  const planId = asPlan(meta.plan_id);
  const choice: AddCardChoice | null = planId
    ? {
        planId,
        interval: meta.interval === 'year' ? 'year' : 'month',
        // An agency plan is bought now, never saved for the trial's end.
        start:
          meta.start === 'now' || isContractPlanId(planId)
            ? 'now'
            : meta.start === 'extend'
              ? 'extend'
              : 'later',
      }
    : null;
  const customerId = idOf(session.customer as string | { id: string } | null);
  const setupIntent = session.setup_intent as Stripe.SetupIntent | string | null;
  const paymentMethod =
    setupIntent && typeof setupIntent !== 'string'
      ? idOf(setupIntent.payment_method as string | { id: string } | null)
      : null;
  if (!meta.organization_id || !choice || !customerId || !paymentMethod) return { kind: 'none' };

  // The organization is read here, not taken from the metadata: the session's
  // customer must be its own.
  const org = await readTrial(meta.organization_id);
  if (!org || org.stripe_customer_id !== customerId) return { kind: 'none' };

  // Claimed by the session: the return page and the webhook may come at once.
  const claim = supabaseAdmin
    .from('organizations')
    .update({ no_card_trial_card_at: new Date().toISOString() })
    .eq('id', org.id)
    .eq('trial_without_card', true);
  const { data: claimed } = await (
    org.no_card_trial_card_at === null
      ? claim.is('no_card_trial_card_at', null)
      : claim.eq('no_card_trial_card_at', org.no_card_trial_card_at)
  ).select('id');
  if (!claimed?.length) return { kind: 'none' };

  // The card becomes the customer's and the subscription's: the plan chosen
  // starts on it when the trial ends, rather than the trial being canceled.
  await stripe.customers.update(customerId, {
    invoice_settings: { default_payment_method: paymentMethod },
  });

  const result =
    choice.start === 'now'
      ? await startNow(org, choice, paymentMethod)
      : choice.start === 'extend'
        ? await extendOrSave(org, choice, paymentMethod, meta.user_id ?? null)
        : await saveForTrialEnd(org, choice, paymentMethod);

  if (meta.user_id) {
    await capturePostHog('trial_card_added', meta.user_id, {
      organization_id: org.id,
      plan_id: choice.planId,
      interval: choice.interval,
      start: choice.start,
      outcome: result.kind,
    }).catch(() => {});
  }
  return result;
}

/**
 * An `extend` card: the trial extended once (no-card-extend.ts); after a new
 * extension its event and e-mail. Used before (or Stripe refused it), the
 * card is saved for the trial's end as a `later` one is.
 */
async function extendOrSave(
  org: NonNullable<Awaited<ReturnType<typeof readTrial>>>,
  choice: AddCardChoice,
  paymentMethod: string | null,
  userId: string | null,
): Promise<AddCardResult> {
  // Extended by this card's other finisher (the return page or the webhook).
  if (org.no_card_trial_extended_at) return { kind: 'extended' };
  const plan = {
    planId: choice.planId === 'growth' ? ('growth' as const) : ('starter' as const),
    interval: choice.interval,
  };
  const extended = await extendNoCardTrial(org, plan, paymentMethod);
  if (extended.kind === 'extended') {
    await afterExtension(org, { userId, ...plan, endsAt: extended.endsAt });
    return { kind: 'extended' };
  }
  if (!paymentMethod) return { kind: 'none' };
  return saveForTrialEnd(org, choice, paymentMethod);
}

/**
 * Extends the trial once on the card already saved to it (a `later` card):
 * no Checkout. Null when the trial has no saved card or was extended.
 */
export async function extendNoCardTrialOnSavedCard(
  organizationId: string,
  choice: { planId: 'starter' | 'growth'; interval: AddCardInterval },
  userId: string,
): Promise<AddCardResult | null> {
  const org = await readTrial(organizationId);
  if (!org?.no_card_trial_card_at || org.no_card_trial_extended_at) return null;
  const extended = await extendNoCardTrial(org, choice, null);
  if (extended.kind !== 'extended') return null;
  await afterExtension(org, { userId, ...choice, endsAt: extended.endsAt });
  return { kind: 'extended' };
}

/**
 * Starts the plan today on the card already saved to the trial (a `later`
 * card): no Checkout. Null when the trial has no saved card.
 */
export async function startNoCardPlanNow(
  organizationId: string,
  choice: { planId: AddCardPlan; interval: AddCardInterval },
): Promise<AddCardResult | null> {
  const org = await readTrial(organizationId);
  if (!org?.no_card_trial_card_at) return null;
  return startNow(org, choice, null);
}
