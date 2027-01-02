import { MONTHLY_SIMULATED_PROMPTS as MONTHLY } from './simulation-allowance.js';

/**
 * Whether a workspace may use Customer Simulation, and how many prompts it may
 * simulate (owner, 2026-12-31):
 *
 *  - An Enterprise row made by hand (no contract plan) has a few prompts to
 *    `try` it, once, until staff say which it is. A customer who pays by
 *    invoice and an account used for free look the same there, so nothing is
 *    worked out from what is missing: neither may have a Stripe customer.
 *    Paying: staff's number a month. Free: 14 days from when staff turned it
 *    on, with a number for all of them, which doesn't start again. Closed:
 *    staff's number is 0. One that paid for a deal has the deal's number a
 *    month instead, or is closed with 0, until staff set their own. One on
 *    the trial rights staff gave it has their number, for the whole trial,
 *    in place of the few to try it; 0 closes it.
 *  - A sign-up trial: a number for the whole trial, not the plan's a month.
 *  - Any other plan: its number a month, or staff's own.
 *
 * Pure, and nothing here is read: web/src/lib/simulation/access.ts is its
 * copy, held to it by a test.
 */

/**
 * Early access (owner, 2027-01-02): on the cloud everyone sees the area with an
 * example, and only a workspace staff gave prompts to may use it, by their own
 * number, a deal's or the trial rights they set. False opens it to every plan.
 */
export const EARLY_ACCESS = true;

export const FREE_DAYS = 14;
/** What a free account or a trial may simulate in all; staff can change it. */
export const ONCE_PROMPTS = 10;
/** What an account made by hand may simulate in all while staff said nothing of it. */
export const TRY_PROMPTS = 5;
/** What the trial rights staff give such an account hold, where they say no number. */
export const TRIAL_PROMPTS = 20;
const DAY_MS = 86_400_000;
/** Since ever: a trial's prompts, or those to try it, are all it ever simulated. */
const EVER = '1970-01-01T00:00:00.000Z';

/** What the plan gives. An agency contract is an Enterprise row that names its plan. */
export function planPrompts(org) {
  if (org?.plan === 'enterprise') return MONTHLY[org.contract_plan] ?? MONTHLY.enterprise;
  return MONTHLY[org?.plan] ?? MONTHLY.starter;
}

export const madeByHand = (org) => org?.plan === 'enterprise' && !org.contract_plan;

/** Where plan_overrides keeps the number a paid deal brought (web/src/lib/billing/offer-purchase.ts). */
export const DEAL_KEY = 'simulatedPrompts';

/** What the deal an account bought may simulate a month, 0 for nothing; null without such a number. */
export function dealPrompts(org) {
  const number = org?.plan_overrides?.[DEAL_KEY];
  return madeByHand(org) && Number.isInteger(number) && number >= 0 ? number : null;
}

/**
 * The prompts of the trial staff gave an account made by hand, and since when
 * they count (plan_overrides.trial, lib/account-trial.js); null without one.
 */
export function trialPrompts(org) {
  const trial = madeByHand(org) ? org.plan_overrides?.trial : null;
  const from = Date.parse(trial?.since);
  if (!Number.isFinite(from)) return null;
  const number = trial.simulatedPrompts;
  return {
    limit: Number.isInteger(number) && number >= 0 ? number : TRIAL_PROMPTS,
    since: new Date(from).toISOString(),
  };
}

/** Whether staff gave it prompts of their own accord: what early access asks for. */
const given = (org, own) =>
  (own ? own.monthly_prompts : (dealPrompts(org) ?? trialPrompts(org)?.limit ?? 0)) > 0;

/**
 * @param {{ plan?: string | null, contract_plan?: string | null,
 *   subscription_status?: string | null, trial_without_card?: boolean | null,
 *   plan_overrides?: unknown } | null} org
 * @param {{ monthly_prompts: number, free_from?: string | null } | null} own staff's row
 * @returns {{ kind: 'early' | 'closed' | 'try' | 'free' | 'trial' | 'plan', open: boolean, limit: number,
 *   since: string | null, endsAt: string | null }} `since` null counts the plan's month
 */
export function simulationAccess(org, own, now = Date.now(), early = EARLY_ACCESS) {
  if (early && !given(org, own))
    return { kind: 'early', open: false, limit: 0, since: null, endsAt: null };
  if (madeByHand(org)) {
    const number = own ? own.monthly_prompts : dealPrompts(org);
    if (number === null) {
      const trial = trialPrompts(org) ?? { limit: TRY_PROMPTS, since: EVER };
      if (trial.limit) return { kind: 'try', open: true, ...trial, endsAt: null };
    }
    if (own?.free_from) {
      const from = Date.parse(own.free_from);
      const end = from + FREE_DAYS * DAY_MS;
      return {
        kind: 'free',
        open: now < end,
        limit: own.monthly_prompts,
        since: new Date(from).toISOString(),
        endsAt: new Date(end).toISOString(),
      };
    }
    if (!number) return { kind: 'closed', open: false, limit: 0, since: null, endsAt: null };
    return { kind: 'plan', open: true, limit: number, since: null, endsAt: null };
  }
  // Free days given while it was made by hand say nothing on a plan.
  const set = own && !own.free_from ? own.monthly_prompts : null;
  // As the plan guard tells one (applyTrialAiBudget); an agency contract's is a deal's.
  const trial =
    org?.plan !== 'enterprise' &&
    (org?.subscription_status === 'trialing' || org?.trial_without_card === true);
  return {
    kind: trial ? 'trial' : 'plan',
    open: true,
    limit: set ?? (trial ? ONCE_PROMPTS : planPrompts(org)),
    since: trial ? EVER : null,
    endsAt: null,
  };
}
