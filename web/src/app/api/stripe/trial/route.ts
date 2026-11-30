import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { stripe } from '@/lib/stripe';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { startOfferFor } from '@/lib/billing/first-month-offer';

/**
 * GET /api/stripe/trial
 * How the caller's organization can start a plan, so no page promises what
 * Checkout won't give: the free trial (a first subscription only), and the
 * first-month offer (50% off the first paid month, monthly only), which goes
 * with the trial or with buying monthly once the trial was used, never to a
 * customer who paid before, and only while the app's coupon is there.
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
          .select('stripe_customer_id, stripe_subscription_id')
          .eq('id', profile.organization_id)
          .single()
      : { data: null };

    const offer = await startOfferFor(
      stripe,
      (org?.stripe_customer_id as string | null | undefined) ?? null,
      Boolean(org?.stripe_subscription_id),
    );
    return NextResponse.json({ ...offer, trialDays: TRIAL_DAYS });
  } catch (err) {
    console.error('[stripe/trial]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
