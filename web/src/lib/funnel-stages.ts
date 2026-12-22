/**
 * The funnel stages a prompt falls into by its intent: Learn (how-to,
 * what-is and problem-solving questions), Compare (comparisons and X vs Y)
 * and Choose (best-of and recommendation questions). One grouping for the
 * playbook recommendation (lib/playbooks/recommend.ts) and the Overview's
 * "Share of funnel" card (lib/insights-funnel.ts).
 */

/** The intents prompt_volumes keeps (server/src/lib/intent-extraction.js). */
export type PromptIntent =
  | 'comparison'
  | 'vs-review'
  | 'best-top'
  | 'recommendation'
  | 'how-to'
  | 'what-is'
  | 'problem-solving';

/** The stages, from the first question to the purchase. */
export const FUNNEL_STAGES = ['learn', 'compare', 'choose'] as const;
export type FunnelStage = (typeof FUNNEL_STAGES)[number];

/** The intents of each stage. */
export const STAGE_INTENTS = {
  learn: ['how-to', 'what-is', 'problem-solving'],
  compare: ['comparison', 'vs-review'],
  choose: ['best-top', 'recommendation'],
} as const satisfies Record<FunnelStage, readonly PromptIntent[]>;

/**
 * What a person may ask new prompt suggestions for (owner, 2026-12-11):
 * one stage, or "balanced", a third of each. The API takes the same
 * (server/src/lib/suggestion-funnel-stage.js); without one, as before.
 */
export const SUGGESTION_STAGES = [...FUNNEL_STAGES, 'balanced'] as const;
export type SuggestionStage = (typeof SUGGESTION_STAGES)[number];

/** A stage from untrusted text (a URL param, a cache key); undefined for anything else. */
export function parseFunnelStage(value: string | null | undefined): FunnelStage | undefined {
  return FUNNEL_STAGES.find((stage) => stage === value);
}

/**
 * The p_intents a read sends for a stage filter: the stage's intents, or
 * undefined for no stage, so the read runs as it did before the filter.
 */
export function stageIntents(stage: FunnelStage | null | undefined): string[] | undefined {
  return stage ? [...STAGE_INTENTS[stage]] : undefined;
}

/** A prompt's stage by its intent; null for no intent, or one no stage holds. */
export function stageOfIntent(intent: string | null | undefined): FunnelStage | null {
  if (!intent) return null;
  return (
    FUNNEL_STAGES.find((stage) => (STAGE_INTENTS[stage] as readonly string[]).includes(intent)) ??
    null
  );
}
