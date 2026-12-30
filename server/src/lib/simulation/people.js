import { inPlay, keptBrands } from './engine.js';
import { reasonOf } from './explain.js';
import { levelsOf } from './personas.js';

/**
 * Each customer of a prediction, step by step: the answer it read, how it
 * ranked the brands, what it decided and what it does next. In words and in
 * order only: the engine's points and coefficients are never sent.
 */

/** An invented amount, so not one to the cent: two digits that count. */
const roughly = (n) => Number(n.toPrecision(2));

/** What someone who chose nobody yet asks the AI: the most important need it left out. */
function askedAbout({ customer, scores, brandId }) {
  const { needs } = scores.find((s) => s.brandId === brandId);
  return Object.keys(needs)
    .filter((id) => needs[id].unknown)
    .sort((a, b) => customer.priorities[b] - customer.priorities[a])[0];
}

/** Only a purchase has a next step; a shortlist or a memory ends there. */
function nextStep(decision, stage) {
  if (stage !== 'bofu') return null;
  if (decision.via) return { kind: decision.via };
  return decision.outcome === 'asked' ? { kind: 'ask', needId: askedAbout(decision) } : null;
}

/**
 * @param {object} row - a simulation_predictions row
 * @param {string} ownId
 * @param {object[]} decisions - simulate()'s, of this row
 * @param {(id: string) => string} nameOf
 */
export function peopleOf(row, ownId, decisions, nameOf) {
  const { needs, personas } = row.audience;
  const { stage, coefficients } = row;
  return {
    personas: personas.map((p) => ({
      name: p.name,
      description: p.description ?? '',
      ...levelsOf(p),
      must: p.mustHave ?? null,
      // The most important first; what doesn't matter to them is left out.
      matters: needs
        .map(({ id }) => id)
        .filter((id) => p.priorities[id] > 0)
        .sort((a, b) => p.priorities[b] - p.priorities[a]),
    })),
    answers: row.answers.map((a) => ({
      id: a.resultId,
      answeredAt: a.answeredAt,
      brands: [...a.brands]
        .sort((x, y) => x.from - y.from)
        .map((b) => ({
          id: b.id,
          name: nameOf(b.id),
          own: b.id === ownId,
          tell: b.tell,
          price: b.price > 0 ? b.price : null,
          needs: Object.fromEntries(needs.map(({ id }) => [id, b.facts?.[id] ?? null])),
        })),
    })),
    customers: decisions.map((decision) => {
      const { customer, scores } = decision;
      const kept = keptBrands(decision, stage, coefficients);
      return {
        persona: personas.findIndex((p) => p.id === customer.personaId),
        answer: decision.answerIndex,
        budget: customer.budget === null ? null : roughly(customer.budget),
        ranked: inPlay(scores).map((s) => s.brandId),
        unseen: scores.filter((s) => !s.seen).map((s) => s.brandId),
        ruledOut: scores.filter((s) => s.seen && s.ruledOut).map((s) => s.brandId),
        outcome: decision.outcome,
        kept,
        reason: kept.includes(ownId) ? null : reasonOf(decision, ownId, coefficients),
        next: nextStep(decision, stage),
      };
    }),
  };
}
