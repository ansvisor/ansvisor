import { describe, expect, it } from 'vitest';
import {
  groupResults,
  mostToGain,
  promptsOf,
  shortUrl,
  sortPrompts,
  type ResultRow,
} from './results';

const row = (promptKey: string, platform: string, share: number, over = {}) =>
  ({
    id: `${promptKey}-${platform}`,
    promptKey,
    text: `Prompt ${promptKey}`,
    topic: null,
    platform,
    stage: 'bofu',
    share,
    rival: null,
    page: { best: share },
    ...over,
  }) as ResultRow;
const rows = [row('b', 'x', 30), row('b', 'y', 50), row('a', 'x', 40), row('c', 'x', 5)];
const questions = groupResults(rows).flatMap((g) => g.questions);
const keys = (list: { key: string }[]) => list.map((q) => q.key).join('');

describe('sortPrompts', () => {
  it('goes by the average over the platforms, then by name', () => {
    expect(keys(sortPrompts(questions, 'weakest'))).toBe('cab');
    expect(keys(sortPrompts(questions, 'strongest'))).toBe('abc');
    expect(keys(sortPrompts(questions, 'name'))).toBe('abc');
  });
});

it('lists each prompt once at each of its stages, purchases first', () => {
  const list = promptsOf([row('a', 'x', 1, { stage: 'tofu' }), ...rows]);
  expect(list.map((p) => `${p.stage}:${p.key}`)).toEqual(['bofu:b', 'bofu:a', 'bofu:c', 'tofu:a']);
});

it('finds the platform with the most to gain', () => {
  const list = [
    row('a', 'x', 40, { page: { best: 50 } }),
    row('a', 'y', 10, { page: { best: 45 } }),
  ];
  expect(mostToGain(list).platform).toBe('y');
});

it('shortens an address', () => {
  expect(shortUrl('https://www.shop.example/boots/')).toBe('shop.example/boots');
});
