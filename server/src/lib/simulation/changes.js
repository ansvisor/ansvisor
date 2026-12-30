/**
 * "What if the answer said this?": one change to what an answer says of the
 * customer's own brand. The same customers then read the changed answer.
 *
 * @typedef {{ type: 'name' } | { type: 'tell', tell: import('./engine.js').Tell }
 *   | { type: 'place', place: number } | { type: 'fact', needId: string }
 *   | { type: 'price', price: number } | { type: 'link' }} AnswerChange
 *   `name`: only named, which every other change brings too. `place`: named at this place, 1 being the first brand.
 */

/** Where a brand the answer doesn't name yet is added: near its end. */
const ADDED_AT = 0.9;

function moveTo(answer, ownId, place) {
  const order = [...answer].sort((a, b) => a.from - b.from);
  const spots = order.map((b) => b.from);
  const own = order.find((b) => b.id === ownId);
  const others = order.filter((b) => b !== own);
  others.splice(Math.max(0, Math.min(others.length, place - 1)), 0, own);
  return others.map((b, i) => ({ ...b, from: spots[i] }));
}

/** The answer with the changes made. The answer handed in is left as it is. */
export function changeAnswer(answer, ownId, changes) {
  if (!changes.length) return answer;
  const found = answer.find((b) => b.id === ownId);
  const own = found
    ? { ...found, facts: { ...found.facts } }
    : { id: ownId, own: true, tell: 'mentioned', from: ADDED_AT, link: false, facts: {} };
  for (const change of changes) {
    if (change.type === 'tell') own.tell = change.tell;
    else if (change.type === 'fact') own.facts[change.needId] = true;
    else if (change.type === 'price') own.price = change.price;
    else if (change.type === 'link') own.link = true;
  }
  const changed = found ? answer.map((b) => (b.id === ownId ? own : b)) : [...answer, own];
  const place = changes.findLast((c) => c.type === 'place');
  return place ? moveTo(changed, ownId, place.place) : changed;
}
