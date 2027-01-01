import { expect, it } from 'vitest';
import { basisFor, countFor, spotsFor } from './target-page';

it('suggests more prompts for a category than for one page', () => {
  expect([countFor('category'), countFor('product'), countFor('page')]).toEqual([25, 10, 10]);
});

it('has a basis where a search stands behind the prompt', () => {
  const prompt = { text: 'a', stage: 'choose', detail: null } as const;
  expect(basisFor({ ...prompt, source: 'gsc' }).asked).toBe(true);
  expect(basisFor({ ...prompt, source: 'keyword_import' }).asked).toBe(true);
  expect(basisFor({ ...prompt, source: 'url' }).asked).toBe(false);
});

it('counts those that find a spot and those that wait', () => {
  expect(spotsFor(10, null)).toEqual({ fits: 10, waiting: 0 });
  expect(spotsFor(10, 4)).toEqual({ fits: 4, waiting: 6 });
  expect(spotsFor(3, 4)).toEqual({ fits: 3, waiting: 0 });
});
