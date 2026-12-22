import { describe, expect, it } from 'vitest';
import { factVisible, markupFacts, numbersIn, seenText } from './visible-facts.js';

describe('numbersIn', () => {
  it.each([
    ['49,90 TL', 49.9],
    ['$1,299.00', 1299],
    ['1.299,00 ₺', 1299],
    ['1 299,00 €', 1299],
    ['1.299 TL', 1299],
    ['4.6 out of 5', 4.6],
  ])('reads %s', (text, n) => {
    expect(numbersIn(text)).toContain(n);
  });
});

describe('markupFacts', () => {
  it('reads the article’s date, every author and its publisher', () => {
    expect(
      markupFacts([
        { '@type': 'WebPage', dateModified: '2025-01-01' },
        {
          '@type': 'NewsArticle',
          dateModified: '2026-12-04',
          datePublished: '2026-12-03',
          author: ['Ada Lovelace', { name: 'Alan Turing' }],
          publisher: { name: 'Acme' },
        },
      ]),
    ).toEqual([
      { fact: 'date', value: '2026-12-03', days: ['2026-12-03', '2026-12-04'] },
      { fact: 'author', value: 'Ada Lovelace', names: ['Ada Lovelace', 'Alan Turing'] },
      { fact: 'organization', value: 'Acme', names: ['Acme'] },
    ]);
  });

  it('leaves out an availability it has no words for', () => {
    const facts = markupFacts([{ '@type': 'Product', offers: { availability: 'Somewhere' } }]);
    expect(facts).toEqual([]);
  });
});

describe('factVisible', () => {
  const seen = seenText('Yayınlanma: 4 Aralık 2026 · ACME A.Ş. · Stokta yok', 'tr');
  it('reads a date a day apart, a name without its legal form, and stock words', () => {
    expect(factVisible({ days: ['2026-12-03'] }, seen)).toBe(true);
    expect(factVisible({ days: ['2026-12-01'] }, seen)).toBe(false);
    expect(factVisible({ names: ['Acme A.Ş.'] }, seen)).toBe(true);
    expect(factVisible({ names: ['Acme Ltd'] }, seen)).toBe(true);
    expect(factVisible({ names: ['Acm'] }, seen)).toBe(false);
    expect(factVisible({ words: ['stokta yok'] }, seen)).toBe(true);
  });
});
