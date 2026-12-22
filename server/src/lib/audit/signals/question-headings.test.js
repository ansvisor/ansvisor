import { describe, expect, it } from 'vitest';
import { isQuestionHeading } from './question-headings.js';

describe('isQuestionHeading', () => {
  it.each([
    ['How to export your data', 'en'],
    ['What is a CRM', 'en'],
    ['Why pick a hosted plan', 'en'],
    ['Which plan fits a team of five', 'en'],
    ['Can I cancel anytime', 'en'],
    ['Is it safe for kids', 'en'],
    ['Does it work offline?', 'en'],
    ['CRM nedir', 'tr'],
    ['Kargo ne kadar sürer', 'tr'],
    ['İade nasıl yapılır', 'tr'],
    ['Hangi paket bana uygun', 'tr'],
    ['Ücretsiz deneme var mı', 'tr'],
    ['ÜRÜN GÜVENLİ MİDİR', 'tr'],
    ['Wie funktioniert das?', 'de'],
    ['これは何ですか？', 'ja'],
    ['Prices and plans?', null],
  ])('reads "%s" as a question (%s)', (heading, language) => {
    expect(isQuestionHeading(heading, language)).toBe(true);
  });

  it.each([
    ['Do more with less', 'en'],
    ['Pricing and plans', 'en'],
    ['Whatever you need', 'en'],
    ['Is', 'en'],
    ['Fiyatlar ve paketler', 'tr'],
    ['Mimari ve tasarım', 'tr'],
    ['Wie funktioniert das', 'de'],
  ])('does not read "%s" as a question (%s)', (heading, language) => {
    expect(isQuestionHeading(heading, language)).toBe(false);
  });
});
