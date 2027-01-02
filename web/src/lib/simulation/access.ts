import { MONTHLY_SIMULATED_PROMPTS as MONTHLY } from './allowance';

/**
 * Whether a workspace may use Customer Simulation, and how many prompts it may
 * simulate: a copy of the server's config/simulation-access.js, which says
 * why, for what the web app reads itself and for the staff's page.
 */

/** Early access: on the cloud it opens only for a workspace staff gave prompts to. */
export const EARLY_ACCESS: boolean = true;

export const FREE_DAYS = 14;
/** What a free account or a trial may simulate in all; staff can change it. */
export const ONCE_PROMPTS = 10;
/** What an account made by hand may simulate in all while staff said nothing of it. */
export const TRY_PROMPTS = 5;
/** What the trial rights staff give such an account hold, where they say no number. */
export const TRIAL_PROMPTS = 20;
const DAY_MS = 86_400_000;
const EVER = '1970-01-01T00:00:00.000Z';

export interface AccessOrg {
  plan: string | null;
  contract_plan: string | null;
  subscription_status: string | null;
  trial_without_card: boolean | null;
  plan_overrides: unknown;
}
/** Staff's row (simulation_allowances); null until they set one. */
export interface AccessRow {
  monthly_prompts: number;
  /** When they opened it for free; null for a number a month. */
  free_from: string | null;
}
export interface SimulationAccess {
  kind: 'early' | 'closed' | 'try' | 'free' | 'trial' | 'plan';
  open: boolean;
  limit: number;
  /** Since when a number for once counts; null for the plan's month. */
  since: string | null;
  endsAt: string | null;
}

const monthly = (key: string | null) =>
  key && key in MONTHLY ? MONTHLY[key as keyof typeof MONTHLY] : null;

/** What the plan gives, before staff's own number. */
export function planPrompts({ plan, contract_plan }: Pick<AccessOrg, 'plan' | 'contract_plan'>) {
  if (plan === 'enterprise') return monthly(contract_plan) ?? MONTHLY.enterprise;
  return monthly(plan) ?? MONTHLY.starter;
}

/** An Enterprise account without a contract plan: staff say whether it pays. */
export const madeByHand = ({ plan, contract_plan }: Pick<AccessOrg, 'plan' | 'contract_plan'>) =>
  plan === 'enterprise' && !contract_plan;

/** Where plan_overrides keeps the number a paid deal brought (lib/billing/offer-purchase.ts). */
export const DEAL_KEY = 'simulatedPrompts';

/** What the deal an account bought may simulate a month, 0 for nothing; null without such a number. */
export function dealPrompts(org: Pick<AccessOrg, 'plan' | 'contract_plan' | 'plan_overrides'>) {
  const number = (org.plan_overrides as Record<string, unknown> | null | undefined)?.[DEAL_KEY];
  return madeByHand(org) && Number.isInteger(number) && (number as number) >= 0
    ? (number as number)
    : null;
}

/**
 * The prompts of the trial staff gave an account made by hand, and since when
 * they count (plan_overrides.trial, lib/account-trial.ts); null without one.
 */
export function trialPrompts(org: Pick<AccessOrg, 'plan' | 'contract_plan' | 'plan_overrides'>) {
  const trial = madeByHand(org)
    ? (org.plan_overrides as { trial?: { since?: string; simulatedPrompts?: unknown } } | null)
        ?.trial
    : null;
  const from = Date.parse(trial?.since ?? '');
  if (!Number.isFinite(from)) return null;
  const number = trial?.simulatedPrompts;
  return {
    limit: Number.isInteger(number) && (number as number) >= 0 ? (number as number) : TRIAL_PROMPTS,
    since: new Date(from).toISOString(),
  };
}

/** Whether staff gave it prompts of their own accord: what early access asks for. */
const given = (org: AccessOrg, own: AccessRow | null) =>
  (own ? own.monthly_prompts : (dealPrompts(org) ?? trialPrompts(org)?.limit ?? 0)) > 0;

export function simulationAccess(
  org: AccessOrg,
  own: AccessRow | null,
  now = Date.now(),
  early: boolean = EARLY_ACCESS,
): SimulationAccess {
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
  const set = own && !own.free_from ? own.monthly_prompts : null;
  const trial =
    org.plan !== 'enterprise' &&
    (org.subscription_status === 'trialing' || org.trial_without_card === true);
  return {
    kind: trial ? 'trial' : 'plan',
    open: true,
    limit: set ?? (trial ? ONCE_PROMPTS : planPrompts(org)),
    since: trial ? EVER : null,
    endsAt: null,
  };
}

/** Why a workspace may not use it: closed by staff, or its free days ended. */
export type ClosedCode = 'not_open' | 'free_ended';
export const isClosed = (code: unknown): code is ClosedCode =>
  code === 'not_open' || code === 'free_ended';

/** Why it starts and saves nothing: closed, or its prompts to try it are used, which leaves its results open. */
export type StoppedCode = ClosedCode | 'used_up';
export const isStopped = (code: unknown): code is StoppedCode =>
  code === 'used_up' || isClosed(code);

/** A set-up refused because the workspace's plan ended or none was chosen yet: trying again won't help. */
export const needsPlan = (failure: string | null | undefined) =>
  failure === 'plan' || failure === 'subscription';
