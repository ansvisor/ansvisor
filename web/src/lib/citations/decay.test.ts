import { describe, expect, it } from 'vitest';
import {
  compareDecay,
  dailySeries,
  decayDayWindow,
  fillDays,
  hasEnoughTrackingDays,
  pageDecay,
  type DecayDay,
  type DecayResult,
} from './decay';

const START = Date.parse('2026-11-23T00:00:00Z');
const dayAt = (i: number) => new Date(START + i * 86_400_000).toISOString().slice(0, 10);

/**
 * A period from per-day citations: a number is that day's citations on a day
 * with `answers` answers, `null` a day without a tracking run.
 */
function period(series: (number | null)[], answers = 10) {
  const days: DecayDay[] = series.map((c, i) => ({
    day: dayAt(i),
    answers: c === null ? 0 : answers,
  }));
  const cited = new Map<string, number>();
  series.forEach((c, i) => {
    if (c) cited.set(dayAt(i), c);
  });
  return { days, cited };
}

describe('pageDecay', () => {
  it('finds a page that stopped being cited, with its peak and last day', () => {
    const { days, cited } = period([
      1,
      1,
      1,
      1,
      1,
      1,
      1, // week 1: 7
      2,
      3,
      2,
      4,
      3,
      2,
      3, // week 2: 19, the peak
      1,
      1,
      0,
      0,
      0,
      0,
      0, // week 3
      0,
      0,
      0,
      0,
      0,
      0,
      0, // week 4: none
    ]);
    const r = pageDecay(days, cited)!;
    expect(r.status).toBe('stopped');
    expect(r.peakDay).toBe(dayAt(10));
    expect(r.lastCited).toBe(dayAt(15));
    expect(r.nowCitations).toBe(0);
    expect(r.decline).toBe(1);
    expect(r.days).toBe(5);
  });

  it('calls a page still cited at less than half its peak rate fading', () => {
    const { days, cited } = period([
      2,
      2,
      2,
      2,
      2,
      2,
      2, // peak: 14
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      1,
      0,
      1,
      0,
      1, // now: 4
    ]);
    const r = pageDecay(days, cited)!;
    expect(r.status).toBe('fading');
    expect(r.peakCitations).toBe(14);
    expect(r.nowCitations).toBe(4);
    expect(r.decline).toBeCloseTo(1 - 4 / 14);
    expect(r.days).toBe(20 - 6);
  });

  it('leaves out a fall smaller than half', () => {
    const { days, cited } = period([...Array(7).fill(2), ...Array(7).fill(2), ...Array(7).fill(1)]);
    expect(pageDecay(days, cited)).not.toBeNull();
    const { days: d2, cited: c2 } = period([
      ...Array(7).fill(2),
      ...Array(7).fill(2),
      2,
      1,
      2,
      1,
      2,
      1,
      2,
    ]);
    expect(pageDecay(d2, c2)).toBeNull();
  });

  it('skips days without a tracking run instead of counting them as zero', () => {
    // The last week has no runs at all but two days: those still cite at the peak rate.
    const { days, cited } = period([
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      2,
      null,
      null,
      null,
      null,
      null,
      2,
      2,
      2,
      2,
      2,
      2,
    ]);
    expect(pageDecay(days, cited)).toBeNull();
  });

  it('does not take added prompts for a fall', () => {
    // 3 a day all along; the answers go from 20 to 160 a day in the last week.
    const { days, cited } = period(Array(28).fill(3), 20);
    const grown = days.map((d, i) => (i >= 21 ? { ...d, answers: 160 } : d));
    expect(pageDecay(grown, cited)).toBeNull();
    // A page that did stop is still found.
    const gone = new Map([...cited].filter(([day]) => day < dayAt(21)));
    expect(pageDecay(grown, gone)?.status).toBe('stopped');
  });

  it('compares rates, so fewer answers is not a decline', () => {
    const peak = period([...Array(7).fill(4), ...Array(14).fill(4)], 20);
    const days = peak.days.map((d, i) => (i >= 14 ? { ...d, answers: 5 } : d));
    const cited = new Map(peak.cited);
    for (let i = 14; i < 21; i += 1) cited.set(dayAt(i), 1);
    // 4/20 a day before, 1/5 a day now: the same rate.
    expect(pageDecay(days, cited)).toBeNull();
  });

  it('needs 5 citations on 3 days in the peak window', () => {
    // 6 citations, but on two days only.
    const twoDays = period([3, 0, 0, 3, 0, 0, 0, ...Array(14).fill(0)]);
    expect(pageDecay(twoDays.days, twoDays.cited)).toBeNull();
    // 4 citations on 4 days.
    const fewer = period([1, 1, 1, 1, 0, 0, 0, ...Array(14).fill(0)]);
    expect(pageDecay(fewer.days, fewer.cited)).toBeNull();
    // 5 on 3 days is enough.
    const enough = period([2, 2, 1, 0, 0, 0, 0, ...Array(14).fill(0)]);
    expect(pageDecay(enough.days, enough.cited)?.status).toBe('stopped');
  });

  it('does not judge a new page', () => {
    // First cited 13 tracking days before the end.
    const { days, cited } = period([...Array(8).fill(0), 3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(pageDecay(days, cited)).toBeNull();
  });

  it('needs two whole windows of tracking days', () => {
    const { days, cited } = period([3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(hasEnoughTrackingDays(days)).toBe(false);
    expect(pageDecay(days, cited)).toBeNull();
  });

  it('never takes the peak from the latest window', () => {
    // Cited only in the latest week: a rise, not a decline.
    const { days, cited } = period([...Array(14).fill(0), 3, 3, 3, 3, 3, 3, 3]);
    expect(pageDecay(days, cited)).toBeNull();
  });

  it('does not count a one-day spike as a peak', () => {
    const { days, cited } = period([0, 0, 0, 9, 0, 0, 0, ...Array(14).fill(0)]);
    expect(pageDecay(days, cited)).toBeNull();
  });

  it('reads days in any order', () => {
    const { days, cited } = period([...Array(7).fill(2), ...Array(14).fill(0)]);
    expect(pageDecay([...days].reverse(), cited)?.peakDay).toBe(dayAt(6));
  });

  it('is no fall when the platform only cites fewer pages', () => {
    const { days, cited } = period([
      ...Array(14).fill(6),
      ...Array(7).fill(6),
      ...Array(7).fill(2),
    ]);
    const at = (share: number) =>
      new Map([...cited].map(([day, n]) => [day, day >= dayAt(21) ? n : n * share]));
    expect(pageDecay(days, cited)?.status).toBe('fading');
    // A third of the links an answer now: the page keeps its place.
    expect(pageDecay(days, cited, at(1 / 3))).toBeNull();
    // It lost more than its platform did; the numbers stay the ones counted.
    expect(pageDecay(days, cited, at(0.8))).toMatchObject({ peakCitations: 42, nowCitations: 14 });
    // Too few citations at today's level to say anything.
    expect(pageDecay(days, cited, at(0.05))).toBeNull();
  });
});

describe('fillDays', () => {
  it('lists every calendar day, with no answers where the read had none', () => {
    expect(fillDays('2026-12-01', '2026-12-03', [{ day: '2026-12-02', answers: 4 }])).toEqual([
      { day: '2026-12-01', answers: 0 },
      { day: '2026-12-02', answers: 4 },
      { day: '2026-12-03', answers: 0 },
    ]);
  });
});

describe('compareDecay', () => {
  const r = (status: DecayResult['status'], peak: number, now: number): DecayResult => ({
    status,
    peakDay: '2026-12-01',
    peakCitations: peak,
    nowCitations: now,
    lastCited: '2026-12-02',
    decline: 1,
    days: 1,
  });
  it('lists stopped pages first, then by citations lost', () => {
    const list = [r('fading', 40, 5), r('stopped', 6, 0), r('stopped', 19, 0)].sort(compareDecay);
    expect(list.map((x) => x.peakCitations)).toEqual([19, 6, 40]);
  });
});

describe('decayDayWindow', () => {
  const now = new Date('2026-12-23T10:00:00Z');
  it('widens 24h and 7d to 28 days', () => {
    expect(decayDayWindow({ datePreset: '7d' }, now)).toEqual({
      dayFrom: '2026-11-26',
      dayTo: '2026-12-23',
      adjusted: 'widened',
    });
    expect(decayDayWindow({ datePreset: '24h' }, now).adjusted).toBe('widened');
  });
  it('keeps 30d and 90d, and caps All time at 90 days', () => {
    expect(decayDayWindow({ datePreset: '30d' }, now)).toEqual({
      dayFrom: '2026-11-24',
      dayTo: '2026-12-23',
      adjusted: null,
    });
    expect(decayDayWindow({ datePreset: '90d' }, now).dayFrom).toBe('2026-09-25');
    expect(decayDayWindow({ datePreset: 'all' }, now)).toEqual({
      dayFrom: '2026-09-25',
      dayTo: '2026-12-23',
      adjusted: 'capped',
    });
  });
  it('reads a custom range as whole days', () => {
    expect(
      decayDayWindow(
        { datePreset: 'custom', dateFrom: '2026-10-01T00:00:00Z', dateTo: '2026-11-15T23:00:00Z' },
        now,
      ),
    ).toEqual({ dayFrom: '2026-10-01', dayTo: '2026-11-15', adjusted: null });
  });
});

describe('dailySeries', () => {
  it('gives null for days without a run', () => {
    const days = [
      { day: '2026-12-01', answers: 3 },
      { day: '2026-12-02', answers: 0 },
      { day: '2026-12-03', answers: 3 },
    ];
    expect(dailySeries(days, new Map([['2026-12-01', 2]]), 3)).toEqual([2, null, 0]);
  });
});
