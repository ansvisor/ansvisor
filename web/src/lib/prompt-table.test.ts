import { describe, expect, it } from 'vitest';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import type { PromptPositionCell } from '@/lib/prompt-position-summary';
import type { Prompt } from '@/types';
import {
  activeSortOf,
  countPerformance,
  isLatenessOrder,
  isMoveFilter,
  orderPrompts,
  performanceFilterOf,
  performancePrompts,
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

  it('keeps the prompts asked daily, or weekly', () => {
    const mixed = [
      prompt('day'),
      prompt('twice', { dailyRuns: 2 }),
      prompt('week', { trackingFrequency: 'weekly' }),
    ];
    const by = (frequency: PromptSearch['frequency']) =>
      searchPrompts(mixed, { ...all, frequency }, noWork, NOW).map((p) => p.id);
    expect(by('daily')).toEqual(['day', 'twice']);
    expect(by('weekly')).toEqual(['week']);
    expect(by('all')).toEqual(by(undefined));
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
      lost: 0,
      won: 0,
      unsteady: 0,
    });
  });

  it('counts Lost and Won from the moves, a prompt in both counted in each', () => {
    const rows = [prompt('a'), prompt('b'), prompt('c')];
    const moves = { lost: new Set(['a', 'b', 'gone']), won: new Set(['b']) };
    const counts = countPerformance(rows, { a: cell('late') }, moves);
    expect(counts.lost).toBe(2);
    expect(counts.won).toBe(1);
    expect(counts.late).toBe(1);
  });
});

describe('Performance › named only sometimes', () => {
  const rows = [prompt('a'), prompt('b')];
  const unsteady = new Map([
    ['b', [{ platform: 'gemini', answers: 30, named: 12, answers7: 7, named7: 2 }]],
    ['gone', []],
  ]);

  it('counts and keeps its rows, and none when they could not be read', () => {
    expect(countPerformance(rows, {}, null, unsteady).unsteady).toBe(1);
    expect(performancePrompts(rows, 'unsteady', {}, null, unsteady).map((p) => p.id)).toEqual([
      'b',
    ]);
    expect(performancePrompts(rows, 'unsteady', {})).toEqual([]);
    expect(performanceFilterOf('unsteady')).toBe('unsteady');
    expect(isMoveFilter('unsteady')).toBe(false);
  });
});

describe('performanceFilterOf', () => {
  it('opens on the option a link names, else All', () => {
    expect(performanceFilterOf('lost')).toBe('lost');
    expect(performanceFilterOf('won')).toBe('won');
    expect(performanceFilterOf('late')).toBe('late');
    expect(performanceFilterOf('nope')).toBe('all');
    expect(performanceFilterOf(null)).toBe('all');
  });
});

describe('performancePrompts', () => {
  const rows = [prompt('a'), prompt('b'), prompt('c')];
  const positions = { a: cell('best'), b: cell('missing') };

  it('keeps every row for All and the place for the four places', () => {
    expect(performancePrompts(rows, 'all', positions).map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(performancePrompts(rows, 'missing', positions).map((p) => p.id)).toEqual(['b']);
  });

  it('keeps the moved prompts for Lost and Won, and none until the moves are read', () => {
    const moves = { lost: new Set(['c']), won: new Set(['a', 'b']) };
    expect(performancePrompts(rows, 'lost', positions, moves).map((p) => p.id)).toEqual(['c']);
    expect(performancePrompts(rows, 'won', positions, moves).map((p) => p.id)).toEqual(['a', 'b']);
    expect(performancePrompts(rows, 'won', positions, null)).toEqual([]);
    expect(isMoveFilter('lost')).toBe(true);
    expect(isMoveFilter('late')).toBe(false);
    expect(isLatenessOrder('lost', null)).toBe(false);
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

  it('gathers a topic’s or a stage’s prompts, the most visible first in each', () => {
    const topics: Record<string, string> = {
      fresh: 'Villa',
      high: 'Car',
      low: 'Villa',
      none: 'Car',
    };
    const named = rows.map((p) => ({ ...p, category: topics[p.id] }));
    const by = (rawSort: string, dir: 'asc' | 'desc') =>
      orderPrompts(
        named,
        { performance: 'all', rawSort, dir },
        {
          ...figures,
          stageOf: (p) => (p.id === 'high' ? 'choose' : p.id === 'low' ? 'learn' : null),
        },
        NOW,
      ).map((p) => p.id);
    expect(by('topic', 'asc').map((id) => topics[id])).toEqual(['Car', 'Car', 'Villa', 'Villa']);
    expect(by('topic', 'asc')[0]).toBe('high');
    expect(by('topic', 'desc').map((id) => topics[id])).toEqual(['Villa', 'Villa', 'Car', 'Car']);
    expect(by('stage', 'asc').slice(0, 2)).toEqual(['low', 'high']);
    expect(by('stage', 'desc').slice(0, 2)).toEqual(['high', 'low']);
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

  it('keeps the lost prompts for Lost, in the table order', () => {
    const ids = orderPrompts(
      rows,
      { performance: 'lost', rawSort: null, dir: 'desc' },
      { ...figures, moves: { lost: new Set(['low', 'high']), won: new Set<string>() } },
      NOW,
    ).map((p) => p.id);
    expect(ids).toEqual(['high', 'low']);
  });
});
