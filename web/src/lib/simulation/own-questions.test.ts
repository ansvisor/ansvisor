import { expect, it } from 'vitest';
import { MAX_QUESTIONS, readQuestions } from './own-questions';

it('reads a question a line, without list marks, each once', () => {
  expect(
    readQuestions(
      '1. Is it  waterproof?\n\n- Do you ship abroad?\nis it waterproof?\nTracked one',
      ['tracked one'],
    ),
  ).toEqual({
    texts: ['Is it waterproof?', 'Do you ship abroad?'],
    known: 2,
    tooLong: 0,
    over: 0,
  });
  // A number that is part of the question stays.
  expect(readQuestions('2026 model or the old one?\n-20 degrees enough?', []).texts).toEqual([
    '2026 model or the old one?',
    '-20 degrees enough?',
  ]);
});

it('leaves out what is too long and what is too many', () => {
  const many = Array.from({ length: MAX_QUESTIONS + 2 }, (_, i) => `Question ${i}?`);
  const read = readQuestions(['x'.repeat(501), ...many].join('\n'), []);
  expect([read.texts.length, read.tooLong, read.over]).toEqual([MAX_QUESTIONS, 1, 2]);
});
