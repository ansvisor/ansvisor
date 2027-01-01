'use server';

import { revalidatePath } from 'next/cache';
import type Stripe from 'stripe';
import { isSubscriptionActive } from '@/config/plans';
import {
  contractPlanColumns,
  contractPlanMetadata,
  contractPlanOverrides,
  contractPlanOf,
  isContractPlanId,
} from '@/lib/agency-plans';
import type { ContractPlanId } from '@/lib/agency-plans';
import { syncAddOns } from '@/lib/billing/add-on-sync';
import { planItemOf } from '@/lib/billing/add-ons';
import { NO_CARD_METADATA_KEY } from '@/lib/billing/no-card-trial';
import { periodEndIso } from '@/lib/billing/period-end';
import { isChatStaff } from '@/lib/chat/staff';
import { alignPromptsToPlanForOrg } from '@/lib/plan-engines';
import { isStripeCustomerId, isUuid } from '@/lib/staff-accounts';
import {
  isOverrideKey,
  isValidOverride,
  overrideValueOf,
  withOverride,
  type OverrideKey,
  overridesOf,
  ownPlatformsOf,
  parsePlatforms,
  withPlatforms,
} from '@/lib/staff-plan-overrides';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Ansvisor staff's changes to a workspace's agency contract plan (00618),
 * from the staff Accounts page (/dashboard/admin/accounts): assign Agency 10
 * or Agency 25, change between them, or remove it; and the switch that shows
 * the agency plans on its Billing to buy (00621, agency PR 1). Staff only
 * (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing is there.
 *
 * Each one reads the workspace by its id with the service role, refuses
 * unless the account name typed matches, checks the subscription in Stripe,
 * writes the subscription's metadata so the webhook keeps the plan on its
 * renewals and updates (customer.subscription.updated sets the plan from
 * metadata.plan_id and never touches plan_overrides or contract_plan), then
 * the workspace, and logs who did it (staff_account_changes). Nothing is
 * charged, refunded or deleted in Stripe or the app.
 *
 * And stopping a whole account, or starting it again (00625): see
 * stopAccount. And a hand-made Enterprise contract's own limits (scale PR 8):
 * see setPlanLimit.
 *
 * A refusal comes back as a reason the page words; an error from Stripe or
 * the database is thrown.
 */

/** Why a change didn't happen; the page has the words for each. */
export type StaffAccountRefusal =
  | 'invalid'
  | 'not_found'
  | 'name_mismatch'
  | 'hand_made_enterprise'
  | 'has_contract_plan'
  | 'no_contract_plan'
  | 'same_plan'
  | 'invalid_customer'
  | 'customer_linked'
  | 'customer_missing'
  | 'no_subscription'
  | 'several_subscriptions'
  | 'no_card_trial'
  | 'non_standard_price'
  | 'not_running'
  | 'stripe_subscription'
  | 'not_stopped'
  | 'not_hand_made_enterprise';

export type StaffAccountResult = { ok: true } | { ok: false; reason: StaffAccountRefusal };

type StaffChangeAction =
  | 'contract_plan_assigned'
  | 'contract_plan_changed'
  | 'contract_plan_removed'
  | 'agency_plans_turned_on'
  | 'agency_plans_turned_off'
  | 'account_stopped'
  | 'account_started'
  | 'plan_limit_changed';

const ORG_COLUMNS =
  'id, name, plan, contract_plan, plan_overrides, agency_plans, subscription_status, stripe_customer_id, stripe_subscription_id, staff_stopped_at, staff_stopped_status';

interface OrgRow {
  id: string;
  name: string;
  plan: string | null;
  contract_plan: string | null;
  plan_overrides: unknown;
  agency_plans: boolean | null;
  subscription_status: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  staff_stopped_at: string | null;
  staff_stopped_status: string | null;
}

const refuse = (reason: StaffAccountRefusal): StaffAccountResult => ({ ok: false, reason });

/**
 * Stripe, loaded when an action needs it: lib/stripe.ts makes its client on
 * load and throws without its key, which would break every action bundled
 * beside this file (as lib/billing/add-ons.ts loadStripe says).
 */
async function loadStripeLib() {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('Stripe is not configured');
  return import('@/lib/stripe');
}

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

/** The workspace by its id, or null when there is none. */
async function readOrg(orgId: string): Promise<OrgRow | null> {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select(ORG_COLUMNS)
    .eq('id', orgId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as OrgRow | null) ?? null;
}

/** Whether the name typed in the confirm window is the workspace's. */
const nameMatches = (org: OrgRow, typed: unknown) =>
  typeof typed === 'string' && typed.trim() !== '' && typed.trim() === org.name.trim();

/**
 * The customer's one subscription that runs (active or trialing), or why
 * there isn't one to use: the customer is missing or deleted, has none, has
 * more than one, or has only a free trial without a card, which Stripe
 * cancels at its end.
 */
async function runningSubscription(
  stripe: Stripe,
  customerId: string,
): Promise<{ subscription: Stripe.Subscription } | { reason: StaffAccountRefusal }> {
  try {
    const customer = await stripe.customers.retrieve(customerId);
    if (customer.deleted) return { reason: 'customer_missing' };
  } catch (err) {
    if ((err as { code?: string }).code === 'resource_missing') {
      return { reason: 'customer_missing' };
    }
    throw err;
  }
  const { data } = await stripe.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 100,
  });
  const running = data.filter((sub) => isSubscriptionActive(sub.status));
  if (running.length === 0) return { reason: 'no_subscription' };
  if (running.length > 1) return { reason: 'several_subscriptions' };
  const subscription = running[0];
  if (
    subscription.status === 'trialing' &&
    subscription.metadata?.[NO_CARD_METADATA_KEY] === 'true'
  ) {
    return { reason: 'no_card_trial' };
  }
  return { subscription };
}

/** The standard plan (Starter or Growth) a Stripe price is, or null. */
function standardPlanOfPrice(
  priceIds: Record<'starter' | 'growth', { monthly?: string; annual?: string }>,
  priceId: string | null | undefined,
): 'starter' | 'growth' | null {
  if (!priceId) return null;
  for (const planId of ['starter', 'growth'] as const) {
    const prices = priceIds[planId];
    if (priceId === prices.monthly || priceId === prices.annual) return planId;
  }
  return null;
}

/** The plan item's price id on a subscription that may also hold add-ons. */
function planPriceId(subscription: Stripe.Subscription): string | null {
  const price = planItemOf(subscription.items.data)?.price;
  return (typeof price === 'string' ? price : price?.id) ?? null;
}

/** The subscription's state as the workspace keeps it, as the webhook writes it. */
function subscriptionColumns(subscription: Stripe.Subscription) {
  const endsAt = periodEndIso(subscription);
  return {
    stripe_subscription_id: subscription.id,
    subscription_status: subscription.status,
    ...(endsAt ? { subscription_ends_at: endsAt } : {}),
    cancel_at_period_end: subscription.cancel_at_period_end ?? false,
  };
}

/**
 * After the plan changed: prompts follow the plan's engines, and the
 * subscription's add-ons are read again, which also sets the prompts past a
 * smaller limit waiting for a spot (as the webhook and Billing's plan change
 * do). Neither may undo the change, so a failure is only logged.
 */
async function followPlan(
  orgId: string,
  planId: string,
  subscriptionId: string,
  planChanged: boolean,
) {
  if (planChanged) {
    try {
      await alignPromptsToPlanForOrg(orgId, planId);
    } catch (err) {
      console.error('[staff-accounts] Plan-engine alignment threw for org', orgId, err);
    }
  }
  try {
    await syncAddOns(subscriptionId);
  } catch (err) {
    console.error('[staff-accounts] Add-on sync failed for org', orgId, err);
  }
}

/** One row in the staff's log; a failed write is logged, the change stays. */
async function logChange(
  orgId: string,
  email: string,
  action: StaffChangeAction,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  const { error } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: orgId,
    staff_email: email,
    action,
    details: { before, after },
  });
  if (error) console.error('[staff-accounts] Could not log the change for org', orgId, error);
}

function revalidate(orgId: string) {
  revalidatePath('/dashboard/admin/accounts');
  revalidatePath(`/dashboard/admin/accounts/${orgId}`);
}

const snapshot = (org: OrgRow) => ({
  plan: org.plan,
  contract_plan: org.contract_plan,
  stripe_customer_id: org.stripe_customer_id,
  stripe_subscription_id: org.stripe_subscription_id,
});

/**
 * Puts the workspace on a contract plan billed by the customer's one running
 * subscription: its metadata first, then the workspace (plan Enterprise, the
 * preset's limits, the customer and subscription linked, a free trial
 * without a card's smaller limits ended, as when a plan is paid for).
 */
async function applyContractPlan(
  org: OrgRow,
  preset: ContractPlanId,
  customerId: string,
  email: string,
  action: 'contract_plan_assigned' | 'contract_plan_changed',
): Promise<StaffAccountResult> {
  const { data: linked, error: linkedError } = await supabaseAdmin
    .from('organizations')
    .select('id')
    .eq('stripe_customer_id', customerId)
    .neq('id', org.id)
    .limit(1);
  if (linkedError) throw new Error(linkedError.message);
  if ((linked ?? []).length > 0) return refuse('customer_linked');

  const { stripe } = await loadStripeLib();
  const found = await runningSubscription(stripe, customerId);
  if ('reason' in found) return refuse(found.reason);

  // As it was, before anything is written.
  const before = snapshot(org);
  const updated = await stripe.subscriptions.update(found.subscription.id, {
    metadata: { organization_id: org.id, ...contractPlanMetadata(preset) },
  });

  const { error } = await supabaseAdmin
    .from('organizations')
    .update({
      // Plan Enterprise with the preset's limits; paid by contract, so a free
      // trial without a card's smaller limits end, as the webhook ends them
      // when a plan is paid for (00582).
      ...contractPlanColumns(preset, org),
      stripe_customer_id: customerId,
      ...subscriptionColumns(updated),
    })
    .eq('id', org.id);
  if (error) {
    throw new Error(`Stripe was updated but the account wasn't: ${error.message}. Try again.`);
  }

  await followPlan(org.id, 'enterprise', updated.id, before.plan !== 'enterprise');
  await logChange(org.id, email, action, before, {
    plan: 'enterprise',
    contract_plan: preset,
    stripe_customer_id: customerId,
    stripe_subscription_id: updated.id,
  });
  revalidate(org.id);
  return { ok: true };
}

/**
 * Assigns Agency 10 or Agency 25 to a workspace billed by the Stripe
 * customer given, which must have exactly one running subscription and
 * belong to no other workspace. Never over an Enterprise contract set up by
 * hand: that one is changed by hand, its overrides kept.
 */
export async function assignContractPlan(
  orgId: string,
  preset: ContractPlanId,
  stripeCustomerId: string,
  confirmName: string,
): Promise<StaffAccountResult> {
  const email = await staffEmail();
  if (!isUuid(orgId) || !isContractPlanId(preset)) return refuse('invalid');
  const customerId = typeof stripeCustomerId === 'string' ? stripeCustomerId.trim() : '';
  if (!isStripeCustomerId(customerId)) return refuse('invalid_customer');

  const org = await readOrg(orgId);
  if (!org) return refuse('not_found');
  if (!nameMatches(org, confirmName)) return refuse('name_mismatch');
  if (contractPlanOf(org)) return refuse('has_contract_plan');
  if (org.plan === 'enterprise') return refuse('hand_made_enterprise');

  return applyContractPlan(org, preset, customerId, email, 'contract_plan_assigned');
}

/**
 * Moves a workspace on a contract plan to the other preset, on its linked
 * Stripe customer's one running subscription.
 */
export async function changeContractPlan(
  orgId: string,
  preset: ContractPlanId,
  confirmName: string,
): Promise<StaffAccountResult> {
  const email = await staffEmail();
  if (!isUuid(orgId) || !isContractPlanId(preset)) return refuse('invalid');

  const org = await readOrg(orgId);
  if (!org) return refuse('not_found');
  if (!nameMatches(org, confirmName)) return refuse('name_mismatch');
  const current = contractPlanOf(org);
  if (!current) return refuse('no_contract_plan');
  if (current === preset) return refuse('same_plan');
  if (!isStripeCustomerId(org.stripe_customer_id)) return refuse('invalid_customer');

  return applyContractPlan(org, preset, org.stripe_customer_id, email, 'contract_plan_changed');
}

/**
 * Takes a workspace off its contract plan, back to the plan its Stripe
 * subscription's price is (Starter or Growth), as a smaller plan is taken
 * on: prompts follow its engines, and those past its limit wait for a spot;
 * no brand or prompt is deleted. A price that isn't a standard one is
 * refused: it is changed in Stripe first.
 */
export async function removeContractPlan(
  orgId: string,
  confirmName: string,
): Promise<StaffAccountResult> {
  const email = await staffEmail();
  if (!isUuid(orgId)) return refuse('invalid');

  const org = await readOrg(orgId);
  if (!org) return refuse('not_found');
  if (!nameMatches(org, confirmName)) return refuse('name_mismatch');
  if (!contractPlanOf(org)) return refuse('no_contract_plan');
  if (!isStripeCustomerId(org.stripe_customer_id)) return refuse('invalid_customer');

  const { stripe, PRICE_IDS } = await loadStripeLib();
  const found = await runningSubscription(stripe, org.stripe_customer_id);
  if ('reason' in found) return refuse(found.reason);
  const planId = standardPlanOfPrice(PRICE_IDS, planPriceId(found.subscription));
  if (!planId) return refuse('non_standard_price');

  // As it was, before anything is written.
  const before = snapshot(org);
  const updated = await stripe.subscriptions.update(found.subscription.id, {
    metadata: { organization_id: org.id, plan_id: planId, contract_plan: '' },
  });

  const { error } = await supabaseAdmin
    .from('organizations')
    .update({
      plan: planId,
      plan_overrides: null,
      contract_plan: null,
      ...subscriptionColumns(updated),
    })
    .eq('id', org.id);
  if (error) {
    throw new Error(`Stripe was updated but the account wasn't: ${error.message}. Try again.`);
  }

  await followPlan(org.id, planId, updated.id, true);
  await logChange(org.id, email, 'contract_plan_removed', before, {
    plan: planId,
    contract_plan: null,
    stripe_customer_id: before.stripe_customer_id,
    stripe_subscription_id: updated.id,
  });
  revalidate(org.id);
  return { ok: true };
}

/**
 * Shows or hides the agency plans (Agency 10, Agency 25) on the workspace's
 * Billing, to buy through Stripe (agency PR 1). Nothing is charged and no
 * plan changes here: a plan opens only once the customer has paid for it,
 * and one bought already stays when the switch goes off. Logged; the same
 * value again changes nothing and logs nothing.
 */
export async function setAgencyPlans(orgId: string, on: boolean): Promise<StaffAccountResult> {
  const email = await staffEmail();
  if (!isUuid(orgId) || typeof on !== 'boolean') return refuse('invalid');

  const org = await readOrg(orgId);
  if (!org) return refuse('not_found');
  const before = org.agency_plans === true;
  if (before === on) return { ok: true };

  const { error } = await supabaseAdmin
    .from('organizations')
    .update({ agency_plans: on })
    .eq('id', org.id);
  if (error) throw new Error(error.message);

  await logChange(
    org.id,
    email,
    on ? 'agency_plans_turned_on' : 'agency_plans_turned_off',
    { agency_plans: before },
    { agency_plans: on },
  );
  revalidate(org.id);
  return { ok: true };
}

/** The account's stop as the log keeps it, before and after a change. */
const stopSnapshot = (status: string | null, stoppedAt: string | null) => ({
  subscription_status: status,
  staff_stopped_at: stoppedAt,
});

/**
 * Stops a whole workspace (00625), so nothing that costs runs for it: its
 * subscription_status becomes 'canceled', the read-only workspace every
 * check already knows (no tracking, AI, agent or paid nightly work; its data
 * stays readable, and its people are offered a plan). The status it had is
 * kept, for startAccount to put back. Asks for the account's name.
 *
 * Only an account no Stripe subscription runs for (an Enterprise set up by
 * hand): one Stripe bills, a free trial without a card included, is stopped
 * in Stripe, or Stripe's next event would open it again. An account that is
 * read-only already has nothing to stop. A paid invoice, or a plan the
 * customer buys, opens it again, as for any read-only workspace.
 */
export async function stopAccount(orgId: string, confirmName: string): Promise<StaffAccountResult> {
  const email = await staffEmail();
  if (!isUuid(orgId)) return refuse('invalid');

  const org = await readOrg(orgId);
  if (!org) return refuse('not_found');
  if (!nameMatches(org, confirmName)) return refuse('name_mismatch');
  if (!isSubscriptionActive(org.subscription_status)) {
    return org.staff_stopped_at ? { ok: true } : refuse('not_running');
  }
  if (org.stripe_customer_id) {
    const { stripe } = await loadStripeLib();
    const found = await runningSubscription(stripe, org.stripe_customer_id);
    const runs =
      !('reason' in found) ||
      found.reason === 'no_card_trial' ||
      found.reason === 'several_subscriptions';
    if (runs) return refuse('stripe_subscription');
  }

  // As it was, before anything is written.
  const before = stopSnapshot(org.subscription_status, null);
  const stoppedAt = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from('organizations')
    .update({
      subscription_status: 'canceled',
      staff_stopped_at: stoppedAt,
      staff_stopped_status: org.subscription_status,
    })
    .eq('id', org.id)
    // Only from the status read: a change in between is left as it is.
    .eq('subscription_status', org.subscription_status as string);
  if (error) throw new Error(error.message);

  await logChange(org.id, email, 'account_stopped', before, stopSnapshot('canceled', stoppedAt));
  revalidate(org.id);
  return { ok: true };
}

/**
 * Starts a workspace staff stopped again (00625): the status it had before
 * (active, or trialing) comes back, and the stop is cleared. One that runs
 * again already (a plan bought since) only has its stop cleared.
 */
export async function startAccount(orgId: string): Promise<StaffAccountResult> {
  const email = await staffEmail();
  if (!isUuid(orgId)) return refuse('invalid');

  const org = await readOrg(orgId);
  if (!org) return refuse('not_found');
  if (!org.staff_stopped_at) return refuse('not_stopped');

  // As it was, before anything is written.
  const before = stopSnapshot(org.subscription_status, org.staff_stopped_at);
  const running = isSubscriptionActive(org.subscription_status);
  const status = running
    ? org.subscription_status
    : isSubscriptionActive(org.staff_stopped_status)
      ? org.staff_stopped_status
      : 'active';
  const { error } = await supabaseAdmin
    .from('organizations')
    .update({ subscription_status: status, staff_stopped_at: null, staff_stopped_status: null })
    .eq('id', org.id);
  if (error) throw new Error(error.message);

  await logChange(org.id, email, 'account_started', before, stopSnapshot(status, null));
  revalidate(org.id);
  return { ok: true };
}

/**
 * Sets one of a hand-made Enterprise contract's own limits (scale PR 8):
 * brands, prompts, team members or domains per brand, in
 * organizations.plan_overrides over the Enterprise plan's; null removes it,
 * and the plan's applies again. Every other key there is kept. Only on
 * Enterprise without a contract plan: a contract plan's limits are its
 * preset's, and overrides on any other plan are never read. A value is a
 * whole number from 1 to the limit's ceiling (lib/staff-plan-overrides.ts).
 * Nothing already added is removed when a limit goes down; adding more
 * waits until the account is under it. Logged; the same value again
 * changes nothing and logs nothing.
 */
export async function setPlanLimit(
  orgId: string,
  key: OverrideKey,
  value: number | null,
): Promise<StaffAccountResult> {
  const email = await staffEmail();
  if (!isUuid(orgId) || !isOverrideKey(key)) return refuse('invalid');
  if (value !== null && !isValidOverride(key, value)) return refuse('invalid');

  const { data, error: readError } = await supabaseAdmin
    .from('organizations')
    .select('id, plan, contract_plan, plan_overrides')
    .eq('id', orgId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  const org = data as {
    id: string;
    plan: string | null;
    contract_plan: string | null;
    plan_overrides: unknown;
  } | null;
  if (!org) return refuse('not_found');
  if (org.plan !== 'enterprise' || contractPlanOf(org)) return refuse('not_hand_made_enterprise');

  const before = overrideValueOf(org.plan_overrides, key);
  if (before === value) return { ok: true };

  const { error } = await supabaseAdmin
    .from('organizations')
    .update({ plan_overrides: withOverride(org.plan_overrides, key, value) })
    .eq('id', org.id)
    // Only on the plan read: a contract plan assigned in between keeps its preset's.
    .eq('plan', 'enterprise');
  if (error) throw new Error(error.message);

  await logChange(org.id, email, 'plan_limit_changed', { [key]: before }, { [key]: value });
  revalidate(org.id);
  return { ok: true };
}

/**
 * Sets the AI platforms of an Enterprise contract, hand-made (owner, 29 Dec
 * 2026) or an agency contract plan (owner, 31 Dec 2026), in organizations.plan_overrides; null gives back the plan's. New
 * prompts are offered these. A prompt keeps the platforms it has: one taken
 * off here isn't asked from the next run, one added has to be picked for it.
 * Logged as setPlanLimit is.
 */
export async function setPlanPlatforms(
  orgId: string,
  input: string[] | null,
): Promise<StaffAccountResult> {
  const email = await staffEmail();
  const platforms = input === null ? null : parsePlatforms(input);
  if (!isUuid(orgId) || (input !== null && !platforms)) return refuse('invalid');

  const { data, error: readError } = await supabaseAdmin
    .from('organizations')
    .select('id, plan, contract_plan, plan_overrides')
    .eq('id', orgId)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  const org = data as {
    id: string;
    plan: string | null;
    contract_plan: string | null;
    plan_overrides: unknown;
  } | null;
  if (!org) return refuse('not_found');
  if (org.plan !== 'enterprise') return refuse('not_hand_made_enterprise');
  const contract = contractPlanOf(org);

  const before = ownPlatformsOf(org.plan_overrides);
  const next = withPlatforms(
    org.plan_overrides,
    platforms,
    contract ? contractPlanOverrides(contract).maxPlatforms : undefined,
  );
  const kept = overridesOf(org.plan_overrides);
  if (JSON.stringify(next ?? {}) === JSON.stringify(kept)) return { ok: true };

  const { error } = await supabaseAdmin
    .from('organizations')
    .update({ plan_overrides: next })
    .eq('id', org.id)
    .eq('plan', 'enterprise');
  if (error) throw new Error(error.message);

  await logChange(
    org.id,
    email,
    'plan_limit_changed',
    { allowedScrapers: before },
    { allowedScrapers: platforms },
  );
  revalidate(org.id);
  return { ok: true };
}
