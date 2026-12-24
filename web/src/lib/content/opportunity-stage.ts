import { FUNNEL_STAGES, stageOfIntent, type FunnelStage } from '@/lib/funnel-stages';
import type { ContentOpportunity } from '@/types';

/**
 * Content › Opportunities by funnel stage (owner, 12 Dec 2026): an
 * opportunity's stage is its question's, read from the intent the generator
 * keeps in its source data, grouped as a prompt's is (stageOfIntent). One
 * without an intent, such as one sent from a task, has none.
 */

/** What the list filters and counts by: a stage, or `none`. The API takes the same. */
export const OPPORTUNITY_STAGES = [...FUNNEL_STAGES, 'none'] as const;
export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];

/** How many the list holds at each stage, under its other filters. */
export type OpportunityStageCounts = Record<OpportunityStage, number>;

/** An opportunity's stage; null when its question's intent puts it in none. */
export function opportunityStage(
  opportunity: Pick<ContentOpportunity, 'sourceData'>,
): FunnelStage | null {
  return stageOfIntent(opportunity.sourceData?.intent);
}

/**
 * The stage row's chips: the three stages always, No stage only while some
 * have none or it is the one picked, so it can still be cleared.
 */
export function stageChips(
  counts: OpportunityStageCounts,
  picked: OpportunityStage | 'all',
): { stage: OpportunityStage; count: number }[] {
  return OPPORTUNITY_STAGES.filter(
    (stage) => stage !== 'none' || counts.none > 0 || picked === 'none',
  ).map((stage) => ({ stage, count: counts[stage] ?? 0 }));
}
