import { PLANS, type PlanId } from '@/config/plans';

/**
 * The list sizes Find New Prompts offers (owner, 2026-12-22), as the
 * server's SUGGESTION_COUNTS: each 25 is one AI write, so 100 costs what a
 * list without a count did.
 */
export const SUGGESTION_COUNTS = [25, 50, 100] as const;
export type SuggestionCount = (typeof SUGGESTION_COUNTS)[number];

/**
 * The most one list holds on this plan, as the server's suggestionTarget:
 * 100, or 50 on a plan that tracks up to 50 prompts, but 100 in a trial.
 */
export function suggestionListMax(plan: {
  planId: PlanId;
  trialEndsAt: string | null;
  noCardTrial: boolean;
}): SuggestionCount {
  if (plan.trialEndsAt || plan.noCardTrial) return 100;
  const max = PLANS[plan.planId]?.limits.maxPrompts;
  return typeof max === 'number' && max > 0 && max <= 50 ? 50 : 100;
}
