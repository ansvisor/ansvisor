/**
 * The ready-made behaviours of an AI agent: what it looks at, the most
 * important first, and how it decides. Their names and words are the web's.
 *
 * @typedef {'first' | 'compare' | 'strict'} Decides - takes the first that fits; compares all;
 *   or drops what it can't verify.
 * @typedef {'price' | 'speed' | 'features' | 'rating' | 'returns'} Priority
 * @typedef {'short' | 'steps' | 'expert' | 'visual'} InformPriority
 *
 * @typedef {object} Behaviour
 * @property {string} id
 * @property {(Priority | InformPriority)[]} priorities
 * @property {Decides} decides
 * @property {boolean} [wish] - An own one with a wish in words: what a page says of it is a fact.
 */

/** @type {Priority[]} */
export const PRIORITIES = ['price', 'speed', 'features', 'rating', 'returns'];

/** For a task that ends in a company chosen. @type {Behaviour[]} */
export const CHOOSE_BEHAVIOURS = [
  { id: 'cheapest', priorities: ['price'], decides: 'compare' },
  { id: 'fastest', priorities: ['speed'], decides: 'strict' },
  { id: 'features', priorities: ['features', 'rating'], decides: 'compare' },
  { id: 'trust', priorities: ['rating', 'returns'], decides: 'compare' },
  { id: 'balanced', priorities: ['price', 'rating'], decides: 'compare' },
  { id: 'returns', priorities: ['returns'], decides: 'compare' },
  { id: 'first', priorities: [], decides: 'first' },
  { id: 'strict', priorities: ['price', 'speed'], decides: 'strict' },
];

/** For a question: nobody buys, the agent reads and answers. @type {Behaviour[]} */
export const INFORM_BEHAVIOURS = [
  { id: 'short', priorities: ['short'], decides: 'compare' },
  { id: 'steps', priorities: ['steps', 'visual'], decides: 'compare' },
  { id: 'expert', priorities: ['expert', 'steps'], decides: 'compare' },
  { id: 'visual', priorities: ['visual'], decides: 'compare' },
];

/** On until the brand chooses. */
export const DEFAULT_CHOOSE = ['cheapest', 'fastest', 'features', 'trust'];
export const DEFAULT_INFORM = INFORM_BEHAVIOURS.map((b) => b.id);
