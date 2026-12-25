import { describe, expect, it } from 'vitest';
import { keywordText, questionText, sameQuestion, stemsOf } from './text.js';

describe('questions compared', () => {
  it('finds the same question in other words of order, case or ending', () => {
    expect(
      sameQuestion('How long does a Brewline One last?', 'How long do Brewline One machines last?'),
    ).toBe(true);
    expect(
      sameQuestion('Kahve makinesi nasıl temizlenir?', 'Kahve makinesini nasıl temizlenir'),
    ).toBe(true);
  });

  it('keeps questions about different things apart', () => {
    expect(
      sameQuestion('Does the Brewline One have a grinder?', 'Is the Brewline One quiet?'),
    ).toBe(false);
    expect(sameQuestion('', '')).toBe(false);
  });

  it('takes a set of stems as well as a text', () => {
    expect(sameQuestion(stemsOf('Is it dishwasher safe?'), 'Is it dishwasher safe?')).toBe(true);
  });

  it('keeps only a question, on one line', () => {
    expect(questionText('  Is it\n quiet? ')).toBe('Is it quiet?');
    expect(questionText('Free shipping')).toBeNull();
    expect(questionText(null)).toBeNull();
  });

  it('makes a phrase Google Ads takes', () => {
    expect(keywordText('Is the Brewline One quiet?')).toMatch(/^is the brewline one quiet$/);
    expect(keywordText('one two three four five six seven eight nine ten eleven')).toBeNull();
    expect(keywordText('')).toBeNull();
  });
});
