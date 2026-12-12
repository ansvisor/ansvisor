import { FUNNEL_STAGES } from './suggestion-funnel-stage.js';

/**
 * Content › Opportunities by funnel stage (owner, 2026-12-12): an
 * opportunity's stage is its question's, read from the intent the generator
 * keeps in its source data (source_data.intent), grouped as the web groups a
 * prompt's (STAGE_INTENTS in web lib/funnel-stages.ts). One without an intent,
 * or with one no stage holds, has none: one sent from a task, or an older one.
 */

/** The intents of each stage, as prompt_volumes names them. */
export const STAGE_INTENTS = {
  learn: ['how-to', 'what-is', 'problem-solving'],
  compare: ['comparison', 'vs-review'],
  choose: ['best-top', 'recommendation'],
};

/** What the list filters and counts by: a stage, or `none`. */
export const OPPORTUNITY_STAGES = [...FUNNEL_STAGES, 'none'];

const STAGED_INTENTS = Object.values(STAGE_INTENTS).flat();

/** A list stage from untrusted text; null for anything else. */
export function opportunityStageOf(value) {
  return OPPORTUNITY_STAGES.includes(value) ? value : null;
}

/** A query on content_opportunities kept to one list stage. */
export function withOpportunityStage(query, stage) {
  if (stage === 'none') {
    // NOT IN leaves out a missing intent, so that is asked for apart.
    return query.or(
      `source_data->>intent.is.null,source_data->>intent.not.in.(${STAGED_INTENTS.join(',')})`,
    );
  }
  return query.in('source_data->>intent', STAGE_INTENTS[stage]);
}
