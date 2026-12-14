import { describe, expect, it } from 'vitest';
import { demandRank, demandThirds, promptDemandLevels } from './prompt-demand-level';

const active = (id: string) => ({ id, isActive: true });
const volumesOf = (entries: Record<string, number>) =>
  new Map(Object.entries(entries).map(([id, estAiVolume]) => [id, { estAiVolume }]));

describe('promptDemandLevels', () => {
  it("ranks a brand's active prompts by their searches: top third High, middle Medium, rest Low", () => {
    const prompts = ['a', 'b', 'c', 'd', 'e', 'f'].map(active);
    const levels = promptDemandLevels(
      prompts,
      volumesOf({ a: 900, b: 700, c: 500, d: 300, e: 200, f: 100 }),
      {},
    );
    expect(Object.fromEntries(levels)).toEqual({
      a: 'high',
      b: 'high',
      c: 'medium',
      d: 'medium',
      e: 'low',
      f: 'low',
    });
  });

  it('takes the measured level first, whatever the searches say', () => {
    const prompts = ['a', 'b', 'c'].map(active);
    const levels = promptDemandLevels(prompts, volumesOf({ a: 900, b: 500, c: 100 }), {
      c: 'high',
      a: 'low',
    });
    expect(levels.get('a')).toBe('low');
    expect(levels.get('c')).toBe('high');
    expect(levels.get('b')).toBe('medium');
  });

  it('gives equal searches the same level', () => {
    const prompts = ['a', 'b', 'c'].map(active);
    const levels = promptDemandLevels(prompts, volumesOf({ a: 500, b: 500, c: 100 }), {});
    expect(levels.get('a')).toBe('high');
    expect(levels.get('b')).toBe('high');
    expect(levels.get('c')).toBe('low');
  });

  it('places a paused prompt among the active ones, without moving them', () => {
    const prompts = [...['a', 'b', 'c'].map(active), { id: 'off', isActive: false }];
    const levels = promptDemandLevels(
      prompts,
      volumesOf({ a: 900, b: 500, c: 100, off: 10_000 }),
      {},
    );
    expect(levels.get('a')).toBe('high');
    expect(levels.get('off')).toBe('high');
    expect(levels.get('c')).toBe('low');
  });

  it('has no level without searches or a measured one: not enough data', () => {
    const prompts = ['a', 'b', 'c'].map(active);
    const levels = promptDemandLevels(prompts, volumesOf({ a: 900, b: 0 }), {});
    expect(levels.get('a')).toBe('high');
    expect(levels.has('b')).toBe(false);
    expect(levels.has('c')).toBe(false);
    expect(promptDemandLevels(prompts, new Map(), {}).size).toBe(0);
  });
});

describe('demandThirds', () => {
  it('splits the values into thirds, equal values alike, none for 0 or less', () => {
    const levelOf = demandThirds([900, 700, 500, 300, 200, 100, 0]);
    expect([900, 700, 500, 300, 200, 100].map(levelOf)).toEqual([
      'high',
      'high',
      'medium',
      'medium',
      'low',
      'low',
    ]);
    expect(levelOf(0)).toBeNull();
    expect(levelOf(-1)).toBeNull();
    // A value from outside the set is placed among them.
    expect(levelOf(5000)).toBe('high');
  });

  it('has no level for anything when no value is above 0', () => {
    expect(demandThirds([])(100)).toBeNull();
    expect(demandThirds([0, 0])(100)).toBeNull();
  });

  it('gives one value High', () => {
    expect(demandThirds([40])(40)).toBe('high');
  });
});

describe('demandRank', () => {
  it('orders High, Medium, Low, and nothing for no level', () => {
    expect([demandRank('high'), demandRank('medium'), demandRank('low')]).toEqual([3, 2, 1]);
    expect(demandRank(null)).toBeNull();
    expect(demandRank(undefined)).toBeNull();
  });
});
