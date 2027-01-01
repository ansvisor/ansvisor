import { mayDoAdminWork } from '@/lib/custom-role-permissions';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { stripe, PRICE_IDS, priceIdFor } from '@/lib/stripe';
import { TRIAL_DAYS, hasUsedTrial } from '@/lib/billing/trial';
import { CHECKOUT_CANCELED_PARAM, CHECKOUT_CANCELED_VALUE } from '@/lib/billing/checkout-canceled';
import {
  CHECKOUT_MODES,
  FIRST_MONTH_CODE,
  subscriptionEnded,
  takesPromoCode,
} from '@/lib/billing/plan-purchase';
import { findPromotionCode } from '@/lib/billing/promo-code';
import { TRIAL_OFFER_METADATA_KEY } from '@/lib/billing/trial-offer';
import { CHECKOUT_USER_METADATA_KEY } from '@/lib/billing/trial-events';
import { buysFromOffer, offerOnly } from '@/lib/billing/offer-purchase';
import { firstMonthOfferOn } from '@/config/plans';

/** POST /api/stripe/checkout's body. */
const checkoutSchema = z.object({
  planId: z.enum(['starter', 'growth']),
  organizationId: z.string().min(1),
  /** A year up front, from Billing's annual cards; monthly otherwise. */
  interval: z.enum(['month', 'year']).optional(),
  /** Where a canceled checkout goes back to: Billing, or onboarding's plan step. */
  returnTo: z.literal('billing').optional(),
  /**
   * `buy`: the full plan from day one, no trial. `trial`: the free trial, for
   * an organization that never had a subscription; its only code is the
   * first-month offer, for its first paid month. A card is taken either way.
   */
  mode: z.enum(CHECKOUT_MODES),
  /**
   * A promotion code for a monthly plan bought now (the first-month offer, or
   * one the plan dialog checked): Checkout opens with it applied. With the
   * trial, the first-month offer only, for the first paid month. Checked
   * again here; the caller's word isn't taken.
   */
  promotionCode: z.string().trim().min(1).max(64).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const parsed = checkoutSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    const { planId, organizationId, interval, returnTo, mode, promotionCode } = parsed.data;
    // The trial takes the first-month offer, while it's on, and no other code.
    if (
      mode === 'trial' &&
      promotionCode &&
      (!firstMonthOfferOn() || promotionCode.toUpperCase() !== FIRST_MONTH_CODE)
    ) {
      return NextResponse.json(
        { error: 'A free trial takes no promo code', code: 'promo_with_trial' },
        { status: 400 },
      );
    }

    // The org id arrives in the request body, so confirm the caller is
    // actually in it. Row-level security used to be the only thing standing
    // between this and another org's row; the customer id below is now
    // written with the service role, which answers to nothing but this check.
    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single();

    if (callerProfile?.organization_id !== organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    // Buying a plan charges the organization's card: admins only, as the
    // subscription route has it (a new account's creator is its admin).
    if (!(await mayDoAdminWork(user.id, organizationId, callerProfile.role, 'billing'))) {
      return NextResponse.json(
        { error: 'Only admins can change the plan', code: 'admin_only' },
        { status: 403 },
      );
    }

    // An account staff offer its own plans buys those only (api/stripe/offer).
    if (await buysFromOffer(organizationId)) return offerOnly();

    const priceId = priceIdFor(planId, interval === 'year' ? 'year' : 'month');
    if (!priceId) {
      console.error(
        '[stripe/checkout] Missing price ID for plan:',
        planId,
        'PRICE_IDS:',
        PRICE_IDS,
      );
      return NextResponse.json({ error: 'Price not configured for this plan' }, { status: 400 });
    }

    // Fetch org to check for existing Stripe customer
    const { data: org } = await supabase
      .from('organizations')
      .select('stripe_customer_id, stripe_subscription_id, subscription_status')
      .eq('id', organizationId)
      .single();

    // A subscription still there (billing, trialing, or a payment being
    // retried) is changed or fixed in Billing: a second Checkout would start
    // a second subscription on the same card.
    if (
      org?.stripe_subscription_id &&
      !subscriptionEnded(org.subscription_status as string | null)
    ) {
      return NextResponse.json(
        { error: 'This organization already has a subscription', code: 'subscription_exists' },
        { status: 409 },
      );
    }

    let customerId = org?.stripe_customer_id as string | null;

    // The free trial is for an organization's first subscription only: one
    // that had a subscription, or whose Stripe customer did (a trial taken
    // and canceled, a lapsed plan), buys now instead.
    if (
      mode === 'trial' &&
      (org?.stripe_subscription_id || (await hasUsedTrial(stripe, customerId)))
    ) {
      return NextResponse.json(
        { error: 'The free trial has been used', code: 'trial_unavailable' },
        { status: 409 },
      );
    }

    // A code goes with a monthly plan only (a year has its own discount), and
    // must be one Stripe can redeem now: looked up here, not taken on trust.
    // The first-month offer's own code, once Stripe no longer redeems it,
    // leaves the plan at its price, with Checkout's code box instead.
    let promotionCodeId: string | null = null;
    if (promotionCode) {
      if (!takesPromoCode(interval ?? 'month')) {
        return NextResponse.json(
          { error: 'Promo codes are for monthly plans', code: 'promo_code_monthly_only' },
          { status: 400 },
        );
      }
      const found = await findPromotionCode(stripe, promotionCode, customerId);
      if (found) {
        promotionCodeId = found.id;
      } else if (promotionCode.toUpperCase() !== FIRST_MONTH_CODE) {
        return NextResponse.json(
          { error: "That promo code isn't valid", code: 'invalid_promo_code' },
          { status: 400 },
        );
      } else {
        console.warn('[stripe/checkout] The first-month offer code is not redeemable now');
      }
    }

    // Create Stripe customer if none exists
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        metadata: {
          organization_id: organizationId,
          supabase_user_id: user.id,
        },
      });
      customerId = customer.id;

      await supabaseAdmin
        .from('organizations')
        .update({ stripe_customer_id: customerId })
        .eq('id', organizationId);
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    const trial = mode === 'trial';

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      subscription_data: {
        ...(trial ? { trial_period_days: TRIAL_DAYS } : {}),
        metadata: {
          organization_id: organizationId,
          plan_id: planId,
          // Who started it: the webhook's PostHog events are theirs, as the
          // browser's are (lib/billing/trial-events.ts).
          [CHECKOUT_USER_METADATA_KEY]: user.id,
          // The trial's offer goes on the subscription after its $0 invoice,
          // so it's the first paid month's (lib/billing/trial-offer.ts).
          ...(trial && promotionCodeId ? { [TRIAL_OFFER_METADATA_KEY]: promotionCodeId } : {}),
        },
      },
      // A card either way: the trial too, so the plan starts on its own when it ends.
      payment_method_collection: 'always',
      success_url: `${appUrl}/api/stripe/success?session_id={CHECKOUT_SESSION_ID}`,
      // Marked, so the page says nothing was charged (CheckoutCanceledNote).
      cancel_url: `${appUrl}${returnTo === 'billing' ? '/dashboard/settings/billing' : '/dashboard/onboarding'}?${CHECKOUT_CANCELED_PARAM}=${CHECKOUT_CANCELED_VALUE}`,
      // Stripe takes either a code applied here or its own code box, not both.
      // The trial takes neither: a code applied here would be used up on the
      // trial's $0 invoice, so its offer waits in the metadata above. A year
      // gets no code box either: a code lasting some months covers every
      // invoice in those months, and a year's one invoice is in the first, so
      // a month's offer would take its share off the whole year (codes are for
      // buying monthly, as takesPromoCode says).
      ...(trial
        ? {}
        : promotionCodeId
          ? { discounts: [{ promotion_code: promotionCodeId }] }
          : takesPromoCode(interval ?? 'month')
            ? { allow_promotion_codes: true }
            : {}),
      // Collect billing address + VAT/tax ID up front so invoices are
      // complete; later edits happen in the Customer Portal (/api/stripe/portal).
      billing_address_collection: 'required',
      tax_id_collection: { enabled: true },
      // Required when reusing an existing customer with the two options above:
      // Stripe needs permission to write the collected fields back onto them.
      customer_update: { address: 'auto', name: 'auto' },
    });

    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error('[stripe/checkout]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal error' },
      { status: 500 },
    );
  }
}
