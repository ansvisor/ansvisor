import { FUNNEL_STAGES, stageDefinition } from './suggestion-funnel-stage.js';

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

/** The stage an intent falls into; null for one no stage holds. */
export function stageOfIntent(intent) {
  return FUNNEL_STAGES.find((stage) => STAGE_INTENTS[stage].includes(intent)) ?? null;
}

/**
 * "+ New" at one stage (owner, 2026-12-13): the model is told the stage of
 * the needs it writes for, so the page fits where its reader is. Only needs
 * of that stage are picked (the generator's focus), so this shapes the
 * angle, never the need; '' without a stage.
 */
export function opportunityStageInstruction(stage) {
  if (!stage) return '';
  return `The user asked for opportunities at one stage of the buyer's funnel: ${stageDefinition(stage)}. Every cluster below is at that stage; write each opportunity for a reader at it.`;
}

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
