import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { stripe, priceIdFor } from '@/lib/stripe';
import { alignPromptsToPlanForOrg } from '@/lib/plan-engines';
import { periodEndIso } from '@/lib/billing/period-end';
import {
  FIRST_MONTH_CODE,
  planChange,
  planRequestSchema,
  type BillingInterval,
} from '@/lib/billing/plan-purchase';
import { firstMonthOfferOn } from '@/config/plans';
import { FIRST_MONTH_OFFER_META, carriesFirstMonthCoupon } from '@/lib/billing/first-month-coupon';
import { firstMonthCoupon, withFirstMonthCoupon } from '@/lib/billing/first-month-offer';
import { planItemOf } from '@/lib/billing/add-ons';
import { syncAddOns } from '@/lib/billing/add-on-sync';
import { resolveAddOnPrice, type ResolvableRow } from '@/lib/billing/add-on-prices';
import { addOnsThroughPlanChange, type CartItem, type PeriodRow } from '@/lib/billing/add-on-cart';

type SubscriptionItem = {
  id: string;
  current_period_end?: number;
  // A storage pack's item names its purchase here (lib/billing/add-ons.ts).
  metadata?: Record<string, string> | null;
  price: {
    unit_amount: number | null;
    recurring: { interval: string } | null;
    // A Growth add-on's price says so here (00546, lib/billing/add-ons.ts).
    lookup_key?: string | null;
    metadata?: Record<string, string> | null;
  };
};

type SubscriptionRaw = {
  id: string;
  status: string;
  cancel_at_period_end: boolean;
  metadata: Record<string, string>;
  // Expanded where the first-month offer is read (carriesFirstMonthCoupon).
  discounts?: Parameters<typeof carriesFirstMonthCoupon>[0]['discounts'];
  items: { data: SubscriptionItem[] };
  // Some older API versions still return this on the subscription itself.
  // Newer versions (2025-03-31+) moved it to subscription items.
  current_period_end?: number;
};

async function getOrgStripeIds() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from('profiles')
    .select('organization_id, role')
    .eq('id', user.id)
    .single();

  if (!profile?.organization_id) return null;

  const { data: org } = await supabase
    .from('organizations')
    .select(
      'id, plan, subscription_status, stripe_customer_id, stripe_subscription_id, subscription_ends_at, add_on_prompts, add_on_brands',
    )
    .eq('id', profile.organization_id)
    .single();

  return org ? { ...org, role: profile.role as string | null } : null;
}

/** What the plan's subscription adds (00546), for the plan switcher to say what a change does to it. */
function addOnsOf(org: { add_on_prompts?: unknown; add_on_brands?: unknown }) {
  const count = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);
  return { prompts: count(org.add_on_prompts), brands: count(org.add_on_brands) };
}

/**
 * The add-on items through a plan change (00546): on Growth they move to
 * the new interval's prices in the same update (tracking slots on
 * Enterprise too, 00564); on any other plan they end, their unused time
 * credited. Null when one has no price on the new
 * interval: the change doesn't go ahead.
 */
async function addOnItemChanges(
  sub: SubscriptionRaw,
  target: { planId: string; interval: 'month' | 'year' },
): Promise<Record<string, unknown>[] | null> {
  const { data, error } = await supabaseAdmin
    .from('add_on_products')
    .select(
      'id, kind, billing, active, price_cents, currency, grant_prompts, grant_brands, platform, grant_slots, stripe_price_id, stripe_lookup_key',
    )
    .in('kind', ['tracking', 'brand', 'slots']);
  if (error) throw new Error(error.message);
  const catalog = (data ?? []) as (PeriodRow & ResolvableRow)[];
  const plan = addOnsThroughPlanChange(sub.items.data as unknown as CartItem[], catalog, target);
  if (plan.missing.length) return null;
  const changes: Record<string, unknown>[] = plan.removals.map((id) => ({ id, deleted: true }));
  for (const swap of plan.swaps) {
    const price = await resolveAddOnPrice(stripe, swap.row as PeriodRow & ResolvableRow);
    if (!price) return null;
    changes.push({ id: swap.itemId, price });
  }
  return changes;
}

/** A card the charge needs was declined, or its bank wants it confirmed. */
function paymentFailed(err: unknown) {
  const message = err instanceof Error ? err.message : 'Payment failed';
  return NextResponse.json({ error: message, code: 'payment_failed' }, { status: 402 });
}

/** GET — current subscription details */
export async function GET() {
  try {
    const org = await getOrgStripeIds();
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!org.stripe_subscription_id) {
      return NextResponse.json({
        planId: org.plan ?? 'starter',
        status: org.subscription_status ?? 'inactive',
        currentPeriodEnd: org.subscription_ends_at,
        cancelAtPeriodEnd: false,
        priceAmount: null,
        interval: null,
      });
    }

    const sub = (await stripe.subscriptions.retrieve(org.stripe_subscription_id as string, {
      expand: ['discounts'],
    })) as unknown as SubscriptionRaw;

    const item = planItemOf(sub.items.data);
    const price = item?.price;

    return NextResponse.json({
      addOns: addOnsOf(org),
      // The app's first-month coupon is on it: a trial's first paid month is 50% off.
      firstMonthDiscount: carriesFirstMonthCoupon(sub),
      planId: org.plan ?? 'starter',
      status: sub.status,
      currentPeriodEnd: periodEndIso(sub),
      cancelAtPeriodEnd: sub.cancel_at_period_end,
      priceAmount: price?.unit_amount ? price.unit_amount / 100 : null,
      interval: price?.recurring?.interval ?? null,
    });
  } catch (err) {
    console.error('[stripe/subscription] GET error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal error' },
      { status: 500 },
    );
  }
}

/** The subscription's billing period, from its plan item's price. */
function intervalOf(sub: SubscriptionRaw): BillingInterval | null {
  const interval = planItemOf(sub.items.data)?.price?.recurring?.interval;
  return interval === 'month' || interval === 'year' ? interval : null;
}

/** The subscription as GET returns it, after a change. */
function subscriptionBody(planId: string, sub: SubscriptionRaw) {
  const price = planItemOf(sub.items.data)?.price;
  return {
    planId,
    status: sub.status,
    currentPeriodEnd: periodEndIso(sub),
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    priceAmount: price?.unit_amount ? price.unit_amount / 100 : null,
    interval: price?.recurring?.interval ?? null,
  };
}

/**
 * PATCH — reactivate, change plan or billing period (upgrade/downgrade,
 * monthly ↔ annual), or buy a free trial now.
 */
export async function PATCH(req: NextRequest) {
  try {
    const org = await getOrgStripeIds();
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Buying, changing or reactivating the plan charges the organization's
    // card: admins only, as the Anthropic key and team management are.
    if (org.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only admins can change the plan', code: 'admin_only' },
        { status: 403 },
      );
    }

    if (!org.stripe_subscription_id) {
      return NextResponse.json({ error: 'No active subscription' }, { status: 400 });
    }

    const parsed = planRequestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    const body = parsed.data;

    const subscriptionId = org.stripe_subscription_id as string;

    // Reactivate a canceled-at-period-end subscription
    if (body.reactivate) {
      const updated = (await stripe.subscriptions.update(subscriptionId, {
        cancel_at_period_end: false,
      })) as unknown as SubscriptionRaw;
      // Mirrored at once, as the webhook does after: the app-wide "plan
      // ends" band goes on the next page (00386).
      await supabaseAdmin
        .from('organizations')
        .update({ cancel_at_period_end: false })
        .eq('id', org.id);
      return NextResponse.json({
        status: updated.status,
        cancelAtPeriodEnd: false,
        currentPeriodEnd: periodEndIso(updated),
      });
    }

    const currentSub = (await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['discounts'],
    })) as unknown as SubscriptionRaw;
    const hasFirstMonth = carriesFirstMonthCoupon(currentSub);
    // The plan's item: a storage pack's (CHAT-18) stays as it is.
    const itemId = planItemOf(currentSub.items.data)?.id;

    if (!itemId) {
      return NextResponse.json({ error: 'Subscription item not found' }, { status: 400 });
    }

    const change = planChange(
      {
        status: currentSub.status,
        planId: (org.plan as string | null) ?? 'starter',
        interval: intervalOf(currentSub),
      },
      body,
    );
    if (change.kind === 'refused') {
      return NextResponse.json({ error: change.error }, { status: 400 });
    }

    const priceId = priceIdFor(change.planId, change.interval);
    if (!priceId) {
      return NextResponse.json({ error: 'Price not configured' }, { status: 400 });
    }

    let updated: SubscriptionRaw;
    if (change.kind === 'buy_now') {
      // The discount the first period is bought with. A year: never the
      // first-month coupon (a trial carrying it drops it). Monthly with the
      // offer's code: the app's coupon (kept if the trial carries it already,
      // attached otherwise while the offer is on). Any other code: a Stripe
      // promotion code.
      let discounts: '' | { promotion_code: string }[] | undefined;
      let coupon: string | null = null;
      let kept = false;
      if (change.interval === 'year') {
        if (hasFirstMonth) discounts = '';
      } else if (change.promoCode?.toUpperCase() === FIRST_MONTH_CODE && hasFirstMonth) {
        kept = true;
      } else if (change.promoCode?.toUpperCase() === FIRST_MONTH_CODE && firstMonthOfferOn()) {
        // A trial is a first subscription: nothing was paid before it.
        coupon = await firstMonthCoupon(stripe);
      }
      if (change.promoCode && !kept && !coupon && discounts === undefined) {
        const { data: codes } = await stripe.promotionCodes.list({
          code: change.promoCode,
          active: true,
          limit: 1,
        });
        const promotionCodeId = codes[0]?.id ?? null;
        if (!promotionCodeId) {
          return NextResponse.json(
            { error: "That promo code isn't valid", code: 'invalid_promo_code' },
            { status: 400 },
          );
        }
        discounts = [{ promotion_code: promotionCodeId }];
      }
      try {
        // The trial ends today and the first period is invoiced at once on
        // the card added for the trial. Nothing changes unless it's paid:
        // a declined card (or one its bank wants confirmed) is an error, and
        // the trial carries on.
        // The coupon refused by Stripe (deleted since it was checked): checked
        // again once, else bought at full price, never an error.
        updated = (await withFirstMonthCoupon(stripe, coupon, (offer) =>
          stripe.subscriptions.update(subscriptionId, {
            items: [{ id: itemId, price: priceId }],
            trial_end: 'now',
            cancel_at_period_end: false,
            proration_behavior: 'none',
            payment_behavior: 'error_if_incomplete',
            ...(offer ? { discounts: [{ coupon: offer }] } : {}),
            ...(discounts !== undefined ? { discounts } : {}),
            metadata: {
              plan_id: change.planId,
              organization_id: org.id,
              ...(kept || offer ? { [FIRST_MONTH_OFFER_META]: 'yes' } : {}),
            },
          }),
        )) as unknown as SubscriptionRaw;
      } catch (err) {
        return paymentFailed(err);
      }
    } else {
      // Growth's add-ons move with the period, or end with Growth.
      const addOnChanges = await addOnItemChanges(currentSub, {
        planId: change.planId,
        interval: change.interval,
      });
      if (!addOnChanges) {
        return NextResponse.json(
          {
            error: "Your add-ons can't move to that billing period right now.",
            code: 'add_ons_unavailable',
          },
          { status: 400 },
        );
      }
      // The first-month coupon is for a monthly plan only: a move to a year
      // drops it, so the year isn't billed at half price. A trial that was
      // promised it and moves back to monthly gets it again.
      let discounts: '' | undefined;
      let coupon: string | null = null;
      if (change.interval === 'year' && hasFirstMonth) {
        discounts = '';
      } else if (
        change.interval === 'month' &&
        !hasFirstMonth &&
        currentSub.status === 'trialing' &&
        currentSub.metadata?.[FIRST_MONTH_OFFER_META] === 'yes' &&
        firstMonthOfferOn()
      ) {
        coupon = await firstMonthCoupon(stripe);
      }
      try {
        // A new billing period is invoiced at once: as when buying, nothing
        // changes unless it's paid, so a declined card leaves the plan as it
        // was rather than on the new period and past due.
        updated = (await withFirstMonthCoupon(stripe, coupon, (offer) =>
          stripe.subscriptions.update(subscriptionId, {
            items: [{ id: itemId, price: priceId }, ...addOnChanges],
            ...(offer ? { discounts: [{ coupon: offer }] } : {}),
            ...(discounts !== undefined ? { discounts } : {}),
            metadata: { plan_id: change.planId, organization_id: org.id },
            proration_behavior: 'create_prorations',
            payment_behavior: 'error_if_incomplete',
          }),
        )) as unknown as SubscriptionRaw;
      } catch (err) {
        return paymentFailed(err);
      }
    }

    // Optimistic DB update. Stripe has already accepted the change, so this
    // is the server mirroring its own decision, not the caller writing their
    // own plan — hence the service role, same as the webhook. The period end
    // too, as the webhook writes it: a trial bought now starts its first
    // period today, and the monthly quotas, AI usage among them, count from
    // that period (quotaPeriodStart), so the trial's usage is left behind at
    // once rather than when the webhook lands. Buying a trial now resumes it
    // too (cancel_at_period_end false, above): the app-wide "plan ends" band
    // goes at once (00386).
    const endsAt = periodEndIso(updated);
    await supabaseAdmin
      .from('organizations')
      .update({
        plan: change.planId,
        subscription_status: updated.status,
        ...(endsAt ? { subscription_ends_at: endsAt } : {}),
        ...(change.kind === 'buy_now' ? { cancel_at_period_end: false } : {}),
      })
      .eq('id', org.id);

    // What the add-ons add now; the webhook writes the same from Stripe.
    if (change.kind !== 'buy_now') {
      try {
        await syncAddOns(subscriptionId);
      } catch (syncErr) {
        console.error('[stripe/subscription] Add-on sync failed:', syncErr);
      }
    }

    // Align prompts to the new plan's engine set so an upgrade actually
    // expands (Starter → Growth: 2 → 5 engines) or trims (Growth → Starter:
    // 4 → 2) the tracked engines. Same helper used by the Stripe success
    // route (#78) and the webhook (#79). We do it here too because PATCH
    // performs the optimistic plan write itself — by the time the matching
    // `subscription.updated` webhook arrives, the snapshot guard there
    // would see "plan unchanged" and skip alignment. A period change alone
    // keeps the plan's engines.
    if (change.planId !== org.plan) {
      try {
        const result = await alignPromptsToPlanForOrg(org.id, change.planId);
        console.log(
          `[stripe/subscription] Aligned ${result.promptCount} prompt(s) to plan=${change.planId} (${result.platforms.length} scrapers, ${result.models.length} models) for org ${org.id}`,
        );
      } catch (alignErr) {
        console.error('[stripe/subscription] Plan-engine alignment threw:', alignErr);
      }
    }

    return NextResponse.json(subscriptionBody(change.planId, updated));
  } catch (err) {
    console.error('[stripe/subscription] PATCH error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal error' },
      { status: 500 },
    );
  }
}

/** DELETE — cancel subscription at period end (admins only, as changing the plan is) */
export async function DELETE() {
  try {
    const org = await getOrgStripeIds();
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (org.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only admins can cancel the plan', code: 'admin_only' },
        { status: 403 },
      );
    }

    if (!org.stripe_subscription_id) {
      return NextResponse.json({ error: 'No active subscription' }, { status: 400 });
    }

    const updated = (await stripe.subscriptions.update(org.stripe_subscription_id as string, {
      cancel_at_period_end: true,
    })) as unknown as SubscriptionRaw;
    // Mirrored at once, as the webhook does after: every page shows when the
    // plan ends (00386), with its period end.
    const endsAt = periodEndIso(updated);
    await supabaseAdmin
      .from('organizations')
      .update({
        cancel_at_period_end: true,
        ...(endsAt ? { subscription_ends_at: endsAt } : {}),
      })
      .eq('id', org.id);

    return NextResponse.json({
      cancelAtPeriodEnd: true,
      currentPeriodEnd: periodEndIso(updated),
    });
  } catch (err) {
    console.error('[stripe/subscription] DELETE error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal error' },
      { status: 500 },
    );
  }
}
