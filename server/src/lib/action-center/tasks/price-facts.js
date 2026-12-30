/**
 * What an answer price action's targets carry (#4232): the products AI
 * answers show at another price than the catalog's, each with both prices,
 * for its step to name (concrete.js). Pure.
 */

const list = (value) => (Array.isArray(value) ? value : []);
const str = (value) => (typeof value === 'string' ? value.trim() : '');

/** Products a step gives both prices of. */
const LISTED_PRODUCTS = 3;

/**
 * `{ products: [{ title, shown, catalog, currency }], first, total }`, or
 * null for an action that names no product; `shown` and `catalog` are null
 * for one without both prices. `first`: the
 * first product's page; `total`: how many products the action is about.
 */
export function priceFacts(payload = {}) {
  const rows = list(payload.targets).filter((target) => str(target?.label));
  if (rows.length === 0) return null;
  return {
    products: rows.slice(0, LISTED_PRODUCTS).map((row) => {
      const priced = Number(row.answerPrice) > 0 && Number(row.catalogPrice) > 0;
      return {
        title: str(row.label),
        shown: priced ? Number(row.answerPrice) : null,
        catalog: priced ? Number(row.catalogPrice) : null,
        currency: str(row.currency),
      };
    }),
    first: str(rows[0].id) || null,
    total: Math.max(rows.length, Number(payload.targetCount) || 0),
  };
}
