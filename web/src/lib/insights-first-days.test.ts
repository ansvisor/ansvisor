import { describe, expect, it } from 'vitest';
import {
  firstMeasurementBars,
  firstMeasurementStanding,
  isFirstDays,
  TREND_FROM_DAY,
} from './insights-first-days';

const NOW = Date.parse('2026-12-17T10:00:00Z');

describe('isFirstDays', () => {
  it('is a brand created today or yesterday (UTC)', () => {
    expect(isFirstDays({ createdAt: '2026-12-17T08:00:00Z', trendDays: null, now: NOW })).toBe(
      true,
    );
    // Yesterday late: still two days.
    expect(
      isFirstDays({ createdAt: '2026-12-16T23:50:00Z', trendDays: ['2026-12-16'], now: NOW }),
    ).toBe(true);
  });

  it(`ends on day ${TREND_FROM_DAY}, when answers can cover three days`, () => {
    expect(isFirstDays({ createdAt: '2026-12-15T23:59:00Z', trendDays: null, now: NOW })).toBe(
      false,
    );
    expect(isFirstDays({ createdAt: '2026-10-01T00:00:00Z', trendDays: null, now: NOW })).toBe(
      false,
    );
  });

  it('never applies when the trend already has three days or more', () => {
    expect(
      isFirstDays({
        createdAt: '2026-12-17T08:00:00Z',
        trendDays: ['2026-12-15', '2026-12-16', '2026-12-17'],
        now: NOW,
      }),
    ).toBe(false);
    // The same day twice is one day.
    expect(
      isFirstDays({
        createdAt: '2026-12-17T08:00:00Z',
        trendDays: ['2026-12-17', '2026-12-17', '2026-12-17'],
        now: NOW,
      }),
    ).toBe(true);
  });

  it('never applies to the demo brand, nor without a creation date', () => {
    expect(
      isFirstDays({ createdAt: '2026-12-17T08:00:00Z', isDemo: true, trendDays: null, now: NOW }),
    ).toBe(false);
    expect(isFirstDays({ createdAt: undefined, trendDays: null, now: NOW })).toBe(false);
    expect(isFirstDays({ createdAt: 'not a date', trendDays: null, now: NOW })).toBe(false);
  });
});

const board = (ownAt: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: i === ownAt ? 'Mine' : `Rival ${i + 1}`,
    score: 50 - i * 5,
    isOwnBrand: i === ownAt,
  }));

describe('firstMeasurementBars', () => {
  it('keeps the top six competitors and the brand, in the leaderboard order', () => {
    const bars = firstMeasurementBars(board(7, 22));
    expect(bars.map((b) => b.name)).toEqual([
      'Rival 1',
      'Rival 2',
      'Rival 3',
      'Rival 4',
      'Rival 5',
      'Rival 6',
      'Mine',
    ]);
  });

  it('keeps the brand in its place when it ranks among them', () => {
    const bars = firstMeasurementBars(board(1, 10));
    expect(bars).toHaveLength(7);
    expect(bars[1].name).toBe('Mine');
  });
});

describe('firstMeasurementStanding', () => {
  it('is the rank and the points behind the leader', () => {
    expect(firstMeasurementStanding(board(7, 22))).toEqual({
      rank: 8,
      count: 22,
      other: { name: 'Rival 1', gap: 35, side: 'behind' },
    });
  });

  it('at #1, the points ahead of #2; level at no gap', () => {
    expect(firstMeasurementStanding(board(0, 3))?.other).toEqual({
      name: 'Rival 2',
      gap: 5,
      side: 'ahead',
    });
    expect(
      firstMeasurementStanding([
        { name: 'A', score: 12.04, isOwnBrand: false },
        { name: 'Mine', score: 12, isOwnBrand: true },
      ])?.other.side,
    ).toBe('tied');
  });

  it('is null without the brand or a rival', () => {
    expect(firstMeasurementStanding([{ name: 'Mine', score: 3, isOwnBrand: true }])).toBeNull();
    expect(firstMeasurementStanding(board(-1, 3))).toBeNull();
  });
});
