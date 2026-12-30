/**
 * What a sold-out products action's targets carry (#4233): the products AI
 * answers recommend that are out of stock, each with its answers and the
 * products in stock to link to, for its step to name (concrete.js). Pure.
 */

const list = (value) => (Array.isArray(value) ? value : []);
const str = (value) => (typeof value === 'string' ? value.trim() : '');

/** Products a step has a line for. */
const LISTED_PRODUCTS = 3;

/**
 * `{ products: [{ title, answers, links }], first, total }`, or null for an
 * action that names no product. `answers` is null when it wasn't kept;
 * `links`: the names of the products in stock. `first`: the first product's
 * page; `total`: how many products the action is about.
 */
export function soldOutFacts(payload = {}) {
  const rows = list(payload.targets).filter((target) => str(target?.label));
  if (rows.length === 0) return null;
  return {
    products: rows.slice(0, LISTED_PRODUCTS).map((row) => ({
      title: str(row.label),
      answers: Number(row.answers) > 0 ? Number(row.answers) : null,
      links: list(row.alternatives)
        .map((a) => str(a?.title))
        .filter(Boolean),
    })),
    first: str(rows[0].id) || null,
    total: Math.max(rows.length, Number(payload.targetCount) || 0),
  };
}
