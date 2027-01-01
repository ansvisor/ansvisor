import { PLANS, type Feature, type PlanLimits } from '@/config/plans';
import { overridesOf, ownPlatformsOf } from '@/lib/staff-plan-overrides';

/**
 * Agency contract plans (00618; owner, 2026-12-13): Agency 10 and Agency 25,
 * for agencies billed by a subscription set up by hand in Stripe. Ansvisor
 * staff assign one from the staff Accounts page
 * (/dashboard/admin/accounts, lib/actions/staff-accounts.ts).
 *
 * A contract plan is stored as `plan = 'enterprise'`, `plan_overrides` = its
 * preset and `contract_plan` = its id. The plan readers (the web's
 * plan-row.ts and the server's applyPlanOverrides) merge the overrides over
 * Enterprise's limits, most of which are unlimited, so a preset is Growth's
 * complete limits (its features and AGENCY_EXTRA_FEATURES: no SSO, no SIEM
 * stream) with the agency's values on top, and sets every key Enterprise's limits have.
 * Limits are never typed by hand: they come from here. Only the AI platforms
 * can be picked per account (setPlanPlatforms), kept in `plan_overrides` too.
 *
 * Plain module (no 'use server'): the staff actions, the pages and the plan
 * readers all import it.
 */

export const CONTRACT_PLAN_IDS = ['agency_10', 'agency_25'] as const;

export type ContractPlanId = (typeof CONTRACT_PLAN_IDS)[number];

/** Whether a value is a contract plan's id. */
export function isContractPlanId(value: unknown): value is ContractPlanId {
  return typeof value === 'string' && (CONTRACT_PLAN_IDS as readonly string[]).includes(value);
}

/**
 * The contract plan an organization row is on: its contract_plan while its
 * plan is Enterprise, else null. A subscription that ends sets the plan back
 * to Starter and leaves contract_plan as it was, so the column alone isn't
 * the plan.
 */
export function contractPlanOf(
  row: { plan?: unknown; contract_plan?: unknown } | null | undefined,
): ContractPlanId | null {
  return row?.plan === 'enterprise' && isContractPlanId(row.contract_plan)
    ? row.contract_plan
    : null;
}

/**
 * Whether a workspace may send its brands' work to clients: the addresses
 * outside the workspace in Settings › Notifications and on a scheduled job,
 * the Agency Client Reporter, and the Guide's topics on them (owner,
 * 2026-12-30). Agency plans only; self-hosted has no plans, so it may.
 * Addresses saved before stay until someone takes them off.
 */
export function clientSendingOffered({
  isCloud,
  contractPlan,
}: {
  isCloud: boolean;
  contractPlan?: ContractPlanId | null;
}): boolean {
  return !isCloud || contractPlan != null;
}

/** What an agency plan sets over Growth's limits. */
type AgencyValues = Pick<
  PlanLimits,
  | 'maxBrands'
  | 'maxPrompts'
  | 'improveMonthlyBudgetUsd'
  | 'relevanceMonthlyBudgetUsd'
  | 'maxBriefGenerations'
  | 'maxOpportunitiesPerMonth'
  | 'maxSiteAudits'
  | 'maxVolumeAnalyses'
  | 'maxBotEventsPerMonth'
  | 'maxBotRawRecordsPerMonth'
> & {
  /** The contract's monthly price in dollars (the server's applyPlanOverrides reads it). */
  contractMonthlyUsd: number;
};

const AGENCY_VALUES: Record<ContractPlanId, AgencyValues> = {
  agency_10: {
    maxBrands: 10,
    maxPrompts: 1000,
    // 12x Starter's AI usage.
    improveMonthlyBudgetUsd: 60,
    // 0.1% of the contract's price, as each plan's own (Growth's is 0.1% of $249).
    relevanceMonthlyBudgetUsd: 0.89,
    maxBriefGenerations: 125,
    maxOpportunitiesPerMonth: 125,
    maxSiteAudits: 1250,
    maxVolumeAnalyses: 25,
    maxBotEventsPerMonth: 5_000_000,
    maxBotRawRecordsPerMonth: 50_000_000,
    contractMonthlyUsd: 890,
  },
  agency_25: {
    maxBrands: 25,
    maxPrompts: 2250,
    // 30x Starter's AI usage.
    improveMonthlyBudgetUsd: 150,
    relevanceMonthlyBudgetUsd: 1.79,
    maxBriefGenerations: 300,
    maxOpportunitiesPerMonth: 300,
    maxSiteAudits: 3000,
    maxVolumeAnalyses: 60,
    maxBotEventsPerMonth: 12_500_000,
    maxBotRawRecordsPerMonth: 125_000_000,
    contractMonthlyUsd: 1790,
  },
};

/** A year paid up front, in dollars: 20% off twelve months, as the other plans. */
const AGENCY_ANNUAL_USD: Record<ContractPlanId, number> = {
  agency_10: 8544,
  agency_25: 17184,
};

/**
 * What an agency plan has on top of Growth's features: custom roles and teams
 * (00670; owner, 2026-12-23), for an agency's teams per client, sign-out
 * after inactivity (00678, #3486; owner, 2026-12-23) and the activity log with
 * its usage rows (00602, #3891; owner, 2026-12-26). Its stream to a SIEM
 * (log_stream) stays Enterprise's.
 */
export const AGENCY_EXTRA_FEATURES: readonly Feature[] = [
  'custom_roles',
  'idle_sign_out',
  'audit_log',
];

/**
 * Features with the agency plans' extras added, once each. A preset stored
 * before an extra existed lacks it: the plan readers add it when they read
 * the row (plan-row.ts), so no stored preset needs rewriting.
 */
export function withAgencyFeatures(features: readonly Feature[]): Feature[] {
  return [...features, ...AGENCY_EXTRA_FEATURES.filter((f) => !features.includes(f))];
}

/** A preset as plan_overrides stores it. */
export type ContractPlanOverrides = PlanLimits & { contractMonthlyUsd: number };

/**
 * The plan_overrides a contract plan writes: Growth's limits and features
 * (its platforms and Run now a day too), with the agency's values and extra
 * features (AGENCY_EXTRA_FEATURES) on top.
 */
export function contractPlanOverrides(id: ContractPlanId): ContractPlanOverrides {
  const growth = PLANS.growth.limits;
  return {
    ...growth,
    features: withAgencyFeatures(growth.features),
    ...(growth.allowedModels ? { allowedModels: [...growth.allowedModels] } : {}),
    ...AGENCY_VALUES[id],
  };
}

/** The contract's monthly price in dollars. */
export function contractMonthlyUsd(id: ContractPlanId): number {
  return AGENCY_VALUES[id].contractMonthlyUsd;
}

/**
 * What an agency plan costs bought in Billing (agency PR 1, 2026-12-13), in
 * dollars, as config/plans prices the other plans: a month, and a year up
 * front (20% off). Stripe's prices (lib/billing/agency-purchase.ts) charge
 * the same.
 */
export function agencyPricing(id: ContractPlanId): { monthly: number; annual: number } {
  return { monthly: AGENCY_VALUES[id].contractMonthlyUsd, annual: AGENCY_ANNUAL_USD[id] };
}

/**
 * The AI platforms staff picked for an account on a contract plan, as
 * plan_overrides stores them; nothing for any other account, or when the
 * plan's own apply.
 */
function pickedPlatforms(
  row: { plan?: unknown; contract_plan?: unknown; plan_overrides?: unknown } | null | undefined,
): Partial<Pick<PlanLimits, 'allowedScrapers' | 'maxPlatforms'>> {
  if (!contractPlanOf(row) || !ownPlatformsOf(row?.plan_overrides)?.length) return {};
  const { allowedScrapers, maxPlatforms } = overridesOf(row?.plan_overrides) as Partial<PlanLimits>;
  return { allowedScrapers, ...(typeof maxPlatforms === 'number' ? { maxPlatforms } : {}) };
}

/**
 * The organization columns a contract plan writes, whoever opens it: staff
 * assigning it, or Stripe confirming the payment of one bought in Billing.
 * A free trial without a card's smaller limits end with it (00582).
 *
 * `row` is the account as it was: every paid invoice writes these columns
 * again, and the platforms staff picked for it must outlive that, and a move
 * between the contract plans.
 */
export function contractPlanColumns(
  id: ContractPlanId,
  row: { plan?: unknown; contract_plan?: unknown; plan_overrides?: unknown } | null,
) {
  return {
    plan: 'enterprise' as const,
    plan_overrides: { ...contractPlanOverrides(id), ...pickedPlatforms(row) },
    contract_plan: id,
    trial_without_card: false,
  };
}

/**
 * The Stripe subscription metadata naming a contract plan, so the webhook
 * knows it: plan Enterprise with the preset (staff's assignment writes the
 * same).
 */
export function contractPlanMetadata(id: ContractPlanId) {
  return { plan_id: 'enterprise', contract_plan: id };
}

/** The contract plan a Stripe subscription's metadata names, or null. */
export function contractPlanOfMetadata(
  metadata: Record<string, string> | null | undefined,
): ContractPlanId | null {
  return metadata?.plan_id === 'enterprise' && isContractPlanId(metadata.contract_plan)
    ? metadata.contract_plan
    : null;
}

/**
 * What a plan write clears with it (00618): an organization on an agency
 * contract plan moved to any plan but Enterprise (its subscription ended,
 * or Stripe names another plan) leaves the contract plan, its preset in
 * plan_overrides included. Nothing for one without a contract plan: a
 * hand-made Enterprise contract's overrides are never touched.
 */
export function endedContractPlanColumns(
  planId: string,
  row: { contract_plan?: unknown } | null | undefined,
): { contract_plan: null; plan_overrides: null } | Record<string, never> {
  return planId !== 'enterprise' && row?.contract_plan != null
    ? { contract_plan: null, plan_overrides: null }
    : {};
}
