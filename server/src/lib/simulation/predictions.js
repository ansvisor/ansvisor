import {
  COEFFICIENTS,
  ENGINE_VERSION,
  brandShares,
  outcomeShares,
  shareRange,
  simulate,
} from './engine.js';
import { summaryOf } from './summary.js';

/**
 * A run's results as they are kept (simulation_predictions, 00813): written
 * once, with all they were worked out from, so that a later look at what
 * customers really did can tell whether they were right.
 */

/** The same customers in every run: two runs differ by the answers alone. */
export const SEED = 1;

/** A prompt's funnel stage (prompts.funnel_stage) as the engine names it. */
export const STAGES = { learn: 'tofu', compare: 'mofu', choose: 'bofu' };

const rounded = (shares) =>
  Object.fromEntries(Object.entries(shares).map(([id, n]) => [id, Math.round(n * 100) / 100]));

/**
 * The rule the simulation has to beat: the most mentioned wins. Where one
 * brand is chosen (BOFU), each brand's part of all mentions; where several
 * are kept, the percent of the answers that name it.
 *
 * @param {object[][]} answers - each answer's brand readings
 */
export function mentionBaseline(answers, stage) {
  const named = {};
  for (const answer of answers) {
    for (const id of new Set(answer.map((b) => b.id))) named[id] = (named[id] ?? 0) + 1;
  }
  const all =
    stage === 'bofu' ? Object.values(named).reduce((sum, n) => sum + n, 0) : answers.length;
  return rounded(Object.fromEntries(Object.entries(named).map(([id, n]) => [id, (100 * n) / all])));
}

/** One price for each brand the answers give one for: the mean of them. */
export function brandPrices(answers) {
  const prices = new Map();
  for (const { id, price } of answers.flat()) {
    if (price > 0) prices.set(id, [...(prices.get(id) ?? []), price]);
  }
  return [...prices.values()].map((list) => list.reduce((sum, n) => sum + n, 0) / list.length);
}

/**
 * The row of one prompt in one country on one platform.
 *
 * @param {object} input
 * @param {{ id: string, brand_id: string }} input.run
 * @param {{ id: string, text: string, topic_id: string | null }} input.prompt
 * @param {string} [input.region] - '' for a prompt tracked in no country
 * @param {string} input.platform
 * @param {'tofu' | 'mofu' | 'bofu'} input.stage
 * @param {Array<{ resultId: string, answeredAt: string, brands: object[], pages?: string[] }>} input.answers
 * @param {{ needs: object[], personas: object[], choice: string }} input.audience
 * @param {number} input.customers
 * @param {Map<string, object>} [input.opened] - the own pages, as keepPageFacts() found them
 */
export function predictionRow(
  { run, prompt, region = '', platform, stage, answers, audience, customers, opened },
  coefficients = COEFFICIENTS,
) {
  const read = answers.map((a) => a.brands);
  const input = {
    answers: read,
    needs: audience.needs,
    personas: audience.personas,
    customers,
    seed: SEED,
  };
  const decisions = simulate(input, coefficients);
  const range = shareRange(input, stage, run.brand_id, coefficients);
  return {
    brand_id: run.brand_id,
    run_id: run.id,
    prompt_id: prompt.id,
    prompt_text: prompt.text,
    topic_id: prompt.topic_id,
    region,
    platform,
    stage,
    shares: rounded(brandShares(decisions, stage, coefficients)),
    outcomes: rounded(outcomeShares(decisions)),
    range_low: range?.low ?? null,
    range_high: range?.high ?? null,
    baseline: mentionBaseline(read, stage),
    answers,
    audience,
    customers,
    engine_version: ENGINE_VERSION,
    coefficients,
    seed: SEED,
    summary: summaryOf(
      { input, answers, decisions, stage, ownId: run.brand_id, opened },
      coefficients,
    ),
  };
}
