import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

import { actionFacts, concreteTask } from './concrete.js';
import { TASK_LOCALES } from './language.js';
import { soldOutFacts } from './sold-out-facts.js';

/** Sold-out products AI recommends (#4233): each with what to link to instead. */

const target = (n, over = {}) => ({
  id: `https://shop.example/p/${n}`,
  label: `Coat ${n}`,
  answers: 9,
  alternatives: [
    { title: 'Parka', url: 'https://shop.example/parka' },
    { title: 'Jacket', url: 'https://shop.example/jacket' },
  ],
  ...over,
});
const payload = (targets, targetCount = targets.length) => ({
  targetEntity: 'pages',
  targetCount,
  targets,
});
const task = (value, locale) =>
  concreteTask('link_in_stock_products', actionFacts(value, [], null), locale);

describe('soldOutFacts', () => {
  it('keeps three products and how many there are', () => {
    const facts = soldOutFacts(
      payload(
        [1, 2, 3, 4].map((n) => target(n)),
        9,
      ),
    );
    expect(facts.products).toHaveLength(3);
    expect(facts).toMatchObject({ first: 'https://shop.example/p/1', total: 9 });
  });

  it('is null when no product is named', () => {
    expect(soldOutFacts({})).toBeNull();
    expect(soldOutFacts(payload([{ id: 'https://shop.example/p/1' }]))).toBeNull();
  });
});

describe('link_in_stock_products', () => {
  it('names the products and the ones in stock to link to', () => {
    expect(task(payload([target(1), target(2, { alternatives: [] })]))).toEqual({
      title: 'Link “Coat 1” and “Coat 2” to products in stock',
      where: 'https://shop.example/p/1',
      how: [
        '“Coat 1” (AI answers in 7 days: 9): add links to “Parka” and “Jacket”',
        '“Coat 2” (AI answers in 7 days: 9): add a link to a similar product you have in stock',
        'If a product is coming back, say when on its page, and update your feed as soon as it is in stock',
      ],
      doneWhen:
        'The page of “Coat 1” and “Coat 2” links to a product in stock, or the product is back in stock.',
    });
  });

  it('fills every word in every language', () => {
    for (const locale of TASK_LOCALES) {
      const text = JSON.stringify(
        task(payload([target(1), target(2, { alternatives: [] })], 5), locale),
      );
      expect(text, locale).not.toMatch(/\{\w+\}/);
      expect(text, locale).toContain('Parka');
    }
  });
});
