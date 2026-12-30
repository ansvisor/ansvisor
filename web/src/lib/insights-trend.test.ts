import { describe, expect, it } from 'vitest';
import {
  nextPins,
  parseCompletedActions,
  TREND_COMPETITOR_COLOR,
  TREND_OWN_COLOR,
  parseTrendMarkers,
  trendAxisTop,
  trendLines,
  trendMarkers,
} from './insights-trend';

const entity = (key: string, isOwnBrand = false) => ({ key, name: key.toUpperCase(), isOwnBrand });
const entities = [
  entity('you', true),
  entity('a'),
  entity('b'),
  entity('c'),
  entity('d'),
  entity('e'),
];

const point = (day: string, values: Record<string, number> = {}) => ({
  date: day.slice(5),
  day,
  values,
});

describe('nextPins', () => {
  it('adds a pick at the end and drops an unticked one', () => {
    expect(nextPins(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(nextPins(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });

  // Owner (30 Nov 2026): with the chart full, a new pick needed an untick first.
  it('lets the oldest pick go when a sixth is ticked', () => {
    expect(nextPins(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['b', 'c', 'd', 'e', 'f']);
  });

  it('never drops the last pin, which would bring back the automatic four', () => {
    expect(nextPins(['a'], 'a')).toBeNull();
  });
});

describe('trendLines', () => {
  const points = [
    point('2026-10-01', { a: 10, b: 50, c: 30, d: 20, e: 40 }),
    point('2026-10-02', { a: 60, b: 50, c: 30, d: 20, e: 40 }),
  ];

  it('draws you and the pinned competitors in pin order, whatever the scores', () => {
    const lines = trendLines(entities, points, ['d', 'gone', 'a']);

    expect(lines.map((l) => l.key)).toEqual(['you', 'd', 'a']);
  });

  it('draws the strongest four at the end of the range without pins', () => {
    expect(trendLines(entities, points, []).map((l) => l.key)).toEqual(['you', 'a', 'b', 'e', 'c']);
  });

  it('draws you in ink and every competitor in the same grey, theme tokens both', () => {
    const lines = trendLines(entities, points, ['a', 'b', 'c', 'd', 'e']);
    expect(lines[0].color).toBe(TREND_OWN_COLOR);
    expect(TREND_OWN_COLOR).toBe('var(--foreground)');
    expect(new Set(lines.slice(1).map((l) => l.color))).toEqual(new Set([TREND_COMPETITOR_COLOR]));
    expect(TREND_COMPETITOR_COLOR).toBe('var(--muted-foreground)');
  });
});

describe('trendMarkers', () => {
  const points = [point('2026-09-29'), point('2026-10-01'), point('2026-10-04')];

  it('puts each marker on the point of its day, or the next one with a point', () => {
    const markers = trendMarkers(
      {
        promptsAdded: [
          { day: '2026-09-29', count: 509 },
          { day: '2026-10-03', count: 12 },
        ],
        goal: null,
      },
      points,
    );

    expect(markers).toEqual([
      { kind: 'prompts', day: '2026-09-29', date: '09-29', count: 509 },
      { kind: 'prompts', day: '2026-10-03', date: '10-04', count: 12 },
    ]);
  });

  it('keeps the three biggest prompt days', () => {
    const markers = trendMarkers(
      {
        promptsAdded: [
          { day: '2026-09-29', count: 5 },
          { day: '2026-09-30', count: 50 },
          { day: '2026-10-01', count: 2 },
          { day: '2026-10-02', count: 40 },
        ],
        goal: null,
      },
      points,
    );

    expect(markers.map((m) => m.day)).toEqual(['2026-09-29', '2026-09-30', '2026-10-02']);
  });

  it('lists a day after the last point without placing it on the chart', () => {
    expect(
      trendMarkers({ promptsAdded: [{ day: '2026-10-05', count: 3 }], goal: null }, points),
    ).toEqual([{ kind: 'prompts', day: '2026-10-05', date: null, count: 3 }]);
  });
});

describe('trendMarkers with completed actions (development plan 03)', () => {
  const points = [point('2026-09-29'), point('2026-10-01'), point('2026-10-04')];
  const done = (id: string, actionNo: number, day: string) => ({
    id,
    actionNo,
    kind: 'content_draft',
    payload: {},
    day,
  });

  it('marks each day actions were completed, its actions in their numbers’ order', () => {
    const markers = trendMarkers(
      {
        promptsAdded: [{ day: '2026-10-01', count: 4 }],
        actionsCompleted: [
          done('a9', 9, '2026-10-01'),
          done('a3', 3, '2026-10-01'),
          done('a5', 5, '2026-09-29'),
        ],
        goal: null,
      },
      points,
    );
    expect(markers.map((m) => [m.kind, m.day, m.date])).toEqual([
      ['actions', '2026-09-29', '09-29'],
      // A day's prompts come before its actions, so their badges stack the same way every time.
      ['prompts', '2026-10-01', '10-01'],
      ['actions', '2026-10-01', '10-01'],
    ]);
    const last = markers[2];
    expect(last.kind === 'actions' && last.actions.map((a) => a.id)).toEqual(['a3', 'a9']);
  });

  it('keeps the three latest days with completed actions', () => {
    const markers = trendMarkers(
      {
        promptsAdded: [],
        actionsCompleted: [
          done('a1', 1, '2026-09-28'),
          done('a2', 2, '2026-09-29'),
          done('a3', 3, '2026-10-01'),
          done('a4', 4, '2026-10-03'),
        ],
        goal: null,
      },
      points,
    );
    expect(markers.map((m) => m.day)).toEqual(['2026-09-29', '2026-10-01', '2026-10-03']);
  });

  it('reads a cached read without completed actions as none', () => {
    expect(trendMarkers({ promptsAdded: [], goal: null }, points)).toEqual([]);
  });
});

describe('parseCompletedActions', () => {
  it('reads the actions table’s rows, the day in UTC', () => {
    expect(
      parseCompletedActions([
        {
          id: 'a1',
          action_no: 12,
          kind: 'content_draft',
          payload: { title: 'Espresso guide' },
          completed_at: '2026-10-13T23:30:00-02:00',
        },
      ]),
    ).toEqual([
      {
        id: 'a1',
        actionNo: 12,
        kind: 'content_draft',
        payload: { title: 'Espresso guide' },
        day: '2026-10-14',
      },
    ]);
  });

  it('leaves out a row without a completion time or an id, and reads a missing payload as empty', () => {
    expect(
      parseCompletedActions([
        { id: 'a1', action_no: 1, kind: 'k', payload: null, completed_at: '2026-10-13T08:00:00Z' },
        { id: 'a2', action_no: 2, kind: 'k', payload: {}, completed_at: null },
        { action_no: 3, kind: 'k', payload: {}, completed_at: '2026-10-13T08:00:00Z' },
      ]),
    ).toEqual([{ id: 'a1', actionNo: 1, kind: 'k', payload: {}, day: '2026-10-13' }]);
    expect(parseCompletedActions(null)).toEqual([]);
  });
});

describe('parseTrendMarkers', () => {
  it('reads the RPC payload, leaving the actions sent out', () => {
    expect(
      parseTrendMarkers({
        prompts_added: [{ day: '2026-10-12', count: '7' }],
        actions_sent: [{ day: '2026-10-13', action_nos: ['3', 4] }],
      }),
    ).toEqual({ promptsAdded: [{ day: '2026-10-12', count: 7 }] });
    expect(parseTrendMarkers(null)).toEqual({ promptsAdded: [] });
  });
});

describe('trendAxisTop', () => {
  it('keeps the goal on the chart', () => {
    expect(trendAxisTop([12, 17.4], null)).toBe(25);
    expect(trendAxisTop([12, 17.4], 50)).toBe(55);
    expect(trendAxisTop([], null)).toBe(5);
  });
});

describe('trendMarkers with your own notes (#4234)', () => {
  const points = [point('2026-09-29'), point('2026-10-01'), point('2026-10-04')];
  const note = (id: string, day: string) => ({ id, day, title: id, body: '' });

  it('marks a day once with all its notes, after its prompts and actions', () => {
    const markers = trendMarkers(
      {
        promptsAdded: [{ day: '2026-10-01', count: 4 }],
        actionsCompleted: [
          { id: 'a1', actionNo: 1, kind: 'content_draft', payload: {}, day: '2026-10-01' },
        ],
        notes: [note('n1', '2026-10-01'), note('n2', '2026-10-01')],
        goal: null,
      },
      points,
    );
    expect(markers.map((m) => m.kind)).toEqual(['prompts', 'actions', 'notes']);
    expect(markers[2]).toMatchObject({ date: '10-01', notes: [{ id: 'n1' }, { id: 'n2' }] });
  });

  it('marks the latest five days with notes', () => {
    const days = ['09-20', '09-21', '09-22', '09-23', '09-24', '09-25'].map((d) => `2026-${d}`);
    const markers = trendMarkers(
      { promptsAdded: [], notes: days.map((d) => note(d, d)), goal: null },
      points,
    );
    expect(markers.map((m) => m.day)).toEqual(days.slice(1));
  });
});
