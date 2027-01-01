import { mayDoAdminWork } from '@/lib/custom-role-permissions';
import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { z } from 'zod';
import { isSubscriptionActive } from '@/config/plans';
import { CONTRACT_PLAN_IDS } from '@/lib/agency-plans';
import { addOnItemChanges } from '@/lib/billing/add-on-plan-change';
import type { CartItem } from '@/lib/billing/add-on-cart';
import { planItemOf } from '@/lib/billing/add-ons';
import { openAgencyPlan } from '@/lib/billing/agency-open';
import {
  agencyCheckoutParams,
  agencyPlanOfPrice,
  agencyPriceId,
  agencySwitchParams,
} from '@/lib/billing/agency-purchase';
import { addCardSessionParams, startNoCardPlanNow } from '@/lib/billing/no-card-add-card';
import { buysFromOffer, offerOnly } from '@/lib/billing/offer-purchase';
import { subscriptionEnded } from '@/lib/billing/plan-purchase';
import { stripe } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** POST /api/stripe/agency's body: the agency plan and how often it bills. */
const agencySchema = z.object({
  preset: z.enum(CONTRACT_PLAN_IDS),
  interval: z.enum(['month', 'year']),
});

interface OrgRow {
  id: string;
  plan: string | null;
  agency_plans: boolean | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string | null;
  trial_without_card: boolean | null;
  no_card_trial_card_at: string | null;
}

const refuse = (code: string, error: string, status: number) =>
  NextResponse.json({ error, code }, { status });

/**
 * POST /api/stripe/agency
 * Buys Agency 10 or Agency 25 from Billing (agency PR 1,
 * lib/billing/agency-purchase.ts), for a workspace whose agency plans staff
 * turned on. Admins only. The plan opens only once Stripe says it's paid.
 *
 *  - No subscription running: Stripe Checkout at the agency price, no trial
 *    and no code. Answers `{ url }`.
 *  - A free trial without a card: the card is added in Checkout (setup mode)
 *    and the plan bought at once (`{ url }`); with a card saved already it's
 *    charged now.
 *  - A running plan (a trial with a card, Starter, Growth, or the other
 *    agency plan or period bought here): the subscription switches, a trial
 *    paying its first period today and a paid plan the prorated difference.
 *    A refused payment changes nothing (`payment_failed`).
 *  - A first payment Stripe is still confirming: `payment_pending`, nothing
 *    bought twice.
 *
 * Otherwise it answers `{ status: 'opened' }` once the plan is open, or
 * `{ status: 'pending' }` when Stripe charged but hasn't confirmed the
 * payment yet (the webhook opens it then).
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return refuse('unauthorized', 'Unauthorized', 401);

    const parsed = agencySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return refuse('invalid', 'Invalid request', 400);
    const { preset, interval } = parsed.data;

    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single();
    if (!profile?.organization_id) return refuse('forbidden', 'Forbidden', 403);
    // Buying a plan charges the organization's card: admins only, as Checkout has it.
    if (!(await mayDoAdminWork(user.id, profile.organization_id, profile.role, 'billing'))) {
      return refuse('admin_only', 'Only admins can change the plan', 403);
    }

    // The caller's own workspace, read with the service role for its
    // server-only columns (agency_plans): never an id from the request.
    const { data: orgData, error: orgError } = await supabaseAdmin
      .from('organizations')
      .select(
        'id, plan, agency_plans, stripe_customer_id, stripe_subscription_id, subscription_status, trial_without_card, no_card_trial_card_at',
      )
      .eq('id', profile.organization_id)
      .single();
    if (orgError || !orgData) return refuse('forbidden', 'Forbidden', 403);
    const org = orgData as OrgRow;
    // An account staff offer its own plans buys those only (api/stripe/offer).
    if (await buysFromOffer(org.id)) return offerOnly();
    const offered = org.agency_plans === true;

    const priceId = agencyPriceId(preset, interval);
    if (!priceId) {
      return refuse('price_not_configured', 'Price not configured for this plan', 400);
    }
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

    // A first payment still being confirmed (a bank debit): Checkout's return
    // linked its subscription as incomplete. The workspace's copy can lag
    // behind Stripe, so it is read there; never a second subscription beside it.
    let status = org.subscription_status;
    if (org.stripe_subscription_id && status === 'incomplete') {
      status = (await stripe.subscriptions.retrieve(org.stripe_subscription_id)).status;
      if (status === 'incomplete') {
        return refuse('payment_pending', 'Your last payment is still being confirmed', 409);
      }
    }

    // No subscription running: a new one through Checkout.
    if (!org.stripe_subscription_id || subscriptionEnded(status)) {
      if (!offered) return refuse('agency_plans_off', 'Agency plans are not available', 403);
      let customerId = org.stripe_customer_id;
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: user.email,
          metadata: { organization_id: org.id, supabase_user_id: user.id },
        });
        customerId = customer.id;
        await supabaseAdmin
          .from('organizations')
          .update({ stripe_customer_id: customerId })
          .eq('id', org.id);
      }
      const session = await stripe.checkout.sessions.create(
        agencyCheckoutParams({
          customerId,
          organizationId: org.id,
          userId: user.id,
          preset,
          priceId,
          appUrl,
        }),
      );
      return NextResponse.json({ url: session.url });
    }

    // A free trial without a card (00582): its card first, then bought at once.
    if (org.trial_without_card === true && org.subscription_status === 'trialing') {
      if (!offered) return refuse('agency_plans_off', 'Agency plans are not available', 403);
      if (org.no_card_trial_card_at) {
        const result = await startNoCardPlanNow(org.id, { planId: preset, interval });
        if (result?.kind === 'started') return NextResponse.json({ status: 'opened' });
        if (result?.kind === 'pending') return NextResponse.json({ status: 'pending' });
        return refuse('payment_failed', 'The payment did not go through', 402);
      }
      if (!org.stripe_customer_id) return refuse('forbidden', 'Forbidden', 403);
      const session = await stripe.checkout.sessions.create(
        addCardSessionParams({
          customerId: org.stripe_customer_id,
          organizationId: org.id,
          choice: { planId: preset, interval, start: 'now' },
          userId: user.id,
          appUrl,
        }),
      );
      return NextResponse.json({ url: session.url });
    }

    // A running plan: the subscription switches, paid now.
    const subscription = await stripe.subscriptions.retrieve(org.stripe_subscription_id);
    const item = planItemOf(subscription.items.data);
    if (!item) return refuse('no_plan_item', 'Subscription item not found', 400);
    const current = agencyPlanOfPrice(item.price.id);
    // An Enterprise contract on a price set up by hand changes through us.
    if (org.plan === 'enterprise' && !current) {
      return refuse('plan_managed', 'Your plan is managed by contract', 409);
    }
    // Moving between agency plans bought here stays open when staff turn the offer off.
    if (!current && !offered) {
      return refuse('agency_plans_off', 'Agency plans are not available', 403);
    }
    if (current?.preset === preset && current.interval === interval) {
      return refuse('same_plan', 'Already on this plan', 400);
    }
    // A payment being retried is fixed in Stripe's billing page first.
    if (!isSubscriptionActive(subscription.status)) {
      return refuse('payment_due', 'Update your payment method first', 409);
    }

    // Growth's add-ons end with Growth (tracking slots move to the new period).
    const extraItems = await addOnItemChanges(subscription.items.data as unknown as CartItem[], {
      planId: 'enterprise',
      interval,
    });
    if (!extraItems) {
      return refuse('add_ons_unavailable', "Your add-ons can't move to that plan right now.", 400);
    }

    let updated: Stripe.Subscription;
    try {
      updated = await stripe.subscriptions.update(
        subscription.id,
        agencySwitchParams({
          organizationId: org.id,
          preset,
          priceId,
          itemId: item.id,
          trialing: subscription.status === 'trialing',
          extraItems: extraItems as Stripe.SubscriptionUpdateParams.Item[],
        }),
      );
    } catch (err) {
      // A declined card, or one its bank wants confirmed: nothing changed.
      const message = err instanceof Error ? err.message : 'Payment failed';
      return refuse('payment_failed', message, 402);
    }

    const opened = await openAgencyPlan(updated, 'stripe/agency');
    return NextResponse.json({ status: opened.opened ? 'opened' : 'pending' });
  } catch (err) {
    console.error('[stripe/agency]', err);
    return refuse('internal', 'Internal error', 500);
  }
}
