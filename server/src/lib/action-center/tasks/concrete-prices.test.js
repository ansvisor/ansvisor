import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

import { actionFacts, concreteTask } from './concrete.js';
import { TASK_LOCALES } from './language.js';
import { priceFacts } from './price-facts.js';

/** Prices AI answers show wrong (#4232): the products, each with both prices. */

const target = (n, over = {}) => ({
  id: `https://shop.example/p/${n}`,
  label: `Product ${n}`,
  answerPrice: 1299,
  catalogPrice: 1099,
  currency: 'TRY',
  ...over,
});
const payload = (targets, targetCount = targets.length) => ({
  targetEntity: 'pages',
  targetCount,
  targets,
});
const task = (value, locale) =>
  concreteTask('check_product_prices', actionFacts(value, [], null), locale);

describe('priceFacts', () => {
  it('keeps three products and how many there are', () => {
    const facts = priceFacts(
      payload(
        [1, 2, 3, 4].map((n) => target(n)),
        9,
      ),
    );
    expect(facts.products).toHaveLength(3);
    expect(facts).toMatchObject({ first: 'https://shop.example/p/1', total: 9 });
  });

  it('is null when no product is named', () => {
    expect(priceFacts({})).toBeNull();
    expect(priceFacts(payload([{ id: 'https://shop.example/p/1' }]))).toBeNull();
  });
});

describe('check_product_prices', () => {
  it('names each product with both prices, and the first page', () => {
    expect(task(payload([target(1)]))).toEqual({
      title: 'Check the price of “Product 1”',
      where: 'https://shop.example/p/1',
      how: [
        expect.stringMatching(
          /^“Product 1”: AI shows TRY.1,299\.00, your catalog says TRY.1,099\.00$/,
        ),
        'Open the product page and check that the price shown and the one in its structured data are your catalog’s',
        'Check the same price in your product feed or merchant account, and have it read again if it is old',
      ],
      doneWhen:
        'The product page, its structured data and your feed give the same price for “Product 1”.',
    });
  });

  it('survives a currency that is no code', () => {
    expect(task(payload([target(1, { currency: '' })])).how[0]).toContain('1,299');
  });

  it('fills every word in every language', () => {
    for (const locale of TASK_LOCALES) {
      const text = JSON.stringify(task(payload([target(1), target(2)], 5), locale));
      expect(text, locale).not.toMatch(/\{\w+\}/);
      expect(text, locale).toContain('Product 2');
    }
  });

  it('names a product without both prices, with no price line', () => {
    const out = task(payload([target(1, { catalogPrice: null })]));
    expect(out.title).toContain('Product 1');
    expect(out.how).toHaveLength(2);
  });

  it('has nothing to say without a product', () => {
    expect(task(payload([{ id: 'https://shop.example/p/1' }]))).toBeNull();
  });
});
