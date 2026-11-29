import { describe, expect, it } from 'vitest';
import { computeAiVisibilityScore } from '@/lib/visibility-score';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import {
  dailyTrendPoints,
  readTrendView,
  TREND_VIEW_KEY,
  writeTrendView,
  type TrendDayRow,
} from './insights-trend-daily';

/** The trend's Daily view (#2371): each day scored on its own answers. */

const row = (day: string, answers: number, over: Partial<TrendDayRow> = {}): TrendDayRow => ({
  day,
  answers,
  mention_answers: Math.floor(answers / 2),
  citation_answers: Math.floor(answers / 4),
  position_factor: 0.5,
  position_n: Math.floor(answers / 2),
  competitors: [],
  ...over,
});

describe('dailyTrendPoints', () => {
  it("scores each day on that day's answers only", () => {
    const points = dailyTrendPoints(
      [
        row('2026-09-15', 40),
        row('2026-09-16', 80, {
          competitors: [
            {
              competitor_id: 'c1',
              mention_answers: 20,
              citation_answers: 0,
              position_factor: 1,
              position_n: 20,
            },
          ],
        }),
      ],
      ['you', 'c1'],
    );
    expect(points.map((p) => [p.day, p.answers])).toEqual([
      ['2026-09-15', 40],
      ['2026-09-16', 80],
    ]);
    expect(points[0].values.you).toBe(
      computeAiVisibilityScore({
        answers: 40,
        mentionAnswers: 20,
        citationAnswers: 10,
        positionFactor: 0.5,
      }),
    );
    // A competitor divides by the brand's answers that day (shared denominator).
    expect(points[1].values.c1).toBe(
      computeAiVisibilityScore({
        answers: 80,
        mentionAnswers: 20,
        citationAnswers: 0,
        positionFactor: 1,
      }),
    );
    // Not in the day's competitor list: tracked, but not visible.
    expect(points[0].values.c1).toBe(0);
    // Same axis key as the rolling points.
    expect(points[0].date).toBe(
      new Date('2026-09-15T00:00:00').toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      }),
    );
  });

  it('flags days under the low-sample threshold', () => {
    const points = dailyTrendPoints(
      [row('2026-09-15', LOW_SAMPLE_ANSWERS - 1), row('2026-09-16', LOW_SAMPLE_ANSWERS)],
      ['you'],
    );
    expect(points.map((p) => p.lowSample)).toEqual([true, false]);
  });

  it('fills days without answers as empty points, so the chart leaves a gap', () => {
    const points = dailyTrendPoints(
      [row('2026-09-15', 30), row('2026-09-16', 0), row('2026-09-18', 30)],
      ['you'],
    );
    expect(points.map((p) => [p.day, p.answers, p.lowSample, p.values])).toEqual([
      ['2026-09-15', 30, false, { you: expect.any(Number) }],
      ['2026-09-16', 0, false, {}],
      ['2026-09-17', 0, false, {}],
      ['2026-09-18', 30, false, { you: expect.any(Number) }],
    ]);
  });

  it('skips the warm-up rows before the display range, and empty leading or trailing days', () => {
    const points = dailyTrendPoints(
      [row('2026-09-14', 30), row('2026-09-15', 0), row('2026-09-16', 30), row('2026-09-17', 0)],
      ['you'],
      '2026-09-15T00:00:00.000Z',
    );
    expect(points.map((p) => p.day)).toEqual(['2026-09-16']);
  });

  it('crosses month ends day by day', () => {
    const points = dailyTrendPoints([row('2026-09-29', 30), row('2026-10-02', 30)], ['you']);
    expect(points.map((p) => p.day)).toEqual([
      '2026-09-29',
      '2026-09-30',
      '2026-10-01',
      '2026-10-02',
    ]);
  });

  it('has no points without answers', () => {
    expect(dailyTrendPoints([], ['you'])).toEqual([]);
    expect(dailyTrendPoints([row('2026-09-15', 0)], ['you'])).toEqual([]);
  });
});

describe('trend view preference', () => {
  const memory = () => {
    const store = new Map<string, string>();
    return {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
  };

  it('defaults to Rolling and remembers Daily', () => {
    const storage = memory();
    expect(readTrendView(storage)).toBe('rolling');
    writeTrendView('daily', storage);
    expect(storage.getItem(TREND_VIEW_KEY)).toBe('daily');
    expect(readTrendView(storage)).toBe('daily');
  });

  it('falls back to Rolling on unknown values, no storage or blocked storage', () => {
    expect(readTrendView({ getItem: () => 'weekly' })).toBe('rolling');
    expect(readTrendView(null)).toBe('rolling');
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readTrendView(blocked)).toBe('rolling');
    expect(() => writeTrendView('daily', blocked)).not.toThrow();
  });
});
