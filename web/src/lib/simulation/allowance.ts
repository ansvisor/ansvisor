import type { PlanId } from '@/config/plans';
import type { ContractPlanId } from '@/lib/agency-plans';

/**
 * The prompts a workspace may simulate a month (00823), as the API counts
 * them (server/src/lib/simulation/allowance.js). A prompt simulated once is
 * one, on however many platforms, and its brands share the number.
 */

/** A copy of the server's config/simulation-allowance.js, for the staff's page. */
export const MONTHLY_SIMULATED_PROMPTS = {
  starter: 20,
  growth: 100,
  enterprise: 0,
  agency_10: 250,
  agency_25: 500,
} as const;

/** What the plan gives, before staff's own number. */
export function planPrompts(plan: PlanId, contract: ContractPlanId | null): number {
  if (plan === 'enterprise') return MONTHLY_SIMULATED_PROMPTS[contract ?? 'enterprise'];
  return MONTHLY_SIMULATED_PROMPTS[plan === 'growth' ? 'growth' : 'starter'];
}

export interface SimulationAllowance {
  limit: number;
  used: number;
  left: number;
  /** When the count starts again. */
  resetsAt: string;
}

/**
 * What keeps a start of `count` prompts back: the workspace has none a month,
 * this month's are used, or fewer are left. Null when they fit, or there is
 * no allowance.
 */
export function shortOf(
  allowance: SimulationAllowance | null | undefined,
  count: number,
): 'none' | 'used' | 'over' | null {
  if (!allowance || count <= allowance.left) return null;
  if (!allowance.limit) return 'none';
  return allowance.left ? 'over' : 'used';
}
