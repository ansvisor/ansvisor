import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The answerPrices family raises answer_price_mismatch (#4232) from shopping_price_differences. */

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc } }));

import { LIBRARY_FAMILIES } from './detect.js';

const family = LIBRARY_FAMILIES.find((f) => f.name === 'answerPrices');
const now = new Date('2026-12-30T03:00:00Z');
const row = (n, days, over = {}) => ({
  product_id: `p${n}`,
  title: `Product ${n}`,
  url: `https://shop.example/p/${n}`,
  answer_price: 1299,
  catalog_price: 1099,
  currency: 'TRY',
  platform: 'chatgpt-shopping',
  days,
  ...over,
});
const run = (products) => {
  rpc.mockResolvedValue({ data: { compared: 9, total: products.length, products }, error: null });
  return family.run({ brandId: 'b1', now });
};

beforeEach(() => rpc.mockReset());

describe('answerPrices', () => {
  it('raises one signal for the products seen on several days, with both prices', async () => {
    const signals = await run([row(1, 4), row(2, 3), row(3, 2), row(4, 1)]);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ kind: 'answer_price_mismatch', currentValue: 2 });
    expect(signals[0].payload.targets).toEqual([
      expect.objectContaining({
        id: 'https://shop.example/p/1',
        answerPrice: 1299,
        catalogPrice: 1099,
        currency: 'TRY',
      }),
      expect.objectContaining({ productId: 'p2' }),
    ]);
    expect(rpc).toHaveBeenCalledWith('shopping_price_differences', {
      p_brand_id: 'b1',
      p_from: '2026-12-23T03:00:00.000Z',
    });
  });

  it("raises nothing from one day's difference", async () => {
    expect(await run([row(1, 1)])).toEqual([]);
  });

  it('raises nothing without a catalog', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await family.run({ brandId: 'b1', now })).toEqual([]);
  });
});
