import type Stripe from 'stripe';
import {
  CONTRACT_PLAN_IDS,
  contractPlanMetadata,
  contractPlanOfMetadata,
  type ContractPlanId,
} from '@/lib/agency-plans';
import { CHECKOUT_CANCELED_PARAM, CHECKOUT_CANCELED_VALUE } from './checkout-canceled';
import { NO_CARD_METADATA_KEY } from './no-card-trial';
import type { BillingInterval } from './plan-purchase';
import { CHECKOUT_USER_METADATA_KEY } from './trial-events';
import { TRIAL_OFFER_METADATA_KEY } from './trial-offer';

/**
 * Agency plans bought in Billing (agency PR 1; owner, 2026-12-13). Staff
 * turn on a workspace's agency plans (organizations.agency_plans, from the
 * staff Accounts page); its Billing then shows Agency 10 and Agency 25 next
 * to Growth. The customer buys one through Stripe, and the plan opens only
 * once Stripe says it is paid: the same plan a staff assignment gives
 * (lib/agency-plans.ts contractPlanColumns), opened by the webhook, the
 * Checkout return page or the purchase route (lib/billing/agency-open.ts).
 *
 *  - No first-month offer, no promotion code and no free trial on an agency
 *    price: a trial bought up to an agency plan ends today and pays at once.
 *  - A plan already paid for (Starter or Growth, or the other agency plan)
 *    switches with the prorated difference charged at once
 *    (`always_invoice`); `error_if_incomplete` leaves the subscription as it
 *    was when that payment fails.
 *  - A self-bought agency plan is one whose Stripe price is one of these
 *    four: Billing lets the customer change or cancel it like Growth. A
 *    contract on a price set up by hand stays managed by us.
 *
 * Plain module, server only (it reads the price ids from the environment).
 */

/** The environment variables holding each agency plan's Stripe price, a month and a year. */
export const AGENCY_PRICE_ENV = {
  agency_10: {
    month: 'STRIPE_AGENCY_10_MONTHLY_PRICE_ID',
    year: 'STRIPE_AGENCY_10_ANNUAL_PRICE_ID',
  },
  agency_25: {
    month: 'STRIPE_AGENCY_25_MONTHLY_PRICE_ID',
    year: 'STRIPE_AGENCY_25_ANNUAL_PRICE_ID',
  },
} as const satisfies Record<ContractPlanId, Record<BillingInterval, string>>;

type Env = Record<string, string | undefined>;

/** What Stripe Checkout's create takes. */
type CheckoutSessionParams = NonNullable<Parameters<Stripe['checkout']['sessions']['create']>[0]>;

/** An agency plan's Stripe price for a billing period; undefined when it isn't set up. */
export function agencyPriceId(
  preset: ContractPlanId,
  interval: BillingInterval,
  env: Env = process.env,
): string | undefined {
  return env[AGENCY_PRICE_ENV[preset][interval]]?.trim() || undefined;
}

/**
 * The agency plans Billing may offer, with the billing periods that have a
 * Stripe price: a period without one has no card.
 */
export type AgencyOffer = Record<ContractPlanId, BillingInterval[]>;

/** The agency plans and periods set up in Stripe. */
export function agencyOffer(env: Env = process.env): AgencyOffer {
  const offer = {} as AgencyOffer;
  for (const preset of CONTRACT_PLAN_IDS) {
    offer[preset] = (['month', 'year'] as const).filter((interval) =>
      agencyPriceId(preset, interval, env),
    );
  }
  return offer;
}

/** The agency plan and period a Stripe price is, or null for any other price. */
export function agencyPlanOfPrice(
  priceId: string | null | undefined,
  env: Env = process.env,
): { preset: ContractPlanId; interval: BillingInterval } | null {
  if (!priceId) return null;
  for (const preset of CONTRACT_PLAN_IDS) {
    for (const interval of ['month', 'year'] as const) {
      if (agencyPriceId(preset, interval, env) === priceId) return { preset, interval };
    }
  }
  return null;
}

/**
 * Stripe Checkout for an agency plan, for a workspace with no subscription
 * running: the price at full, a card taken, billed from today. No trial, no
 * discount and no promotion code box. Its metadata names the plan, so the
 * webhook opens it once the first invoice is paid.
 */
export function agencyCheckoutParams({
  customerId,
  organizationId,
  userId,
  preset,
  priceId,
  appUrl,
}: {
  customerId: string;
  organizationId: string;
  userId: string;
  preset: ContractPlanId;
  priceId: string;
  appUrl: string;
}): CheckoutSessionParams {
  return {
    mode: 'subscription',
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    subscription_data: {
      metadata: {
        organization_id: organizationId,
        ...contractPlanMetadata(preset),
        // Who started it: the webhook's PostHog events are theirs (lib/billing/trial-events.ts).
        [CHECKOUT_USER_METADATA_KEY]: userId,
      },
    },
    payment_method_collection: 'always',
    success_url: `${appUrl}/api/stripe/success?session_id={CHECKOUT_SESSION_ID}`,
    // Marked, so Billing says nothing was charged (CheckoutCanceledNote).
    cancel_url: `${appUrl}/dashboard/settings/billing?${CHECKOUT_CANCELED_PARAM}=${CHECKOUT_CANCELED_VALUE}`,
    // As Growth's Checkout: the invoice's address and tax id, written back
    // onto the customer.
    billing_address_collection: 'required',
    tax_id_collection: { enabled: true },
    customer_update: { address: 'auto', name: 'auto' },
  };
}

/**
 * The update that moves a running subscription to an agency plan: the plan's
 * item to the agency price (with the add-on changes a move off Growth makes),
 * charged at once. A trial ends today and its first period is paid now; a
 * paid plan is charged the prorated difference now. A failed payment is an
 * error and changes nothing. Any discount (the first-month offer) comes off,
 * and the marks of a trial without a card or a trial's offer go.
 */
export function agencySwitchParams({
  organizationId,
  preset,
  priceId,
  itemId,
  trialing,
  extraItems = [],
  paymentMethod,
}: {
  organizationId: string;
  preset: ContractPlanId;
  priceId: string;
  itemId: string;
  trialing: boolean;
  extraItems?: Stripe.SubscriptionUpdateParams.Item[];
  /** A card added for the purchase, made the subscription's own. */
  paymentMethod?: string | null;
}): Stripe.SubscriptionUpdateParams {
  return {
    // A discount moved onto the plan's item (plan-coupon-move.ts) comes off too.
    items: [{ id: itemId, price: priceId, discounts: '' }, ...extraItems],
    ...(trialing
      ? { trial_end: 'now' as const, proration_behavior: 'none' as const }
      : { proration_behavior: 'always_invoice' as const }),
    payment_behavior: 'error_if_incomplete',
    cancel_at_period_end: false,
    discounts: '',
    ...(paymentMethod ? { default_payment_method: paymentMethod } : {}),
    metadata: {
      organization_id: organizationId,
      ...contractPlanMetadata(preset),
      [NO_CARD_METADATA_KEY]: '',
      [TRIAL_OFFER_METADATA_KEY]: '',
    },
    // Whether it's paid now: the plan opens only on a paid invoice.
    expand: ['latest_invoice'],
  };
}

/**
 * The agency plan a subscription has paid for, or null: its metadata names
 * one, it runs without a trial, and its latest invoice (expanded) is paid. A
 * trial, a first payment still open or processing, or a switch whose
 * difference isn't paid yet opens nothing.
 */
export function paidAgencyPreset(
  subscription: Pick<Stripe.Subscription, 'status' | 'metadata' | 'latest_invoice'>,
): ContractPlanId | null {
  const preset = contractPlanOfMetadata(subscription.metadata);
  if (!preset || subscription.status !== 'active') return null;
  const invoice = subscription.latest_invoice;
  if (!invoice || typeof invoice === 'string') return null;
  return invoice.status === 'paid' ? preset : null;
}
