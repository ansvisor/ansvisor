import { describe, expect, it } from 'vitest';
import { differenceShare, toPriceDifferences } from './price-differences';

const row = {
  product_id: 'p1',
  title: 'Wool coat',
  url: 'https://shop.example/coat',
  answer_price: 1299,
  catalog_price: '1099.00',
  on_sale: true,
  currency: 'TRY',
  platform: 'chatgpt-shopping',
  region: 'TR',
  result_id: 'r1',
  seen_at: '2026-12-29T03:10:00Z',
  days: 4,
};

describe('toPriceDifferences', () => {
  it('reads the function’s rows, numbers sent as text included', () => {
    const read = toPriceDifferences({ compared: 12, total: 1, products: [row] });
    expect(read).toMatchObject({ compared: 12, total: 1 });
    expect(read.products[0]).toMatchObject({
      answerPrice: 1299,
      catalogPrice: 1099,
      onSale: true,
      resultId: 'r1',
      days: 4,
    });
    expect(differenceShare(read.products[0])).toBeCloseTo(0.182, 3);
  });

  it('is empty for no data, and leaves out a row without both prices or a link that isn’t http', () => {
    expect(toPriceDifferences(null)).toEqual({ compared: 0, total: 0, products: [] });
    const read = toPriceDifferences({
      compared: 2,
      total: 2,
      products: [
        { ...row, answer_price: null },
        { ...row, url: 'javascript:alert(1)' },
      ],
    });
    expect(read.products).toHaveLength(1);
    expect(read.products[0].url).toBeNull();
  });
});
