import { PLANS, type PlanId } from '@/config/plans';

/**
 * The list sizes Find New Prompts offers (owner, 2026-12-22), as the
 * server's SUGGESTION_COUNTS: each 25 is one AI write, so 100 costs what a
 * list without a count did. 250 (owner, 2026-12-23) only where
 * suggestionCountMax allows it.
 */
export const SUGGESTION_COUNTS = [25, 50, 100, 250] as const;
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

/** The plans that track this many prompts or more (or have no limit) may pick 250, as the server's LARGE_LIST_MIN_PROMPTS. */
const LARGE_LIST_MIN_PROMPTS = 1000;

/**
 * The most a list may hold when picked by hand, as the server's
 * suggestionCountMax: 250 on a plan that tracks 1,000 prompts or more (or
 * has no limit), outside a trial; else suggestionListMax.
 */
export function suggestionCountMax(plan: {
  planId: PlanId;
  trialEndsAt: string | null;
  noCardTrial: boolean;
}): SuggestionCount {
  if (plan.trialEndsAt || plan.noCardTrial) return suggestionListMax(plan);
  const max = PLANS[plan.planId]?.limits.maxPrompts;
  if (typeof max === 'number' && (max < 0 || max >= LARGE_LIST_MIN_PROMPTS)) return 250;
  return suggestionListMax(plan);
}

/**
 * The most Generate by topic writes a time, all its topics together, as the
 * server's topicTotalMax: 50 in a trial (owner, 2026-12-28), else
 * suggestionCountMax.
 */
export function topicTotalMax(plan: Parameters<typeof suggestionCountMax>[0]): SuggestionCount {
  return plan.trialEndsAt || plan.noCardTrial ? 50 : suggestionCountMax(plan);
}
