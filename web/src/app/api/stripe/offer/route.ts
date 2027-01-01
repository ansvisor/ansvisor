import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { mayDoAdminWork } from '@/lib/custom-role-permissions';
import { hasLiveSubscription, offerCheckoutParams } from '@/lib/billing/offer-purchase';
import { offers, planOfferOf } from '@/lib/plan-offer';
import { priceIdFor, stripe } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** POST /api/stripe/offer's body: which of the offered plans, and how often it bills. Never a price. */
const offerSchema = z.object({
  choice: z.enum(['starter', 'growth', 'deal']),
  interval: z.enum(['month', 'year']),
});

const refuse = (code: string, error: string, status: number) =>
  NextResponse.json({ error, code }, { status });

/**
 * POST /api/stripe/offer
 * Stripe Checkout for a plan staff offer the caller's own workspace
 * (lib/plan-offer.ts). Admins only. The plan and its price are read from what
 * staff saved; anything not offered is refused, and so is a second
 * subscription beside one that runs or whose first payment is being
 * confirmed. The plan opens once it is paid (lib/billing/offer-purchase.ts).
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return refuse('unauthorized', 'Unauthorized', 401);

    const parsed = offerSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return refuse('invalid', 'Invalid request', 400);
    const { choice, interval } = parsed.data;

    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single();
    if (!profile?.organization_id) return refuse('forbidden', 'Forbidden', 403);
    if (!(await mayDoAdminWork(user.id, profile.organization_id, profile.role, 'billing'))) {
      return refuse('admin_only', 'Only admins can change the plan', 403);
    }

    // The caller's own workspace: never an id from the request.
    const { data: org, error } = await supabaseAdmin
      .from('organizations')
      .select('id, plan_overrides, stripe_customer_id')
      .eq('id', profile.organization_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const offer = planOfferOf(org?.plan_overrides);
    if (!org || !offer || !offers(offer, choice, interval)) {
      return refuse('not_offered', 'This plan is not available', 403);
    }

    const priceId = choice === 'deal' ? null : priceIdFor(choice, interval);
    if (choice !== 'deal' && !priceId) {
      return refuse('price_not_configured', 'Price not configured for this plan', 400);
    }

    let customerId = org.stripe_customer_id;
    if (customerId && (await hasLiveSubscription(customerId))) {
      return refuse('subscription_exists', 'Your plan is already paid or being confirmed', 409);
    }
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        metadata: { organization_id: org.id, supabase_user_id: user.id },
      });
      customerId = customer.id;
      const { error: saveError } = await supabaseAdmin
        .from('organizations')
        .update({ stripe_customer_id: customerId })
        .eq('id', org.id);
      if (saveError) throw new Error(saveError.message);
    }

    const session = await stripe.checkout.sessions.create(
      offerCheckoutParams({
        customerId,
        organizationId: org.id,
        userId: user.id,
        interval,
        appUrl: process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
        ...(choice === 'deal'
          ? { choice, deal: offer.deal! }
          : { choice, priceId: priceId as string }),
      }),
    );
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error('[stripe/offer]', err);
    return refuse('failed', 'Checkout could not be opened', 500);
  }
}
