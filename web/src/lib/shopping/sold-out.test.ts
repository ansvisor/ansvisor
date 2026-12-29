import { describe, expect, it } from 'vitest';
import { staleStockDate, toSoldOutProducts } from './sold-out';

const row = {
  product_id: 'p1',
  title: 'Down Coat',
  url: 'https://shop.example/coat',
  answers: '9',
  platforms: ['chatgpt-shopping'],
  prompts: ['best down coat', 'warm coat'],
  prompt_count: 5,
  alternatives: [
    { title: 'Parka', url: 'https://shop.example/parka' },
    { title: 'Bad', url: 'javascript:alert(1)' },
  ],
  stock_as_of: '2026-12-12T03:00:00Z',
};

describe('toSoldOutProducts', () => {
  it('reads the counts and drops an address that is no page', () => {
    const read = toSoldOutProducts({ shown: 4, total: 1, products: [row] });
    expect(read).toMatchObject({ shown: 4, total: 1 });
    expect(read.products[0]).toMatchObject({ answers: 9, promptCount: 5 });
    expect(read.products[0].alternatives).toEqual([
      { title: 'Parka', url: 'https://shop.example/parka' },
    ]);
  });

  it('is empty for nothing', () => {
    expect(toSoldOutProducts(null)).toEqual({ shown: 0, total: 0, products: [] });
  });
});

describe('staleStockDate', () => {
  const [product] = toSoldOutProducts({ products: [row] }).products;
  it('dates stock older than two days, not a recent one', () => {
    expect(staleStockDate(product, Date.parse('2026-12-30T03:00:00Z'))).toEqual(
      new Date(row.stock_as_of),
    );
    expect(staleStockDate(product, Date.parse('2026-12-13T03:00:00Z'))).toBeNull();
    expect(staleStockDate({ ...product, stockAsOf: null }, Date.now())).toBeNull();
  });
});
