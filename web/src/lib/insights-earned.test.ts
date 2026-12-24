import { describe, expect, it } from 'vitest';
import type { DailyTrendPoint } from '@/lib/insights-trend-daily';
import type { TrafficSources, TrafficTrendPoint } from '@/lib/actions/traffic';
import {
  axisTicks,
  chartPaths,
  earnedMarkers,
  earnedTraffic,
  earnedWindow,
  ladderWindows,
  monthlyGains,
  periodLength,
  platformSplit,
  rankLadder,
  rankOf,
  scoreDays,
  startDayOf,
  trafficConnected,
  visibilityChange,
} from './insights-earned';

const point = (day: string, you?: number): DailyTrendPoint => ({
  date: day,
  day,
  answers: you === undefined ? 0 : 20,
  lowSample: false,
  values: you === undefined ? {} : { you },
});

describe('startDayOf', () => {
  it('is the UTC day the brand was created, never after today', () => {
    expect(startDayOf('2026-11-18T22:10:00Z', '2026-12-18')).toBe('2026-11-18');
    expect(startDayOf('2027-01-02T00:00:00Z', '2026-12-18')).toBe('2026-12-18');
    expect(startDayOf(null, '2026-12-18')).toBe('2026-12-18');
  });
});

describe('earnedWindow and periodLength', () => {
  it('covers the start day to today, labelled in days, then months', () => {
    const w = earnedWindow('since', '2026-11-19', '2026-12-18');
    expect(w).toEqual({ from: '2026-11-19', to: '2026-12-18', days: 30, capped: false });
    expect(periodLength(w)).toEqual({ unit: 'days', count: 30 });
    expect(periodLength(earnedWindow('since', '2026-10-18', '2026-12-18'))).toEqual({
      unit: 'months',
      count: 2,
    });
    expect(periodLength(earnedWindow('since', '2026-09-18', '2026-12-18'))).toEqual({
      unit: 'months',
      count: 3,
    });
  });

  it('becomes the last 12 months once the brand is older', () => {
    const w = earnedWindow('since', '2025-06-01', '2026-12-18');
    expect(w.capped).toBe(true);
    expect(w.days).toBe(365);
    expect(w.from).toBe('2025-12-19');
    expect(periodLength(w)).toEqual({ unit: 'last12' });
  });

  it('reads this month from its first day, or from the start day when later', () => {
    expect(earnedWindow('month', '2025-01-01', '2026-12-18').from).toBe('2026-12-01');
    expect(earnedWindow('month', '2026-12-10', '2026-12-18').from).toBe('2026-12-10');
  });
});

describe('visibilityChange', () => {
  it('averages the first and the last seven days with answers', () => {
    const daily = [
      ...Array.from({ length: 7 }, (_, i) => point(`2026-11-0${i + 1}`, 14)),
      point('2026-11-10'), // no answers: left out
      ...Array.from({ length: 7 }, (_, i) => point(`2026-12-1${i}`, 19.2)),
    ];
    expect(visibilityChange(scoreDays(daily))).toEqual({ start: 14, now: 19.2, change: 5.2 });
  });

  it('splits a short period in two, and needs two days', () => {
    expect(
      visibilityChange(
        scoreDays([point('2026-12-01', 10), point('2026-12-02', 12), point('2026-12-03', 13)]),
      ),
    ).toEqual({ start: 10, now: 13, change: 3 });
    expect(visibilityChange(scoreDays([point('2026-12-01', 10)]))).toBeNull();
  });
});

describe('monthlyGains', () => {
  it('compares each month with the one before, the first with the start', () => {
    const days = scoreDays([
      point('2026-10-20', 14),
      point('2026-10-21', 16),
      point('2026-11-05', 17),
      point('2026-12-01', 19),
    ]);
    expect(monthlyGains(days, 14)).toEqual([
      { month: '2026-10', gain: 1 },
      { month: '2026-11', gain: 2 },
      { month: '2026-12', gain: 2 },
    ]);
  });
});

describe('earnedMarkers', () => {
  it('marks the latest days actions were completed, only on charted days', () => {
    const daily = [point('2026-12-01', 10), point('2026-12-05', 12)];
    const action = (id: string, day: string) => ({ id, actionNo: 1, kind: 'k', payload: {}, day });
    expect(
      earnedMarkers(
        {
          promptsAdded: [{ day: '2026-12-01', count: 50 }],
          actionsCompleted: [action('a', '2026-12-03'), action('b', '2026-12-09')],
          goal: null,
        },
        daily,
      ).map((m) => m.day),
    ).toEqual(['2026-12-03']);
    expect(earnedMarkers(null, daily)).toEqual([]);
  });
});

describe('chartPaths', () => {
  it('draws the line across the period and closes the area at the bottom', () => {
    const days = scoreDays([point('2026-12-01', 10), point('2026-12-11', 20)]);
    const { line, area, x, low, high } = chartPaths(days, '2026-12-01', '2026-12-11', 100, 50, 0);
    expect(line).toBe('M0,40 L100,0');
    // The bottom leaves a quarter of the line's span below its lowest day.
    expect(low).toBe(7.5);
    expect(high).toBe(20);
    expect(area).toBe('M0,40 L100,0 L100,50 L0,50 Z');
    expect(x('2026-12-06')).toBe(50);
    expect(chartPaths([], '2026-12-01', '2026-12-11', 100, 50).line).toBe('');
  });
});

describe('rankLadder', () => {
  const board = (own: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      name: `b${i}`,
      score: count - i,
      isOwnBrand: i === own - 1,
    }));

  it('reads the rank from a board', () => {
    expect(rankOf(board(7, 22))).toEqual({ rank: 7, count: 22 });
    expect(rankOf(null)).toBeNull();
  });

  it('climbs from the start through the middle to now', () => {
    expect(
      rankLadder({ rank: 11, count: 20 }, { rank: 9, count: 21 }, { rank: 7, count: 22 }),
    ).toEqual({ ranks: [11, 9, 7], count: 22 });
    expect(rankLadder({ rank: 5, count: 9 }, { rank: 5, count: 9 }, { rank: 5, count: 9 })).toEqual(
      {
        ranks: [5, 5],
        count: 9,
      },
    );
    expect(rankLadder(null, null, { rank: 1, count: 3 })).toBeNull();
  });

  it('reads the first week, the middle one on three weeks or more, and the last', () => {
    const w = earnedWindow('since', '2026-11-19', '2026-12-18');
    expect(ladderWindows(w)).toEqual({
      start: { from: '2026-11-19', to: '2026-11-25' },
      middle: { from: '2026-11-30', to: '2026-12-06' },
      now: { from: '2026-12-12', to: '2026-12-18' },
    });
    expect(ladderWindows(earnedWindow('since', '2026-12-10', '2026-12-18')).middle).toBeNull();
  });
});

describe('trafficConnected', () => {
  const ga = {
    configured: true,
    connected: false,
    mapped: false,
    firstDataAt: null,
    lastDataAt: null,
    property: null,
  };
  const sources = (over: Partial<TrafficSources>): TrafficSources => ({
    snippetLastVisitAt: null,
    snippetFoundAt: null,
    snippetCheckedAt: null,
    ga,
    gsc: ga,
    ...over,
  });

  it('is connected with the snippet ever seen, or Google Analytics sending data', () => {
    expect(trafficConnected(sources({ snippetFoundAt: '2026-12-01T00:00:00Z' }))).toBe(true);
    expect(
      trafficConnected(
        sources({ ga: { ...ga, connected: true, mapped: true, lastDataAt: '2026-12-17' } }),
      ),
    ).toBe(true);
    expect(trafficConnected(sources({}))).toBe(false);
    expect(trafficConnected(null)).toBe(false);
  });
});

describe('earnedTraffic', () => {
  it('sums the period, compares its ends, and splits months and platforms', () => {
    const w = earnedWindow('since', '2026-11-01', '2026-12-18');
    const points: TrafficTrendPoint[] = [
      { date: '2026-10-31', 'chatgpt.com': 99 }, // before the period
      { date: '2026-11-02', 'chatgpt.com': 10, 'perplexity.ai': 2 },
      { date: '2026-11-20', 'chatgpt.com': 5 },
      { date: '2026-12-10', 'chatgpt.com': 20, 'gemini.google.com': 4 },
    ];
    const t = earnedTraffic(points, w);
    expect(t.total).toBe(41);
    expect(t.compare).toEqual({ days: 24, current: 24, baseline: 17, percent: 41 });
    expect(t.months).toEqual([
      { month: '2026-11', visits: 17, partial: false },
      { month: '2026-12', visits: 24, partial: true },
    ]);
    expect(t.platforms).toEqual([
      { platform: 'chatgpt.com', visits: 35 },
      { platform: 'gemini.google.com', visits: 4 },
      { platform: 'perplexity.ai', visits: 2 },
    ]);
  });

  it('does not compare a period shorter than two weeks', () => {
    const w = earnedWindow('since', '2026-12-10', '2026-12-18');
    expect(earnedTraffic([], w).compare).toBeNull();
  });
});

describe('platformSplit', () => {
  it('names the top platforms and sums the rest', () => {
    expect(
      platformSplit([
        { platform: 'a', visits: 50 },
        { platform: 'b', visits: 30 },
        { platform: 'c', visits: 10 },
        { platform: 'd', visits: 6 },
        { platform: 'e', visits: 4 },
      ]),
    ).toEqual([
      { platform: 'a', visits: 50, share: 0.5 },
      { platform: 'b', visits: 30, share: 0.3 },
      { platform: 'c', visits: 10, share: 0.1 },
      { platform: null, visits: 10, share: 0.1 },
    ]);
    expect(platformSplit([])).toEqual([]);
  });
});

describe('axisTicks', () => {
  it('names the top, the middle and the bottom, in whole points', () => {
    expect(axisTicks(7.5, 20)).toEqual([20, 14, 8]);
  });

  it('names a value once when rounding makes two meet', () => {
    expect(axisTicks(9.8, 10.2)).toEqual([10]);
  });
});
