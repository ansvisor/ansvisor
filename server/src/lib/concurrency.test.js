import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL_CONCURRENCY, modelConcurrency, settlePool } from './concurrency.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe('settlePool', () => {
  it('never runs more than the limit at once, and runs every item', async () => {
    let running = 0;
    let peak = 0;
    const out = await settlePool(
      Array.from({ length: 50 }, (_, i) => i),
      7,
      async (n) => {
        running++;
        peak = Math.max(peak, running);
        await tick();
        running--;
        return n * 2;
      },
    );
    expect(peak).toBe(7);
    expect(out.map((o) => o.value)).toEqual(Array.from({ length: 50 }, (_, i) => i * 2));
  });

  it('starts the next item as soon as one ends, not in batches', async () => {
    const started = [];
    await settlePool([30, 1, 1, 1], 2, async (ms, i) => {
      started.push(i);
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
    // Items 2 and 3 start while item 0 (30 ms) is still running.
    expect(started).toEqual([0, 1, 2, 3]);
  });

  it('keeps going past a task that throws, as allSettled does', async () => {
    const out = await settlePool([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('boom');
      return n;
    });
    expect(out[0]).toEqual({ status: 'fulfilled', value: 1 });
    expect(out[1].status).toBe('rejected');
    expect(out[2]).toEqual({ status: 'fulfilled', value: 3 });
  });

  it('handles no items and a bad limit', async () => {
    expect(await settlePool([], 5, async () => 1)).toEqual([]);
    expect((await settlePool([1, 2], 0, async (n) => n)).map((o) => o.value)).toEqual([1, 2]);
  });
});

describe('modelConcurrency', () => {
  it('reads a positive whole number from the env, else the default', () => {
    expect(modelConcurrency({ TRACKING_MODEL_CONCURRENCY: '40' })).toBe(40);
    expect(modelConcurrency({})).toBe(DEFAULT_MODEL_CONCURRENCY);
    expect(modelConcurrency({ TRACKING_MODEL_CONCURRENCY: '0' })).toBe(DEFAULT_MODEL_CONCURRENCY);
    expect(modelConcurrency({ TRACKING_MODEL_CONCURRENCY: 'x' })).toBe(DEFAULT_MODEL_CONCURRENCY);
  });
});
