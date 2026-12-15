/**
 * A small worker pool: `task` runs over `items` with at most `limit` running
 * at once, the next starting as soon as one ends (not in batches, so one slow
 * call doesn't hold up the rest). Like Promise.allSettled, a task that throws
 * doesn't stop the others; the outcomes come back in the items' order.
 *
 * @template T, R
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T, index: number) => Promise<R>} task
 * @returns {Promise<PromiseSettledResult<R>[]>}
 */
export async function settlePool(items, limit, task) {
  const outcomes = new Array(items.length);
  const size = Math.max(1, Math.min(Math.floor(limit) || 1, items.length));
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      try {
        outcomes[index] = { status: 'fulfilled', value: await task(items[index], index) };
      } catch (reason) {
        outcomes[index] = { status: 'rejected', reason };
      }
    }
  }
  await Promise.all(Array.from({ length: items.length ? size : 0 }, worker));
  return outcomes;
}

/** API model calls in flight at once in one tracking run, unless TRACKING_MODEL_CONCURRENCY says. */
export const DEFAULT_MODEL_CONCURRENCY = 20;

/** The model-call limit: TRACKING_MODEL_CONCURRENCY when a positive whole number, else the default. */
export function modelConcurrency(env = process.env) {
  const value = Number(env.TRACKING_MODEL_CONCURRENCY);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_MODEL_CONCURRENCY;
}
