import type Stripe from 'stripe';
import { contractPlanColumns, type ContractPlanId } from '@/lib/agency-plans';
import { alignPromptsToPlanForOrg } from '@/lib/plan-engines';
import { stripe } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { syncAddOns } from './add-on-sync';
import { paidAgencyPreset } from './agency-purchase';
import { periodEndIso } from './period-end';

/**
 * Opens an agency plan bought in Billing (lib/billing/agency-purchase.ts)
 * once Stripe says it is paid: the plan a staff assignment gives (plan
 * Enterprise, the preset's limits, contract_plan), with the subscription
 * linked. Called by the Stripe webhook (a paid Checkout or invoice), the
 * Checkout return page and the purchase route, whichever comes first; each
 * call writes the same, so a second changes nothing.
 *
 * Only for a subscription whose metadata names an agency plan, that runs
 * without a trial and whose latest invoice is paid (paidAgencyPreset), and
 * only on the workspace its metadata names whose Stripe customer is the
 * subscription's own. Anything else opens nothing. Throws on a database
 * failure, so Stripe sends the event again. Server only.
 */

export type AgencyOpenResult =
  | { opened: false }
  | {
      opened: true;
      orgId: string;
      preset: ContractPlanId;
      /** Whether the workspace was on another plan before (prompts were aligned). */
      changed: boolean;
    };

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  !value ? null : typeof value === 'string' ? value : value.id;

/** Opens the agency plan a subscription (its latest invoice expanded) has paid for. */
export async function openAgencyPlan(
  subscription: Stripe.Subscription,
  ctx: string,
): Promise<AgencyOpenResult> {
  const preset = paidAgencyPreset(subscription);
  const orgId = subscription.metadata?.organization_id;
  const customerId = idOf(subscription.customer as string | { id: string } | null);
  if (!preset || !orgId || !customerId) return { opened: false };

  const { data: before, error: readError } = await supabaseAdmin
    .from('organizations')
    .select('id, plan, contract_plan')
    .eq('id', orgId)
    .eq('stripe_customer_id', customerId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!before) {
    console.error(`[${ctx}] Agency plan paid but no workspace has its customer:`, orgId);
    return { opened: false };
  }

  const endsAt = periodEndIso(subscription);
  const { error } = await supabaseAdmin
    .from('organizations')
    .update({
      ...contractPlanColumns(preset),
      stripe_subscription_id: subscription.id,
      subscription_status: subscription.status,
      ...(endsAt ? { subscription_ends_at: endsAt } : {}),
      cancel_at_period_end: subscription.cancel_at_period_end ?? false,
    })
    .eq('id', before.id);
  if (error) throw new Error(error.message);

  const changed = before.plan !== 'enterprise' || before.contract_plan !== preset;
  if (changed) {
    console.log(`[${ctx}] Agency plan ${preset} opened for org`, before.id);
    // Prompts follow the plan's engines (Growth's, on an agency plan). Never undoes the plan.
    try {
      await alignPromptsToPlanForOrg(before.id, 'enterprise');
    } catch (err) {
      console.error(`[${ctx}] Plan-engine alignment threw for org`, before.id, err);
    }
  }
  // Growth's add-ons a move off Growth ended, read again from Stripe.
  try {
    await syncAddOns(subscription.id);
  } catch (err) {
    console.error(`[${ctx}] Add-on sync failed for org`, before.id, err);
  }
  return { opened: true, orgId: before.id, preset, changed };
}

/** Reads the subscription with its latest invoice, then opens its agency plan if paid. */
export async function openPaidAgencyPlan(
  subscriptionId: string,
  ctx: string,
): Promise<AgencyOpenResult> {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ['latest_invoice'],
  });
  return openAgencyPlan(subscription, ctx);
}
