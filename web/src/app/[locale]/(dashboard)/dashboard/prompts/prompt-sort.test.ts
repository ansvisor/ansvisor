import { describe, expect, it } from 'vitest';

import {
  compareGroups,
  compareNullsLast,
  comparePromptSortRows,
  firstSortDir,
  isAllPromptsSortKey,
  promptSortValue,
  type PromptSortRow,
} from './prompt-sort';

describe('compareNullsLast', () => {
  it('sorts non-null values ascending', () => {
    expect([5, 1, 3].sort((a, b) => compareNullsLast(a, b, 'asc'))).toEqual([1, 3, 5]);
  });

  it('sorts non-null values descending', () => {
    expect([5, 1, 3].sort((a, b) => compareNullsLast(a, b, 'desc'))).toEqual([5, 3, 1]);
  });

  it('keeps nulls last in ascending order', () => {
    const sorted = [3, null, 1, null, 2].sort((a, b) => compareNullsLast(a, b, 'asc'));
    expect(sorted).toEqual([1, 2, 3, null, null]);
  });

  it('keeps nulls last in descending order too', () => {
    const sorted = [3, null, 1, null, 2].sort((a, b) => compareNullsLast(a, b, 'desc'));
    expect(sorted).toEqual([3, 2, 1, null, null]);
  });

  it('treats equal values and two nulls as ties', () => {
    expect(compareNullsLast(4, 4, 'asc')).toBe(0);
    expect(compareNullsLast(null, null, 'desc')).toBe(0);
  });
});

describe('promptSortValue', () => {
  const row = {
    createdAt: '2026-10-17T08:00:00.000Z',
    visibility: {
      score: null,
      totalMentions: 9,
      totalCitations: 1,
      runs: 21,
      lastRunAt: '2026-10-17T10:00:00.000Z',
    },
    position: { avg: 1.5 },
    demand: 10_560,
  };

  it('sorts Added by when the prompt was added, for every prompt', () => {
    expect(promptSortValue('added', row)).toBe(Date.parse('2026-10-17T08:00:00.000Z'));
    expect(promptSortValue('added', { createdAt: '2026-10-01T00:00:00.000Z' })).toBe(
      Date.parse('2026-10-01T00:00:00.000Z'),
    );
  });

  it("reads each column's figure, a score with no runs counting as 0", () => {
    expect(promptSortValue('visibility', row)).toBe(0);
    expect(promptSortValue('mentions', row)).toBe(9);
    expect(promptSortValue('citations', row)).toBe(1);
    expect(promptSortValue('position', row)).toBe(1.5);
    // The Demand column, under its old name: its keywords' Google searches.
    expect(promptSortValue('volume', row)).toBe(10_560);
    expect(promptSortValue('runs', row)).toBe(21);
    expect(promptSortValue('lastRun', row)).toBe(Date.parse('2026-10-17T10:00:00.000Z'));
  });

  it('leaves a prompt with no figures empty, so it sorts last', () => {
    const bare = { createdAt: row.createdAt };
    for (const key of ['visibility', 'position', 'volume', 'runs', 'lastRun'] as const) {
      expect(promptSortValue(key, bare)).toBeNull();
    }
  });

  it('knows the sort keys the URL may carry', () => {
    expect(isAllPromptsSortKey('added')).toBe(true);
    expect(isAllPromptsSortKey('lastRun')).toBe(true);
    expect(isAllPromptsSortKey('created')).toBe(false);
    expect(isAllPromptsSortKey(null)).toBe(false);
  });
});

describe('comparePromptSortRows', () => {
  const row = (demand: number | null): PromptSortRow => ({
    createdAt: '2026-10-01T00:00:00Z',
    demand,
  });

  it('sorts Demand by Google searches, with rows that have none last either way', () => {
    const rows = [row(50), row(null), row(9000), row(880)];
    const order = (dir: 'asc' | 'desc') =>
      [...rows].sort((a, b) => comparePromptSortRows('volume', a, b, dir)).map((r) => r.demand);
    expect(order('desc')).toEqual([9000, 880, 50, null]);
    expect(order('asc')).toEqual([50, 880, 9000, null]);
  });

  it('sorts other columns as before', () => {
    const a = {
      createdAt: '2026-10-02T00:00:00Z',
      demand: 50,
    };
    const b = { createdAt: '2026-10-01T00:00:00Z' };
    expect(comparePromptSortRows('added', a, b, 'desc')).toBeLessThan(0);
  });
});

describe('compareGroups', () => {
  const sorted = (values: (string | number | null)[], dir: 'asc' | 'desc') =>
    [...values].sort((a, b) => compareGroups(a, b, dir));

  it('gathers equal names, in either case, with none last both ways', () => {
    expect(sorted(['Villa', null, 'Car', 'villa', 'Car'], 'asc')).toEqual([
      'Car',
      'Car',
      'Villa',
      'villa',
      null,
    ]);
    expect(sorted(['Car', null, 'Villa', 'Car'], 'desc')).toEqual(['Villa', 'Car', 'Car', null]);
  });

  it('follows the funnel for stages', () => {
    expect(sorted([2, 0, null, 1, 0], 'asc')).toEqual([0, 0, 1, 2, null]);
  });

  it('starts names, stages and positions at the first', () => {
    expect((['topic', 'stage', 'position', 'visibility'] as const).map(firstSortDir)).toEqual([
      'asc',
      'asc',
      'asc',
      'desc',
    ]);
  });
});
