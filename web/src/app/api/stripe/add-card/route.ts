import { mayDoAdminWork } from '@/lib/custom-role-permissions';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { stripe } from '@/lib/stripe';
import {
  addCardSessionParams,
  extendNoCardTrialOnSavedCard,
  finishAddCard,
  startNoCardPlanNow,
} from '@/lib/billing/no-card-add-card';
import { AGENCY_PENDING_PARAM } from '@/lib/billing/agency-pending';

/**
 * POST /api/stripe/add-card's body: the plan, its period, and when it starts:
 * `now` (paid today, its limits open), `later` (that plan and period on the
 * card at the trial's end; the trial keeps its limits until then) or
 * `extend` (as `later`, and the trial runs 7 days more with larger limits,
 * once per workspace: lib/billing/no-card-extend.ts).
 */
const addCardSchema = z.object({
  planId: z.enum(['starter', 'growth']),
  interval: z.enum(['month', 'year']).default('month'),
  start: z.enum(['now', 'later', 'extend']).default('now'),
});

/**
 * POST /api/stripe/add-card
 * Adds a card to a free trial that started without one
 * (lib/billing/no-card-add-card.ts): opens Stripe Checkout, in setup mode,
 * for the choice; or, with a card saved already, starts the plan today on it.
 * Admins only. Answers `{ url }`. `no_card_trial` when the workspace's trial
 * isn't one without a card; `payment_failed` when today's payment was refused;
 * `extension_used` when `extend` comes after the extension was used.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const parsed = addCardSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const { planId, interval, start } = parsed.data;

    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id, role')
      .eq('id', user.id)
      .single();
    if (!profile?.organization_id)
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    if (!(await mayDoAdminWork(user.id, profile.organization_id, profile.role, 'billing'))) {
      return NextResponse.json(
        { error: 'Only admins can change the plan', code: 'admin_only' },
        { status: 403 },
      );
    }

    const { data: org } = await supabaseAdmin
      .from('organizations')
      .select(
        'id, stripe_customer_id, subscription_status, trial_without_card, no_card_trial_card_at, no_card_trial_extended_at',
      )
      .eq('id', profile.organization_id)
      .single();
    if (
      !org?.stripe_customer_id ||
      org.trial_without_card !== true ||
      org.subscription_status !== 'trialing'
    ) {
      return NextResponse.json(
        { error: 'This workspace has no free trial without a card', code: 'no_card_trial' },
        { status: 409 },
      );
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    // The extension is once per workspace: offered no more once used.
    if (start === 'extend' && org.no_card_trial_extended_at) {
      return NextResponse.json(
        { error: 'The trial was extended already', code: 'extension_used' },
        { status: 409 },
      );
    }
    // A card saved already, extended on it: no Checkout.
    if (start === 'extend' && org.no_card_trial_card_at) {
      const result = await extendNoCardTrialOnSavedCard(
        org.id as string,
        { planId, interval },
        user.id,
      );
      if (result?.kind === 'extended') {
        return NextResponse.json({ url: `${appUrl}/dashboard/settings/billing?card=extended` });
      }
      return NextResponse.json(
        { error: 'The trial could not be extended', code: 'extend_failed' },
        { status: 409 },
      );
    }
    // A card saved already: today's start is charged on it, no Checkout.
    if (start === 'now' && org.no_card_trial_card_at) {
      const result = await startNoCardPlanNow(org.id as string, { planId, interval });
      if (result?.kind === 'started') {
        return NextResponse.json({ url: `${appUrl}/dashboard/settings/billing` });
      }
      return NextResponse.json(
        { error: 'The payment did not go through', code: 'payment_failed' },
        { status: 402 },
      );
    }
    if (start === 'later' && org.no_card_trial_card_at) {
      return NextResponse.json(
        { error: 'A card is saved already', code: 'card_saved' },
        { status: 409 },
      );
    }

    const session = await stripe.checkout.sessions.create(
      addCardSessionParams({
        customerId: org.stripe_customer_id as string,
        organizationId: org.id as string,
        choice: { planId, interval, start },
        userId: user.id,
        appUrl,
      }),
    );
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error('[stripe/add-card]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

/**
 * GET /api/stripe/add-card?session_id=…
 * Checkout's return: the card becomes the trial's (finishAddCard, which the
 * webhook may have run already), then Billing opens.
 */
export async function GET(req: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const sessionId = new URL(req.url).searchParams.get('session_id');
  const billing = new URL(`${appUrl}/dashboard/settings/billing`);
  if (sessionId) {
    try {
      const result = await finishAddCard(sessionId);
      // Billing says how it went: started, saved, or the payment refused; an
      // agency plan charged but not confirmed yet opens once Stripe says so.
      if (result.kind === 'pending') billing.searchParams.set(AGENCY_PENDING_PARAM, '1');
      else if (result.kind !== 'none') billing.searchParams.set('card', result.kind);
    } catch (err) {
      console.error('[stripe/add-card] Could not finish the card:', err);
    }
  }
  return NextResponse.redirect(billing.toString());
}
