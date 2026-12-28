import { AsyncLocalStorage } from 'node:async_hooks';
import { generationCostUsd } from './improve-cost.js';

/**
 * What the model calls that write one ask's prompts cost us (00765), summed
 * wherever they are made: withWritingCost runs the ask, noteWritingCall is
 * told of each call. Outside an ask (the nightly lists) a note is dropped.
 */
const asks = new AsyncLocalStorage();

/** Runs `work(cost)`; `cost()` is the sum so far, in USD. */
export function withWritingCost(work) {
  const ask = { usd: 0 };
  return asks.run(ask, () => work(() => ask.usd));
}

/** Adds one model call's cost to the ask it is made for. */
export function noteWritingCall(modelId, usage) {
  const ask = asks.getStore();
  if (!ask || !usage) return;
  const usd = generationCostUsd(modelId, usage);
  if (Number.isFinite(usd)) ask.usd += usd;
}
