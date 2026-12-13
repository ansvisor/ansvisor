import { PLANS, type PlanLimits } from '@/config/plans';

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
 * complete limits (its features too: no SSO, no Activity log) with the
 * agency's values on top, and sets every key Enterprise's limits have.
 * Limits are never typed by hand: they come from here.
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

/** A preset as plan_overrides stores it. */
export type ContractPlanOverrides = PlanLimits & { contractMonthlyUsd: number };

/**
 * The plan_overrides a contract plan writes: Growth's limits and features
 * (its platforms and Run now a day too), with the agency's values on top.
 */
export function contractPlanOverrides(id: ContractPlanId): ContractPlanOverrides {
  const growth = PLANS.growth.limits;
  return {
    ...growth,
    features: [...growth.features],
    ...(growth.allowedModels ? { allowedModels: [...growth.allowedModels] } : {}),
    ...AGENCY_VALUES[id],
  };
}

/** The contract's monthly price in dollars. */
export function contractMonthlyUsd(id: ContractPlanId): number {
  return AGENCY_VALUES[id].contractMonthlyUsd;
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
