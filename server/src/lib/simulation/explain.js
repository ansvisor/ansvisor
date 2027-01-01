import { COEFFICIENTS, inPlay, keptBrands } from './engine.js';

/**
 * Why customers didn't end up with the brand, and what the answers say of
 * each brand: both read off the engine's own scores, never asked of a model.
 */

/**
 * The one reason a customer isn't the brand's:
 *   - absent: the answer they read doesn't name it;
 *   - unseen: they stopped reading before it;
 *   - must: the answer says it lacks what they won't do without;
 *   - opinion: the answer speaks more strongly of the other brand;
 *   - unsaid / unmet: a need the answer is silent on, or says isn't met;
 *   - over: its price is more than this customer pays, a must-have or not;
 *   - taste: nothing in the answer, only personal taste.
 *
 * It is the widest gap in points to the brand they chose, or to the strongest
 * rival. Where the brand was itself the closest, the gap is to an answer that
 * would have said everything they wanted.
 */
export function reasonOf(decision, ownId, k) {
  const { customer, scores, brandId } = decision;
  const own = scores.find((s) => s.brandId === ownId);
  if (!own) return { key: 'absent' };
  if (!own.seen) return { key: 'unseen' };
  if (own.ruledOut) {
    const needId = customer.mustHave;
    return { key: own.needs[needId].over ? 'over' : 'must', needId };
  }

  const rivals = inPlay(scores).filter((s) => s.brandId !== ownId);
  const rival = rivals.find((s) => s.brandId === brandId) ?? rivals[0];
  const against = rival && rival.total > own.total ? rival : null;
  let widest = { key: 'taste' };
  let gap = 1e-9;
  const opinion = customer.aiTrust * ((against ? k.tell[against.tell] : 1) - k.tell[own.tell]);
  if (opinion > gap) [widest, gap] = [{ key: 'opinion' }, opinion];
  for (const [needId, met] of Object.entries(own.needs)) {
    const wanted = against ? against.needs[needId].value : 1;
    const points = (1 - customer.aiTrust) * customer.priorities[needId] * (wanted - met.value);
    const key = met.over ? 'over' : met.unknown ? 'unsaid' : 'unmet';
    if (points > gap) [widest, gap] = [{ key, needId }, points];
  }
  return widest;
}

/**
 * The customers the brand missed, by reason, most first.
 *
 * @returns {{ missed: number, reasons: Array<{ key: string, needId?: string, count: number }> }}
 */
export function explain(decisions, stage, ownId, k = COEFFICIENTS) {
  const counts = new Map();
  let missed = 0;
  for (const decision of decisions) {
    if (keptBrands(decision, stage, k).includes(ownId)) continue;
    missed += 1;
    const reason = reasonOf(decision, ownId, k);
    const id = `${reason.key}:${reason.needId ?? ''}`;
    counts.set(id, { ...reason, count: (counts.get(id)?.count ?? 0) + 1 });
  }
  return { missed, reasons: [...counts.values()].sort((a, b) => b.count - a.count) };
}

const TELLS = ['best', 'recommended', 'reserved', 'mentioned', 'against'];
const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;

/**
 * What the answers say of one brand, over those that name it: how it is most
 * often spoken of, its usual place among the brands, its price, and each need
 * met (true), not met (false) or not said (null). Null where none names it.
 *
 * @param {object[][]} answers - each answer's brand readings
 */
export function factsOf(answers, brandId, needs) {
  const seen = answers.flatMap((brands) => {
    const reading = brands.find((b) => b.id === brandId);
    if (!reading) return [];
    return [{ ...reading, place: 1 + brands.filter((b) => b.from < reading.from).length }];
  });
  if (!seen.length) return null;
  const times = (tell) => seen.filter((r) => r.tell === tell).length;
  const prices = seen.map((r) => r.price).filter((n) => n > 0);
  return {
    answers: seen.length,
    // At a tie, the stronger.
    tell: TELLS.reduce((best, tell) => (times(tell) > times(best) ? tell : best)),
    place: Math.round(mean(seen.map((r) => r.place))),
    price: prices.length ? mean(prices) : null,
    // It has a price there, but none clearly in the country's currency.
    otherMoney: !prices.length && seen.some((r) => r.otherMoney),
    link: seen.some((r) => r.link),
    needs: Object.fromEntries(
      needs.map(({ id }) => {
        const said = seen.map((r) => r.facts?.[id]).filter((met) => met != null);
        return [id, said.length ? said.filter(Boolean).length * 2 > said.length : null];
      }),
    ),
  };
}
