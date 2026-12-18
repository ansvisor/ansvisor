import { describe, expect, it } from 'vitest';
import type { ActionItem } from '@/lib/actions/action-center';
import {
  cardReach,
  doneYesterday,
  effortMinutes,
  inTodayChip,
  shownTime,
  todayBoardColumns,
  todayChips,
  todayColumnOf,
  todayPrimary,
  totalMinutes,
  type TodayBoardCard,
} from './today-board';

/**
 * Today's Board (Plan v3, item 8): the person's focus in To do and In
 * progress, what was completed today in Done, nothing ranked or made up.
 */

const ZONE = 'Europe/Istanbul';
// 14:00 in Istanbul on 18 Dec.
const NOW = new Date('2026-12-18T11:00:00Z');

const action = (id: string, extra: Partial<ActionItem> = {}): ActionItem => ({
  id,
  actionNo: 1,
  category: 'recover',
  kind: 'recover_visibility',
  impact: 'high',
  status: 'new',
  payload: {},
  kpiKeys: [],
  assignee: null,
  dueDate: null,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
  taskTotal: 0,
  taskCompleted: 0,
  signalCount: 0,
  priorityScore: 50,
  priorityLevel: 'medium',
  priorityReason: null,
  ...extra,
});

const card = (a: ActionItem, extra: Partial<TodayBoardCard> = {}): TodayBoardCard => ({
  action: a,
  who: 'team',
  effort: null,
  ...extra,
});

const ids = (cards: TodayBoardCard[]) => cards.map((c) => c.action.id);

describe('todayColumnOf', () => {
  it('puts each status the action already has in a column, and a dismissed one in none', () => {
    expect(todayColumnOf('new')).toBe('todo');
    expect(todayColumnOf('in_progress')).toBe('in_progress');
    expect(todayColumnOf('on_hold')).toBe('in_progress');
    expect(todayColumnOf('completed')).toBe('done');
    expect(todayColumnOf('dismissed')).toBeNull();
  });
});

describe('todayBoardColumns', () => {
  it('keeps the focus order and takes the list’s fresher copy of each action', () => {
    const focus = [card(action('a')), card(action('b')), card(action('c'))];
    const listed = [action('b', { status: 'in_progress' }), action('a')];
    const columns = todayBoardColumns(focus, listed, NOW, ZONE);
    expect(ids(columns.todo)).toEqual(['a', 'c']);
    expect(ids(columns.in_progress)).toEqual(['b']);
  });

  it('shows in Done only what was completed today on the person’s clock, latest first', () => {
    const listed = [
      action('early', { status: 'completed', updatedAt: '2026-12-17T21:30:00Z' }), // 00:30 today
      action('late', { status: 'completed', updatedAt: '2026-12-18T10:00:00Z' }),
      action('yesterday', { status: 'completed', updatedAt: '2026-12-17T20:30:00Z' }), // 23:30
      action('replaced', {
        status: 'completed',
        replaced: true,
        updatedAt: '2026-12-18T10:30:00Z',
      }),
      action('dismissed', { status: 'dismissed', updatedAt: '2026-12-18T10:30:00Z' }),
    ];
    const columns = todayBoardColumns([], listed, NOW, ZONE);
    expect(ids(columns.done)).toEqual(['late', 'early']);
  });

  it('moves a focus card completed since the focus read to Done', () => {
    const focus = [card(action('a'), { who: 'agent', effort: '~15m' })];
    const listed = [action('a', { status: 'completed', updatedAt: '2026-12-18T10:00:00Z' })];
    const columns = todayBoardColumns(focus, listed, NOW, ZONE);
    expect(columns.todo).toEqual([]);
    expect(columns.done).toEqual([{ action: listed[0], who: 'agent', effort: '~15m' }]);
  });

  it('leaves Done empty while the list reads', () => {
    const columns = todayBoardColumns([card(action('a'))], null, NOW, ZONE);
    expect(ids(columns.todo)).toEqual(['a']);
    expect(columns.done).toEqual([]);
  });
});

describe('doneYesterday', () => {
  it('counts what was completed the day before on the person’s clock', () => {
    const listed = [
      action('y1', { status: 'completed', updatedAt: '2026-12-17T08:00:00Z' }),
      action('y2', { status: 'completed', updatedAt: '2026-12-17T20:30:00Z' }),
      action('today', { status: 'completed', updatedAt: '2026-12-17T21:30:00Z' }),
      action('open', { updatedAt: '2026-12-17T08:00:00Z' }),
    ];
    expect(doneYesterday(listed, NOW, ZONE)).toBe(2);
  });
});

describe('effortMinutes and totalMinutes', () => {
  it('reads the estimates tasks are written with, and nothing else', () => {
    expect(effortMinutes('~15m')).toBe(15);
    expect(effortMinutes('~2h')).toBe(120);
    expect(effortMinutes('1.5h')).toBe(90);
    expect(effortMinutes('30 min')).toBe(30);
    expect(effortMinutes('low')).toBeNull();
    expect(effortMinutes(null)).toBeNull();
  });

  it('adds up the estimates it can read, and gives none when no card has one', () => {
    expect(totalMinutes([{ effort: '~15m' }, { effort: '~30m' }, { effort: 'low' }])).toBe(45);
    expect(totalMinutes([{ effort: null }])).toBeNull();
  });

  it('writes minutes under an hour, hours to the half above', () => {
    expect(shownTime(45)).toEqual({ unit: 'minutes', count: 45 });
    expect(shownTime(100)).toEqual({ unit: 'hours', count: 1.5 });
  });
});

describe('the chips', () => {
  const agent = card(action('agent', { category: 'growth' }), { who: 'agent' });
  const high = card(action('high', { priorityLevel: 'high' }));
  const mine = card(action('mine', { assignee: { id: 'me', fullName: null, avatarUrl: null } }));

  it('keeps each card under the chips that fit it', () => {
    expect(inTodayChip(agent, 'agent', 'me')).toBe(true);
    expect(inTodayChip(high, 'agent', 'me')).toBe(false);
    expect(inTodayChip(high, 'high', 'me')).toBe(true);
    expect(inTodayChip(mine, 'mine', 'me')).toBe(true);
    expect(inTodayChip(mine, 'mine', 'someone')).toBe(false);
    expect(inTodayChip(agent, 'category:growth', 'me')).toBe(true);
    expect(inTodayChip(agent, 'all', 'me')).toBe(true);
  });

  it('shows All, then only the chips with a card under them', () => {
    expect(todayChips([agent, high, mine], 'me')).toEqual([
      'all',
      'agent',
      'high',
      'category:growth',
      'category:recover',
      'mine',
    ]);
    expect(todayChips([high], null)).toEqual(['all', 'high', 'category:recover']);
  });
});

describe('todayPrimary', () => {
  it('gives each open card one main button, and a done card none', () => {
    expect(todayPrimary(card(action('a')))).toBe('start');
    expect(todayPrimary(card(action('a', { taskCompleted: 1, taskTotal: 3 })))).toBe('continue');
    expect(todayPrimary(card(action('a'), { who: 'agent' }))).toBe('agent');
    expect(
      todayPrimary(
        card(
          action('a', {
            status: 'in_progress',
            dotFacts: { taskWaiting: true } as ActionItem['dotFacts'],
          }),
          { who: 'agent' },
        ),
      ),
    ).toBe('review');
    expect(todayPrimary(card(action('a', { status: 'completed' })))).toBeNull();
  });
});

describe('cardReach', () => {
  it('names the payload’s platforms and prompts, and nothing it doesn’t hold', () => {
    expect(
      cardReach(
        action('a', {
          payload: {
            platforms: ['chatgpt-web', 'perplexity-web'],
            targetEntity: 'prompts',
            targets: [
              { id: 'p1', label: 'one' },
              { id: 'p2', label: 'two' },
            ],
          },
        }),
      ),
    ).toEqual({ platform: 'ChatGPT', morePlatforms: 1, prompts: 2 });
    expect(cardReach(action('b'))).toEqual({ platform: null, morePlatforms: 0, prompts: 0 });
  });
});
