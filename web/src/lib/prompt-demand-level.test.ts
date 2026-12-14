import { describe, expect, it } from 'vitest';
import {
  demandFifths,
  demandKeywords,
  demandLevelOfBars,
  demandThirds,
  promptDemandDetails,
  promptDemandLevels,
  type PromptKeywordVolumes,
} from './prompt-demand-level';

const active = (id: string) => ({ id, isActive: true });
/** One keyword per prompt with this many searches. */
const volumesOf = (entries: Record<string, number>) =>
  new Map(
    Object.entries(entries).map(([id, searches]) => [
      id,
      { keywords: [`${id} keyword`], googleVolumes: { [`${id} keyword`]: searches } },
    ]),
  );

describe('promptDemandDetails', () => {
  it("adds up a prompt's keyword searches and ranks the brand's active prompts in fifths", () => {
    const prompts = ['a', 'b', 'c', 'd', 'e'].map(active);
    const details = promptDemandDetails(
      prompts,
      new Map<string, PromptKeywordVolumes>([
        [
          'a',
          { keywords: ['crm', 'crm software'], googleVolumes: { crm: 9000, 'crm software': 1000 } },
        ],
        ['b', { keywords: ['b'], googleVolumes: { b: 5000 } }],
        ['c', { keywords: ['c'], googleVolumes: { c: 900 } }],
        ['d', { keywords: ['d'], googleVolumes: { d: 300 } }],
        ['e', { keywords: ['e'], googleVolumes: { e: 50 } }],
      ]),
    );
    expect(details.get('a')).toEqual({
      bars: 5,
      level: 'high',
      total: 10_000,
      keywords: [
        { keyword: 'crm', searches: 9000 },
        { keyword: 'crm software', searches: 1000 },
      ],
    });
    expect(['b', 'c', 'd', 'e'].map((id) => details.get(id)?.bars)).toEqual([4, 3, 2, 1]);
    expect(['b', 'c', 'd', 'e'].map((id) => details.get(id)?.level)).toEqual([
      'high',
      'medium',
      'medium',
      'low',
    ]);
  });

  it('gives a prompt whose keywords have no searches 0 bars, and one without keywords none', () => {
    const prompts = ['a', 'b', 'c'].map(active);
    const details = promptDemandDetails(
      prompts,
      new Map<string, PromptKeywordVolumes>([
        ['a', { keywords: ['a'], googleVolumes: { a: 900 } }],
        ['b', { keywords: ['rare term'], googleVolumes: {} }],
        ['c', { keywords: [], googleVolumes: {} }],
      ]),
    );
    expect(details.get('b')).toEqual({
      bars: 0,
      level: 'low',
      total: 0,
      keywords: [{ keyword: 'rare term', searches: null }],
    });
    expect(details.has('c')).toBe(false);
    expect(promptDemandDetails(prompts, new Map()).size).toBe(0);
  });

  it('places a paused prompt among the active ones, without moving them', () => {
    const prompts = [...['a', 'b', 'c', 'd', 'e'].map(active), { id: 'off', isActive: false }];
    const details = promptDemandDetails(
      prompts,
      volumesOf({ a: 900, b: 700, c: 500, d: 300, e: 100, off: 10_000 }),
    );
    expect(details.get('a')?.bars).toBe(5);
    expect(details.get('off')?.bars).toBe(5);
    expect(details.get('e')?.bars).toBe(1);
  });

  it('gives equal totals the same bars', () => {
    const details = promptDemandDetails(
      ['a', 'b', 'c'].map(active),
      volumesOf({ a: 500, b: 500, c: 100 }),
    );
    expect(details.get('a')?.bars).toBe(details.get('b')?.bars);
  });
});

describe('promptDemandLevels', () => {
  it('is the level of each prompt with Demand', () => {
    const levels = promptDemandLevels(
      ['a', 'b', 'c', 'd', 'e', 'f'].map(active),
      volumesOf({ a: 900, b: 700, c: 500, d: 300, e: 200 }),
    );
    expect(Object.fromEntries(levels)).toEqual({
      a: 'high',
      b: 'high',
      c: 'medium',
      d: 'medium',
      e: 'low',
    });
  });
});

describe('demandKeywords', () => {
  it('lists the keywords the most searched first, and keywords Google returned nothing for last', () => {
    expect(
      demandKeywords({
        keywords: ['Project Tool', 'planning app', 'niche phrase'],
        googleVolumes: { 'project tool': 200, 'planning app': 4400, 'zero term': 0 },
      }),
    ).toEqual([
      { keyword: 'planning app', searches: 4400 },
      { keyword: 'project tool', searches: 200 },
      { keyword: 'zero term', searches: null },
      { keyword: 'niche phrase', searches: null },
    ]);
  });

  it('has none for a row without keywords', () => {
    expect(demandKeywords({})).toEqual([]);
    expect(demandKeywords({ keywords: null, googleVolumes: null })).toEqual([]);
  });
});

describe('demandFifths', () => {
  it('splits the values into fifths, equal values alike, 0 for 0 or less', () => {
    const barsOf = demandFifths([1000, 900, 800, 700, 600, 500, 400, 300, 200, 100, 0]);
    expect([1000, 900, 800, 700, 600, 500, 400, 300, 200, 100].map(barsOf)).toEqual([
      5, 5, 4, 4, 3, 3, 2, 2, 1, 1,
    ]);
    expect(barsOf(0)).toBe(0);
    expect(barsOf(-1)).toBe(0);
    // A value from outside the set is placed among them.
    expect(barsOf(5000)).toBe(5);
    expect(barsOf(50)).toBe(1);
  });

  it('gives 0 for anything when no value is above 0, and one value 5', () => {
    expect(demandFifths([])(100)).toBe(0);
    expect(demandFifths([0, 0])(100)).toBe(0);
    expect(demandFifths([40])(40)).toBe(5);
  });
});

describe('demandLevelOfBars', () => {
  it('reads 4 or 5 bars High, 2 or 3 Medium, fewer Low', () => {
    expect([5, 4, 3, 2, 1, 0].map(demandLevelOfBars)).toEqual([
      'high',
      'high',
      'medium',
      'medium',
      'low',
      'low',
    ]);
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
