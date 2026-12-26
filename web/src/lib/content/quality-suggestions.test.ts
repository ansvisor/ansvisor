import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { readabilitySuggestions, type QualityT } from './quality-suggestions';
import { readability } from './readability';

const t = createTranslator({
  locale: 'en',
  messages,
  namespace: 'contentEditor.editor.quality',
}) as unknown as QualityT;

const sentence = (word: string, n: number) => `${Array.from({ length: n }, () => word).join(' ')}.`;
const page = (word: string) =>
  `<h1>Test</h1><p>${Array.from({ length: 6 }, () => sentence(word, 12)).join(' ')}</p>`;
const reading = (html: string, language: string) =>
  readabilitySuggestions(t, readability(html, language)).find(
    (s) => s.key === 'readability:readingLevel',
  );

describe('readability suggestions', () => {
  it('names the formula and asks for at most Pisarek’s target in Polish', () => {
    expect(reading(page('zrozumiałość'), 'pl')).toMatchObject({
      line: expect.stringContaining('(Pisarek)'),
      detail: 'Aim for 9 or less: shorter words and sentences.',
    });
  });

  it('asks for at least the target with a formula that reads higher as easier', () => {
    expect(reading(page('incomprensibilmente'), 'it')).toMatchObject({
      line: expect.stringContaining('(Gulpease)'),
      detail: 'Aim for 60 or more: shorter words and sentences.',
    });
  });
});
