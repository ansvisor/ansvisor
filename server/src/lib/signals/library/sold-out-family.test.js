import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The soldOutProducts family raises sold_out_recommended (#4233) from shopping_sold_out_products. */

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc } }));

import { LIBRARY_FAMILIES } from './detect.js';

const family = LIBRARY_FAMILIES.find((f) => f.name === 'soldOutProducts');
const now = new Date('2026-12-30T03:00:00Z');
const row = (n, over = {}) => ({
  product_id: `p${n}`,
  title: `Coat ${n}`,
  url: `https://shop.example/p/${n}`,
  answers: 9,
  days: 4,
  alternatives: [{ title: 'Parka', url: 'https://shop.example/parka' }],
  stock_as_of: '2026-12-29T03:00:00Z',
  ...over,
});
const run = (products) => {
  rpc.mockResolvedValue({ data: { shown: 9, total: products.length, products }, error: null });
  return family.run({ brandId: 'b1', now });
};

beforeEach(() => rpc.mockReset());

describe('soldOutProducts', () => {
  it('raises one signal, each product with what to link to', async () => {
    const signals = await run([row(1), row(2, { days: 3 })]);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ kind: 'sold_out_recommended', currentValue: 2 });
    expect(signals[0].payload.targets[0]).toEqual({
      id: 'https://shop.example/p/1',
      label: 'Coat 1',
      productId: 'p1',
      answers: 9,
      days: 4,
      alternatives: [{ title: 'Parka', url: 'https://shop.example/parka' }],
    });
    expect(rpc).toHaveBeenCalledWith('shopping_sold_out_products', {
      p_brand_id: 'b1',
      p_from: '2026-12-23T03:00:00.000Z',
    });
  });

  it('raises nothing from one day, or from stock that is old or undated', async () => {
    expect(
      await run([
        row(1, { days: 1 }),
        row(2, { stock_as_of: '2026-12-12T03:00:00Z' }),
        row(3, { stock_as_of: null }),
      ]),
    ).toEqual([]);
  });

  it('raises nothing without a catalog', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await family.run({ brandId: 'b1', now })).toEqual([]);
  });
});
