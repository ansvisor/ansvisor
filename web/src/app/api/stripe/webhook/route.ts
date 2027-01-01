import { NextRequest, NextResponse, after } from 'next/server';
import { stripe } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { alignPromptsToPlanForOrg } from '@/lib/plan-engines';
import { periodEndIso } from '@/lib/billing/period-end';
import { startFirstTrackingRun } from '@/lib/billing/first-run';
import { isSubscriptionActive } from '@/config/plans';
import { contractPlanOfMetadata, endedContractPlanColumns } from '@/lib/agency-plans';
import { openOrLinkAgencyCheckout, openPaidAgencyPlan } from '@/lib/billing/agency-open';
import { hideDemoBrandAfterPurchase } from '@/lib/demo/hide-after-purchase';
import { boughtFromOffer, offerIsOpen, openPaidOffer } from '@/lib/billing/offer-purchase';
import { handleAddOnEvent } from '@/lib/billing/add-on-webhook';
import { syncAddOns } from '@/lib/billing/add-on-sync';
import { handleTrialWillEnd } from '@/lib/billing/trial-ending';
import { ADD_CARD_METADATA_KEY, finishAddCard } from '@/lib/billing/no-card-add-card';
import { updatedSubscriptionPlan } from '@/lib/billing/no-card-trial';
import { applyTrialFirstMonthOffer } from '@/lib/billing/trial-offer';
import { sendBillingEvent } from '@/lib/billing/trial-events';
import { sendGa4Purchase } from '@/lib/ga4/purchase';
import type Stripe from 'stripe';

/**
 * Run the shared prompt-engine alignment for an org, logging the result
 * and swallowing errors so a single failed update can't blow up the
 * whole webhook handler (Stripe retries on non-2xx). Each call is
 * idempotent — re-running with the same plan is a no-op write.
 */
async function alignPromptsSafe(orgId: string, planId: string, ctx: string) {
  try {
    const result = await alignPromptsToPlanForOrg(orgId, planId);
    console.log(
      `[webhook:${ctx}] Aligned ${result.promptCount} prompt(s) to plan=${planId} (${result.platforms.length} scrapers, ${result.models.length} models) for org ${orgId}`,
    );
  } catch (err) {
    console.error(`[webhook:${ctx}] Plan-engine alignment threw for org ${orgId}:`, err);
  }
}

export async function POST(req: NextRequest) {
  const body = await req.text();
  const signature = req.headers.get('stripe-signature');

  if (!signature) {
    return NextResponse.json({ error: 'Missing signature' }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    console.error('[stripe/webhook] Signature verification failed:', err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  try {
    // Add-on packs (CHAT-18): granted here only. A pack's Checkout and a
    // packs-only invoice are theirs alone; the plan's handlers never see them.
    if (await handleAddOnEvent(event)) {
      return NextResponse.json({ received: true });
    }

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        // A card added to a free trial that started without one (setup mode):
        // it becomes the trial's, if the return page hasn't made it so yet.
        if (session.mode === 'setup') {
          if (session.metadata?.[ADD_CARD_METADATA_KEY] === 'true') {
            await finishAddCard(session.id);
          }
          break;
        }
        const customerId =
          typeof session.customer === 'string' ? session.customer : session.customer?.id;
        const subscriptionId =
          typeof session.subscription === 'string'
            ? session.subscription
            : session.subscription?.id;

        if (customerId && subscriptionId) {
          // Fetch the subscription to get metadata
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          const orgId = subscription.metadata.organization_id;
          const planId = subscription.metadata.plan_id;
          console.log(
            '[webhook] checkout.session.completed — orgId:',
            orgId,
            'planId:',
            planId,
            'customerId:',
            customerId,
            'subscriptionId:',
            subscriptionId,
          );

          // An agency plan bought in Billing (agency PR 1): it opens only once
          // its first invoice is paid (lib/billing/agency-open.ts), with its
          // preset; a payment still processing opens nothing, only links the
          // subscription (no second Checkout beside it), and invoice.paid
          // opens it later.
          if (orgId && contractPlanOfMetadata(subscription.metadata)) {
            const opened = await openOrLinkAgencyCheckout(subscriptionId, 'webhook:checkout');
            if (opened.opened) {
              await hideDemoBrandAfterPurchase(opened.orgId, 'active', 'webhook:checkout');
              await startFirstTrackingRun({
                orgId: opened.orgId,
                subscriptionStatus: 'active',
                purchaseStarted: session.created,
                ctx: 'webhook:checkout',
              });
            } else {
              console.log('[webhook] Agency plan checkout not paid yet for org:', orgId);
            }
            await sendBillingEvent(event, subscription, orgId);
            break;
          }

          // A plan staff offered a handed-over account: opened once its first
          // invoice is paid, here or by invoice.paid (lib/billing/offer-purchase.ts).
          if (boughtFromOffer(subscription.metadata)) {
            await openPaidOffer(subscriptionId, 'webhook:checkout');
            await sendBillingEvent(event, subscription, orgId || null);
            break;
          }

          if (orgId) {
            // The period end too: no update event follows a new subscription
            // until it renews or changes, and the quota period and Cancel's
            // "give us 3 days" read it.
            const endsAt = periodEndIso(subscription);
            // An agency contract plan (00618) ends with any other plan bought.
            const { data: contract } =
              (planId || 'starter') === 'enterprise'
                ? { data: null }
                : await supabaseAdmin
                    .from('organizations')
                    .select('contract_plan')
                    .eq('id', orgId)
                    .maybeSingle();
            const { error } = await supabaseAdmin
              .from('organizations')
              .update({
                // trialing for a first subscription, active without a trial.
                subscription_status: subscription.status,
                plan: planId || 'starter',
                ...endedContractPlanColumns(planId || 'starter', contract),
                stripe_customer_id: customerId,
                stripe_subscription_id: subscriptionId,
                ...(endsAt ? { subscription_ends_at: endsAt } : {}),
                // A new subscription renews: the app-wide "plan ends" band is off.
                cancel_at_period_end: subscription.cancel_at_period_end ?? false,
              })
              .eq('id', orgId);
            if (error) {
              console.error('[webhook] DB update error:', error);
            } else {
              console.log('[webhook] DB updated successfully for org:', orgId);
              // Mirror the success-route alignment so checkouts that race
              // ahead of the redirect (or that happen out-of-band entirely)
              // still get prompts in sync. Idempotent.
              await alignPromptsSafe(orgId, planId || 'starter', 'checkout');
              // A plan bought: the demo brand steps aside. Here only, at the
              // start of a subscription; never on its updates.
              await hideDemoBrandAfterPurchase(orgId, subscription.status, 'webhook:checkout');
              // The first run too, after the alignment so it tracks the plan's
              // engines: the return page may never load (a closed tab). One
              // run per checkout, whichever of the two comes first.
              await startFirstTrackingRun({
                orgId,
                subscriptionStatus: subscription.status,
                purchaseStarted: session.created,
                ctx: 'webhook:checkout',
              });
              // Growth's add-ons on it (00546), once the row names it.
              await syncAddOns(subscriptionId);
            }
          }
          // A trial started with the first-month offer: the code goes on now,
          // after the trial's $0 invoice, for the first paid month.
          await applyTrialFirstMonthOffer(stripe, subscription);
          // PostHog: trial_started or plan_purchased, as Stripe has it. Never fails.
          await sendBillingEvent(event, subscription, orgId || null);
        } else {
          console.log(
            '[webhook] checkout.session.completed — missing customerId or subscriptionId:',
            { customerId, subscriptionId },
          );
        }
        break;
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId =
          typeof subscription.customer === 'string'
            ? subscription.customer
            : subscription.customer?.id;

        // One from a staff's offer not paid yet changes nothing on the
        // workspace, which keeps what it had until it is.
        if (
          boughtFromOffer(subscription.metadata) &&
          !offerIsOpen(await openPaidOffer(subscription.id, 'webhook:subscription.updated'))
        ) {
          break;
        }

        if (customerId) {
          const updates: Record<string, unknown> = {
            subscription_status: subscription.status,
            // Canceled to the end of its period, or resumed: the app-wide
            // "plan ends" band (00386).
            cancel_at_period_end: subscription.cancel_at_period_end ?? false,
          };
          // Skipped when Stripe gives no period end, rather than cleared.
          const endsAt = periodEndIso(subscription);
          if (endsAt) updates.subscription_ends_at = endsAt;
          // A free trial without a card (00582) keeps its smaller limits only
          // while it trials: paid on a saved card at its end, they lift.
          if (subscription.status !== 'trialing') updates.trial_without_card = false;

          // Update plan if metadata has plan_id, except while a trial without
          // a card runs: a card saved for Growth names it at once, and the
          // trial keeps Starter's limits until it ends.
          const newPlanId = updatedSubscriptionPlan(subscription);
          if (newPlanId) {
            updates.plan = newPlanId;
          }

          // Snapshot the pre-update plan so we can detect plan transitions
          // (Starter → Growth, Growth → Starter, etc.) and only re-align
          // prompts when the plan actually changed. Without this, every
          // routine subscription.updated event (renewal, status flip) would
          // re-run the alignment unnecessarily.
          const { data: orgBefore } = await supabaseAdmin
            .from('organizations')
            .select('id, plan, contract_plan')
            .eq('stripe_customer_id', customerId)
            .maybeSingle();
          // Stripe names a plan other than Enterprise: an agency contract
          // plan (00618) ends, its preset with it.
          if (newPlanId) Object.assign(updates, endedContractPlanColumns(newPlanId, orgBefore));

          await supabaseAdmin
            .from('organizations')
            .update(updates)
            .eq('stripe_customer_id', customerId);

          const planChanged = Boolean(orgBefore && newPlanId && newPlanId !== orgBefore.plan);
          if (orgBefore && planChanged && newPlanId) {
            // Plan changed — re-align prompts. Handles both expansion
            // (Starter → Growth: 2 → 5 engines) and contraction
            // (Growth → Starter: 4 → 2 engines). Issue #79.
            await alignPromptsSafe(orgBefore.id, newPlanId, 'subscription.updated');
          }

          // A delayed payment (SEPA, for one) that went through: the
          // checkout left the subscription incomplete, so nothing started
          // the first run then. Only on that change, never on a renewal.
          const previous = event.data.previous_attributes as
            | Partial<Stripe.Subscription>
            | undefined;
          if (orgBefore && previous?.status === 'incomplete') {
            // Stripe doesn't order its events: this one can come before the
            // checkout's, whose alignment then hasn't run. Align here too, so
            // the run tracks only the plan's engines. Idempotent.
            if (!planChanged && isSubscriptionActive(subscription.status)) {
              await alignPromptsSafe(
                orgBefore.id,
                newPlanId || orgBefore.plan || 'starter',
                'subscription.updated',
              );
            }
            // The purchase started only now: the demo brand steps aside, as
            // on a checkout paid at once.
            await hideDemoBrandAfterPurchase(
              orgBefore.id,
              subscription.status,
              'webhook:subscription.updated',
            );
            await startFirstTrackingRun({
              orgId: orgBefore.id,
              subscriptionStatus: subscription.status,
              purchaseStarted: subscription.created,
              ctx: 'webhook:subscription.updated',
            });
          }
          // Growth's add-ons (00546): an item added, changed or removed, or
          // the status they count under. Read from Stripe afresh.
          await syncAddOns(subscription.id);
          // PostHog: trial_converted, trial_canceled or plan_purchased. Never fails.
          await sendBillingEvent(event, subscription, orgBefore?.id ?? null);
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId =
          typeof subscription.customer === 'string'
            ? subscription.customer
            : subscription.customer?.id;

        // Never paid, so never opened: nothing of the workspace's ends with it.
        if (
          boughtFromOffer(subscription.metadata) &&
          !offerIsOpen(await openPaidOffer(subscription.id, 'webhook:subscription.deleted'))
        ) {
          break;
        }

        if (customerId) {
          // Snapshot to know whether this is an actual downgrade (Growth →
          // Starter) — if they were already on Starter, alignment is a
          // no-op anyway, but skipping the call avoids needless queries.
          const { data: orgBefore } = await supabaseAdmin
            .from('organizations')
            .select('id, plan, contract_plan')
            .eq('stripe_customer_id', customerId)
            .maybeSingle();

          await supabaseAdmin
            .from('organizations')
            .update({
              subscription_status: 'canceled',
              plan: 'starter',
              // An agency contract plan (00618) ends with it, its preset too.
              ...endedContractPlanColumns('starter', orgBefore),
              // Ended: read-only now, so no "plan ends" band.
              cancel_at_period_end: false,
            })
            .eq('stripe_customer_id', customerId);

          if (orgBefore && orgBefore.plan !== 'starter') {
            // Trim prompts back to Starter's 2-engine set so a downgraded
            // org doesn't keep paying scraper cost on engines the plan no
            // longer covers. Issue #79.
            await alignPromptsSafe(orgBefore.id, 'starter', 'subscription.deleted');
          }
          // Its add-ons ended with it (00546).
          await syncAddOns(subscription.id);
          // PostHog: trial_canceled, for a trial that ended early. Never fails.
          await sendBillingEvent(event, subscription, orgBefore?.id ?? null);
        }
        break;
      }

      case 'customer.subscription.trial_will_end': {
        // 3 days before a free trial ends: the trial reminder e-mail, once
        // per trial, cloud only (lib/billing/trial-ending.ts). Resend rate
        // limited it (a 429): answer 500, so Stripe sends the event again.
        const subscription = event.data.object as Stripe.Subscription;
        if ((await handleTrialWillEnd(stripe, subscription.id)) === 'retry') {
          return NextResponse.json({ error: 'Trial reminder not sent' }, { status: 500 });
        }
        break;
      }

      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId =
          typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;

        // A $0 invoice (a trial's first, 00582) proves no payment: it left a
        // trial without a card reading active. Its status comes from
        // customer.subscription.updated instead.
        if (customerId && invoice.amount_paid !== 0) {
          await supabaseAdmin
            .from('organizations')
            .update({ subscription_status: 'active' })
            .eq('stripe_customer_id', customerId);
          // GA4's purchase for the workspace's first paid invoice, after the
          // answer: it never holds the webhook up, and never fails it.
          after(() => sendGa4Purchase(invoice));
        }
        break;
      }

      case 'invoice.paid': {
        // An agency plan bought in Billing (agency PR 1) opens on its paid
        // invoice: the first one of a Checkout paid later (a bank debit), or
        // the difference of a switch. Any other subscription's invoice opens
        // nothing (openPaidAgencyPlan reads its metadata and latest invoice).
        const invoice = event.data.object as Stripe.Invoice;
        const parent = invoice.parent?.subscription_details?.subscription;
        const subscriptionId = typeof parent === 'string' ? parent : parent?.id;
        if (subscriptionId) {
          const agency = await openPaidAgencyPlan(subscriptionId, 'webhook:invoice.paid');
          // Or a plan staff offered a handed-over account.
          if (!agency.opened) await openPaidOffer(subscriptionId, 'webhook:invoice.paid');
        }
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId =
          typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;

        if (customerId) {
          await supabaseAdmin
            .from('organizations')
            .update({ subscription_status: 'past_due' })
            .eq('stripe_customer_id', customerId);
        }
        break;
      }
    }
  } catch (err) {
    console.error('[stripe/webhook] Error processing event:', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
