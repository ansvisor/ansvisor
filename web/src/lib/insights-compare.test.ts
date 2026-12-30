import { describe, expect, it } from 'vitest';
import {
  comparedFigures,
  comparedLine,
  comparePeriods,
  compareState,
  perDay,
  prevScale,
  yearBefore,
} from './insights-compare';
import {
  samePromptChanges,
  type SamePromptComparison,
  type SamePromptTotals,
} from './insights-same-prompts';

const week = { dayFrom: '2026-12-22', dayTo: '2026-12-28' };

const totals = (over: Partial<SamePromptTotals> = {}): SamePromptTotals => ({
  answers: 100,
  mention_answers: 50,
  citation_answers: 20,
  position_factor: 0.5,
  total_mentions: 70,
  total_citations: 35,
  positive_count: 30,
  mentioning_answers: 50,
  negative_count: 10,
  sum_position: 100,
  position_count: 50,
  first_place_answers: 20,
  citation_links: 350,
  visible_prompts: 6,
  competitor_mentions: 70,
  by_competitor: [],
  ...over,
});
const same = (over: Partial<SamePromptComparison> = {}): SamePromptComparison => ({
  samePrompts: 10,
  newPrompts: 2,
  droppedPrompts: 1,
  rankComplete: true,
  cur: totals(),
  prev: totals(),
  ...over,
});

describe('the periods compared', () => {
  it('are the same days a year before', () => {
    expect(comparePeriods(week, { kind: 'year' })).toEqual({
      cur: week,
      prev: { dayFrom: '2025-12-22', dayTo: '2025-12-28' },
    });
    expect(yearBefore('2028-02-29')).toBe('2027-02-28');
  });

  it('are any earlier days, of any length', () => {
    const periods = comparePeriods(week, {
      kind: 'custom',
      dayFrom: '2026-11-01',
      dayTo: '2026-11-14',
    })!;
    expect(periods.prev).toEqual({ dayFrom: '2026-11-01', dayTo: '2026-11-14' });
    expect(perDay(periods)).toBe(true);
    expect(prevScale(periods)).toBe(0.5);
  });

  it('are none without a choice, for All time, or for days that aren’t an earlier period', () => {
    const custom = (dayFrom: string, dayTo: string) =>
      comparePeriods(week, { kind: 'custom', dayFrom, dayTo });
    expect(comparePeriods(week, null)).toBeNull();
    expect(comparePeriods({}, { kind: 'year' })).toBeNull();
    expect(comparePeriods(undefined, { kind: 'year' })).toBeNull();
    // Overlapping the range, the wrong way round, and not days at all.
    expect(custom('2026-12-01', '2026-12-22')).toBeNull();
    expect(custom('2026-11-14', '2026-11-01')).toBeNull();
    expect(custom('2026-02-30', '2026-03-05')).toBeNull();
    expect(custom("2026-01-01' or 1=1", '2026-03-05')).toBeNull();
  });
});

describe('what the comparison can say', () => {
  it('tells no data, no shared prompts and a failed read apart', () => {
    expect(compareState(same())).toBe('ok');
    expect(compareState(same({ samePrompts: 0, droppedPrompts: 0 }))).toBe('noData');
    expect(compareState(same({ samePrompts: 0, droppedPrompts: 4 }))).toBe('noShared');
    expect(compareState(null)).toBe('unready');
  });

  it('has no figures at all without data, rather than zeros', () => {
    const periods = comparePeriods(week, { kind: 'year' })!;
    expect(comparedFigures(same({ samePrompts: 0, droppedPrompts: 0 }), periods)).toEqual({});
  });

  it('gives both periods’ figures on the shared prompts', () => {
    const periods = comparePeriods(week, { kind: 'year' })!;
    const figures = comparedFigures(
      same({ prev: totals({ total_mentions: 35, citation_answers: 10, visible_prompts: 4 }) }),
      periods,
    );
    expect(figures.mentions).toEqual({ as: 'count', cur: 70, prev: 35, change: 35 });
    expect(figures.citationRate).toMatchObject({ cur: 20, prev: 10, change: 10 });
    expect(figures.coverage).toMatchObject({ cur: 60, prev: 40, change: 20 });
    expect(figures.trackedPrompts).toBeUndefined();
  });

  it('leaves out a figure one period has none of, and ranks from before they were kept', () => {
    const periods = comparePeriods(week, { kind: 'year' })!;
    const figures = comparedFigures(
      same({ rankComplete: false, prev: totals({ sum_position: 0, position_count: 0 }) }),
      periods,
    );
    expect(figures.avgPosition).toBeUndefined();
    expect(figures.firstPlace).toBeUndefined();
  });

  it('compares counts by daily averages when the lengths differ, and rates as they are', () => {
    const periods = comparePeriods(week, {
      kind: 'custom',
      dayFrom: '2026-11-01',
      dayTo: '2026-11-14',
    })!;
    // Twice the days, twice the counts: nothing changed.
    const twice = same({
      prev: totals({
        answers: 200,
        mention_answers: 100,
        citation_answers: 40,
        total_mentions: 140,
        total_citations: 70,
      }),
    });
    const figures = comparedFigures(twice, periods);
    expect(figures.mentions).toEqual({ as: 'count', cur: 10, prev: 10, change: 0 });
    expect(figures.citationRate).toMatchObject({ cur: 20, prev: 20 });
    expect(samePromptChanges(twice, prevScale(periods))).toMatchObject({
      mentionsChange: 0,
      citationsChange: 0,
    });
  });
});

describe('the other period’s line', () => {
  it('ends where the range ends and is empty on days without answers', () => {
    const periods = comparePeriods(week, {
      kind: 'custom',
      dayFrom: '2026-11-01',
      dayTo: '2026-11-03',
    })!;
    const line = comparedLine(periods, ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'], {
      points: [
        { day: '2026-11-01', values: { you: 10, c1: 90 } },
        { day: '2026-11-03', values: { you: 30 } },
      ],
      daily: [{ day: '2026-11-03', values: { you: 40 } }],
    });
    expect(line).toEqual([
      { day: '2026-12-25', rolling: null, daily: null },
      { day: '2026-12-26', rolling: 10, daily: null },
      { day: '2026-12-27', rolling: null, daily: null },
      { day: '2026-12-28', rolling: 30, daily: 40 },
    ]);
  });
});
