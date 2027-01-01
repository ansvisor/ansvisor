import { mayDoAdminWork } from '@/lib/custom-role-permissions';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { stripe, priceIdFor } from '@/lib/stripe';
import { TRIAL_DAYS, hasUsedTrial } from '@/lib/billing/trial';
import { subscriptionEnded } from '@/lib/billing/plan-purchase';
import { periodEndIso } from '@/lib/billing/period-end';
import { startFirstTrackingRun } from '@/lib/billing/first-run';
import { BILLING_EVENTS } from '@/lib/billing/trial-events';
import {
  noCardSubscriptionParams,
  noCardTrialOn,
  noCardTrialRefusal,
} from '@/lib/billing/no-card-trial';
import { alignPromptsToPlanForOrg } from '@/lib/plan-engines';
import { buysFromOffer, offerOnly } from '@/lib/billing/offer-purchase';
import { hideDemoBrandAfterPurchase } from '@/lib/demo/hide-after-purchase';
import { capturePostHog } from '@/lib/posthog-server';
import { readMyHome } from '@/lib/my-home';
import { isCloud } from '@/config/plans';

/**
 * GET /api/stripe/trial
 * Whether the caller's organization would get the free trial at checkout, so
 * the plan step does not promise one it will not give; and whether that
 * trial starts without a card (`noCard`, lib/billing/no-card-trial.ts).
 */
export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .single();
    const { data: org } = profile?.organization_id
      ? await supabase
          .from('organizations')
          .select('stripe_customer_id, no_card_trial_started_at')
          .eq('id', profile.organization_id)
          .single()
      : { data: null };

    const used = await hasUsedTrial(stripe, org?.stripe_customer_id as string | null);
    const noCard = !used && !org?.no_card_trial_started_at && noCardTrialOn();
    return NextResponse.json({ trialAvailable: !used, trialDays: TRIAL_DAYS, noCard });
  } catch (err) {
    console.error('[stripe/trial]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

/** POST /api/stripe/trial's body: the organization, and the plan clicked. */
const startSchema = z.object({
  organizationId: z.string().min(1),
  /** The plan the person clicked: kept for when they add a card. */
  planId: z.enum(['starter', 'growth']).default('starter'),
});

/** A refusal the plan step knows: its code, and how it answers. */
function refuse(code: string, error: string, status = 409) {
  return NextResponse.json({ error, code }, { status });
}

/**
 * POST /api/stripe/trial
 * Starts the free trial without a card (lib/billing/no-card-trial.ts): the
 * subscription is made here, with no Checkout, and the workspace opens on
 * its trial at once. Answers `{ url }`, the page to open, as Checkout's route
 * does. A refusal names its code: `no_card_off` and `daily_cap` mean the
 * trial starts with a card instead (the plan step then opens Checkout);
 * `trial_unavailable` that this workspace, address or company had one.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const parsed = startSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const { organizationId, planId } = parsed.data;

    if (!isCloud() || !noCardTrialOn()) {
      return refuse('no_card_off', 'The free trial starts with a card');
    }

    // The org id arrives in the body: the caller must be its admin, as on
    // Checkout's route (a new account's creator is its admin).
    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single();
    if (callerProfile?.organization_id !== organizationId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!(await mayDoAdminWork(user.id, organizationId, callerProfile.role, 'billing'))) {
      return refuse('admin_only', 'Only admins can change the plan', 403);
    }

    // An account staff offer its own plans takes no free trial (api/stripe/offer).
    if (await buysFromOffer(organizationId)) return offerOnly();

    const { data: org } = await supabaseAdmin
      .from('organizations')
      .select(
        'stripe_customer_id, stripe_subscription_id, subscription_status, no_card_trial_started_at',
      )
      .eq('id', organizationId)
      .single();
    if (!org) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    if (
      org.stripe_subscription_id &&
      !subscriptionEnded(org.subscription_status as string | null)
    ) {
      return refuse('subscription_exists', 'This organization already has a subscription');
    }
    let customerId = org.stripe_customer_id as string | null;
    if (
      org.no_card_trial_started_at ||
      org.stripe_subscription_id ||
      (await hasUsedTrial(stripe, customerId))
    ) {
      return refuse('trial_unavailable', 'The free trial has been used');
    }

    const email = user.email?.trim().toLowerCase() ?? null;
    const refusal = await noCardTrialRefusal(supabaseAdmin, email);
    if (refusal === 'daily_cap') return refuse('daily_cap', 'The free trial starts with a card');
    if (refusal === 'trial_unavailable') {
      return refuse('trial_unavailable', 'The free trial has been used');
    }
    if (refusal || !email) {
      return refuse(refusal ?? 'bad_email', 'Use your work e-mail address', 400);
    }

    const priceId = priceIdFor('starter', 'month');
    if (!priceId) {
      console.error('[stripe/trial] Missing the Starter monthly price');
      return NextResponse.json({ error: 'Price not configured' }, { status: 500 });
    }

    // Claimed first, so two clicks at once start one trial.
    const startedAt = new Date().toISOString();
    const { data: claimed } = await supabaseAdmin
      .from('organizations')
      .update({
        no_card_trial_started_at: startedAt,
        no_card_trial_email: email,
        no_card_trial_plan: planId,
      })
      .eq('id', organizationId)
      .is('no_card_trial_started_at', null)
      .select('id');
    if (!claimed?.length) return refuse('trial_unavailable', 'The free trial has been used');

    let subscription;
    try {
      if (!customerId) {
        const customer = await stripe.customers.create({
          email,
          metadata: { organization_id: organizationId, supabase_user_id: user.id },
        });
        customerId = customer.id;
        await supabaseAdmin
          .from('organizations')
          .update({ stripe_customer_id: customerId })
          .eq('id', organizationId);
      }
      subscription = await stripe.subscriptions.create(
        noCardSubscriptionParams({
          customerId,
          priceId,
          organizationId,
          userId: user.id,
          intendedPlan: planId,
        }),
        { idempotencyKey: `no-card-trial-${organizationId}-${startedAt}` },
      );
    } catch (err) {
      // Nothing started: the claim goes, so the person can try again.
      await supabaseAdmin
        .from('organizations')
        .update({
          no_card_trial_started_at: null,
          no_card_trial_email: null,
          no_card_trial_plan: null,
        })
        .eq('id', organizationId);
      throw err;
    }

    const endsAt = periodEndIso(subscription);
    const { error: updateError } = await supabaseAdmin
      .from('organizations')
      .update({
        subscription_status: subscription.status,
        plan: 'starter',
        stripe_customer_id: customerId,
        stripe_subscription_id: subscription.id,
        trial_without_card: true,
        ...(endsAt ? { subscription_ends_at: endsAt } : {}),
      })
      .eq('id', organizationId);
    if (updateError) {
      console.error('[stripe/trial] DB update error:', updateError);
      return NextResponse.json({ error: 'Internal error' }, { status: 500 });
    }

    // As the Checkout return page does for a trial (api/stripe/success).
    try {
      await alignPromptsToPlanForOrg(organizationId, 'starter');
    } catch (alignErr) {
      console.error('[stripe/trial] Plan-engine alignment threw:', alignErr);
    }
    await hideDemoBrandAfterPurchase(organizationId, subscription.status, 'stripe/trial');
    const trackingJobId = await startFirstTrackingRun({
      orgId: organizationId,
      subscriptionStatus: subscription.status,
      purchaseStarted: subscription.created,
      ctx: 'stripe/trial',
    });

    // Stripe's webhook sends trial_started for a Checkout only: this one is here.
    await capturePostHog(BILLING_EVENTS.trialStarted, user.id, {
      organization_id: organizationId,
      plan_id: 'starter',
      intended_plan: planId,
      interval: 'month',
      card: false,
      trial_end: subscription.trial_end
        ? new Date(subscription.trial_end * 1000).toISOString()
        : null,
    }).catch(() => {});

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    const landing = new URL(`${appUrl}${await readMyHome()}`);
    if (trackingJobId) landing.searchParams.set('jobId', trackingJobId);
    return NextResponse.json({ url: landing.toString() });
  } catch (err) {
    console.error('[stripe/trial]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
