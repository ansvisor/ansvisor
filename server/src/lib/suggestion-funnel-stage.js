import { z } from 'zod';

/**
 * Prompt suggestions by funnel stage (owner, 2026-12-11): asking for new
 * prompt suggestions ("New prompts" on Prompt Suggestions) or for a topic's
 * prompts ("By topic"), a person may pick a stage of the buyer's funnel,
 * the same three the Visibility page filters by (web lib/funnel-stages.ts),
 * or "balanced", a third of each. Without one, nothing changes: the
 * prompts are written exactly as before. The data a refresh reads (Search
 * Console, Analytics, the catalog) is the same; the stage only shapes how
 * the questions are asked.
 */

/** The stages, from the first question to the purchase (web FUNNEL_STAGES). */
export const FUNNEL_STAGES = ['learn', 'compare', 'choose'];

/** What a person may pick: one stage, or a third of each. */
export const SUGGESTION_STAGES = [...FUNNEL_STAGES, 'balanced'];

/** A request's stage: one of SUGGESTION_STAGES. */
export const suggestionStageSchema = z.enum(SUGGESTION_STAGES);

/** Each stage as the model is told it: its intents, as prompt_volumes names them. */
const STAGE_DEFINITIONS = {
  learn:
    'LEARN (top of the funnel): how-to, what-is and problem-solving questions from someone learning about the subject, not choosing a product or a provider yet',
  compare:
    'COMPARE (middle of the funnel): comparisons, "X vs Y" and alternatives questions from someone weighing options against each other',
  choose:
    'CHOOSE (bottom of the funnel): best-of and recommendation questions from someone about to pick or buy, asking which one to choose',
};

/**
 * The angles of a stage, one for each part of a refresh (PART_FOCUS in
 * prompt-suggestion-refresh.js): the parts run side by side, so each leans
 * to its own angle within the stage and they don't write the same prompts.
 */
const STAGE_FOCUS = {
  learn: [
    'how-to questions: how to do, choose, use or look after something',
    'what-is and explainer questions: what something is, how it works, what to know first',
    'problem-solving questions: a problem, a symptom or a mistake, and how to fix or avoid it',
    'getting-started questions: where to begin, what is needed, how long or how much it takes',
  ],
  compare: [
    'one option against another: "X vs Y", which is better for a use',
    'alternatives to a known choice, and what else is like it',
    'differences between types, materials, plans or methods',
    'pros and cons of options side by side',
  ],
  choose: [
    'best-of questions for a use, a need or a kind of person',
    'recommendations: which one to pick or buy',
    'best-of questions within a budget, a price or a value for money',
    'the best option right now, and which one to trust',
  ],
};

/** How the model is told a stage (STAGE_DEFINITIONS). */
export function stageDefinition(stage) {
  return STAGE_DEFINITIONS[stage];
}

/** A stage from untrusted text; null for anything else. */
export function funnelStageOf(value) {
  return FUNNEL_STAGES.includes(value) ? value : null;
}

/**
 * How `count` prompts split over the stages for "balanced": a third each,
 * the rest to the later stages (10: 3 learn, 3 compare, 4 choose).
 */
export function balancedSplit(count) {
  const base = Math.floor(count / 3);
  const rest = count - base * 3;
  return {
    learn: base,
    compare: base + (rest >= 2 ? 1 : 0),
    choose: base + (rest >= 1 ? 1 : 0),
  };
}

/**
 * The system prompt's rule for a stage, in place of the rule that mixes
 * every intent; '' without a stage. It comes before the rules about the
 * brand's own data, which then keep their subject and change their phrasing.
 */
export function stageRule(stage) {
  if (!stage) return '';
  const override =
    "This comes first: where a rule below names kinds of questions or asks to derive suggestions from the brand's data, keep that rule's subject and source, and phrase the question for the funnel stage.";
  if (stage === 'balanced') {
    return `- FUNNEL STAGES: write about a third of the prompts for each stage of the buyer's funnel, and set each one's stage:
  - learn = ${STAGE_DEFINITIONS.learn}
  - compare = ${STAGE_DEFINITIONS.compare}
  - choose = ${STAGE_DEFINITIONS.choose}
  ${override}`;
  }
  return `- FUNNEL STAGE: every prompt must be a ${STAGE_DEFINITIONS[stage]}. Mix the kinds within this stage only. ${override}`;
}

/**
 * The system prompt's line for part `part` of `parts` of a refresh at a
 * stage, in place of PART_FOCUS's: the angle it leans to within the stage
 * (STAGE_FOCUS), or within each stage for "balanced".
 */
export function stagePartLine(stage, part, parts) {
  const lead = `- This is part ${part + 1} of ${parts} of one list, written side by side.`;
  const angle = (s) => STAGE_FOCUS[s][part % STAGE_FOCUS[s].length];
  if (stage === 'balanced') {
    const angles = FUNNEL_STAGES.map((s) => `${s}: ${angle(s)}`).join('; ');
    return `${lead} Within each stage, most of this part's prompts take one angle (${angles}); the other parts take the other angles.`;
  }
  return `${lead} Most of this part's prompts are ${angle(stage)}; the other parts take the stage's other angles.`;
}

/**
 * /prompts/from-topics' rule for a stage; '' without one. "Balanced" asks
 * for each topic's prompts in stage order (balancedSplit), so each prompt's
 * stage is its position. `split` is another share than balancedSplit's
 * (topic-prompts-total.js); a stage it gives none isn't named.
 */
export function topicStageRule(stage, count, split = balancedSplit(count)) {
  if (!stage) return '';
  if (stage !== 'balanced') {
    return `- FUNNEL STAGE: every prompt must be a ${STAGE_DEFINITIONS[stage]}.`;
  }
  const asked = FUNNEL_STAGES.filter((s) => split[s] > 0);
  const order = asked
    .map((s, i) => `${i === 0 ? 'first' : 'then'} ${split[s]} for ${s.toUpperCase()}`)
    .join(', ');
  return `- FUNNEL STAGES: write each topic's ${count} prompts in this order: ${order}.
${asked.map((s) => `  - ${s.toUpperCase()} = ${STAGE_DEFINITIONS[s]}`).join('\n')}`;
}

/** The stage of each of a topic's `count` prompts, by position, for the stage asked. */
export function topicPromptStages(stage, count, split = balancedSplit(count)) {
  if (stage !== 'balanced') return Array.from({ length: count }, () => stage);
  return FUNNEL_STAGES.flatMap((s) => Array.from({ length: split[s] }, () => s));
}

/**
 * What /prompts/from-topics tells the model about a topic's tracked prompts
 * at a stage, in place of NEW_ANGLES_RULE's list of every kind.
 */
export const STAGE_NEW_ANGLES_RULE = `- Some topics already have tracked prompts, listed under them below. Write NEW prompts for the funnel stage asked, from angles they don't cover yet. Never repeat or rephrase a listed prompt.`;
