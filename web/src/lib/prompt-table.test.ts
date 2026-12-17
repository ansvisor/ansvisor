import { describe, expect, it } from 'vitest';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import type { PromptPositionCell } from '@/lib/prompt-position-summary';
import type { Prompt } from '@/types';
import {
  activeSortOf,
  countPerformance,
  isLatenessOrder,
  orderPrompts,
  searchPrompts,
  stagePrompts,
  tagOptionsOf,
  type PromptSearch,
} from './prompt-table';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const OLD = '2026-11-01T00:00:00Z';

function prompt(id: string, over: Partial<Prompt> = {}): Prompt {
  return {
    id,
    promptSetId: 's',
    text: `prompt ${id}`,
    platforms: [],
    regions: [],
    models: [],
    tags: [],
    isActive: true,
    workStatus: null,
    targetUrlCount: 0,
    citedUrlCount: 0,
    createdAt: OLD,
    ...over,
  };
}

const vis = (score: number | null, mentions = 0) =>
  ({ score, totalMentions: mentions }) as unknown as PromptVisibilitySummary;
const cell = (performance: PromptPositionCell['performance'], avg: number | null = null) =>
  ({ avg, delta: null, dots: [], performance }) as PromptPositionCell;

const all: PromptSearch = {
  search: '',
  status: 'all',
  work: 'all',
  tags: [],
  tagMatch: 'all',
  board: false,
};
const noWork = () => null;

describe('searchPrompts', () => {
  const rows = [
    prompt('a', { text: 'Best running shoes', tags: ['q1', 'shoes'] }),
    prompt('b', { text: 'Trail tips', category: 'Running', tags: ['q1'] }),
    prompt('c', { text: 'Socks', isActive: false }),
    prompt('d', { text: 'New one', createdAt: '2026-12-17T10:00:00Z' }),
  ];

  it('finds the text or the category, ignoring case', () => {
    const ids = searchPrompts(rows, { ...all, search: ' RUNNING ' }, noWork, NOW).map((p) => p.id);
    expect(ids).toEqual(['a', 'b']);
  });

  it('keeps the status asked for', () => {
    expect(
      searchPrompts(rows, { ...all, status: 'tracked' }, noWork, NOW).map((p) => p.id),
    ).toEqual(['a', 'b', 'd']);
    expect(searchPrompts(rows, { ...all, status: 'paused' }, noWork, NOW).map((p) => p.id)).toEqual(
      ['c'],
    );
  });

  it('matches every tag or any tag', () => {
    const tags = ['q1', 'shoes'];
    expect(searchPrompts(rows, { ...all, tags }, noWork, NOW).map((p) => p.id)).toEqual(['a']);
    expect(
      searchPrompts(rows, { ...all, tags, tagMatch: 'any' }, noWork, NOW).map((p) => p.id),
    ).toEqual(['a', 'b']);
  });

  it('filters by work status, but not on the Board', () => {
    const statusOf = (p: Prompt) => (p.id === 'b' ? 'todo' : null);
    expect(searchPrompts(rows, { ...all, work: 'todo' }, statusOf, NOW).map((p) => p.id)).toEqual([
      'b',
    ]);
    expect(searchPrompts(rows, { ...all, work: 'none' }, statusOf, NOW)).toHaveLength(3);
    expect(searchPrompts(rows, { ...all, work: 'todo', board: true }, statusOf, NOW)).toHaveLength(
      4,
    );
  });

  it('lists the roster’s tags once, sorted', () => {
    expect(tagOptionsOf(rows)).toEqual(['q1', 'shoes']);
  });
});

describe('stagePrompts', () => {
  it('keeps the stage picked, or the rows without one', () => {
    const rows = [prompt('a'), prompt('b')];
    const stageOf = (p: Prompt) => (p.id === 'a' ? 'learn' : null) as never;
    expect(stagePrompts(rows, 'all', stageOf)).toHaveLength(2);
    expect(stagePrompts(rows, 'learn' as never, stageOf).map((p) => p.id)).toEqual(['a']);
    expect(stagePrompts(rows, 'none', stageOf).map((p) => p.id)).toEqual(['b']);
  });
});

describe('countPerformance', () => {
  it('counts each option out of the staged rows', () => {
    const rows = [prompt('a'), prompt('b'), prompt('c')];
    expect(countPerformance(rows, { a: cell('late'), b: cell('late'), c: cell(null) })).toEqual({
      all: 3,
      best: 0,
      good: 0,
      late: 2,
      missing: 0,
    });
  });
});

describe('orderPrompts', () => {
  const rows = [
    prompt('low'),
    prompt('high'),
    prompt('none'),
    prompt('fresh', { createdAt: '2026-12-17T11:00:00Z' }),
  ];
  const figures = {
    visibility: { low: vis(10, 5), high: vis(80, 1), fresh: vis(null) },
    positions: {
      low: cell('late', 9),
      high: cell('best', 1),
      none: cell('missing'),
      fresh: cell(null),
    },
    demandOf: () => null,
  };

  it('opens on Visibility, high first, with the day’s new prompts leading', () => {
    expect(activeSortOf(null)).toBe('visibility');
    const ids = orderPrompts(
      rows,
      { performance: 'all', rawSort: null, dir: 'desc' },
      figures,
      NOW,
    );
    expect(ids.map((p) => p.id)).toEqual(['fresh', 'high', 'low', 'none']);
  });

  it('follows a picked column and direction, without moving new prompts up', () => {
    const ids = orderPrompts(
      rows,
      { performance: 'all', rawSort: 'mentions', dir: 'desc' },
      figures,
      NOW,
    ).map((p) => p.id);
    expect(ids.slice(0, 2)).toEqual(['low', 'high']);
  });

  it('keeps one Performance option and puts the furthest behind first', () => {
    expect(isLatenessOrder('late', null)).toBe(true);
    expect(isLatenessOrder('late', 'mentions')).toBe(false);
    const ids = orderPrompts(
      rows,
      { performance: 'late', rawSort: null, dir: 'desc' },
      figures,
      NOW,
    );
    expect(ids.map((p) => p.id)).toEqual(['low']);
  });

  it("puts the furthest behind first in a brand's first days, until a column is picked", () => {
    expect(isLatenessOrder('all', null, true)).toBe(true);
    expect(isLatenessOrder('all', 'mentions', true)).toBe(false);
    const ids = orderPrompts(
      rows,
      { performance: 'all', rawSort: null, dir: 'desc', firstDays: true },
      figures,
      NOW,
    ).map((p) => p.id);
    expect(ids[0]).toBe('none');
    expect(ids.indexOf('low')).toBeLessThan(ids.indexOf('high'));
    expect(ids.at(-1)).toBe('high');
  });
});
