import { describe, expect, it } from 'vitest';
import { resolve } from '../../config/action-engine.js';
import { decayRule, fillDays, pageDecay } from './decay.js';

/**
 * The Action Center's copy of Citations › Decay's rule (#3648): the same
 * cases as web/src/lib/citations/decay.test.ts, so the two agree.
 */

const RULE = decayRule(resolve().library);
const START = Date.parse('2026-11-23T00:00:00Z');
const dayAt = (i) => new Date(START + i * 86_400_000).toISOString().slice(0, 10);

function period(series, answers = 10) {
  const days = series.map((c, i) => ({ day: dayAt(i), answers: c === null ? 0 : answers }));
  const cited = new Map();
  series.forEach((c, i) => {
    if (c) cited.set(dayAt(i), c);
  });
  return { days, cited };
}

describe('pageDecay (server copy)', () => {
  it('uses the thresholds Citations › Decay uses', () => {
    expect(RULE).toEqual({
      windowDays: 7,
      minPeakCitations: 5,
      minPeakDays: 3,
      minDecline: 0.5,
      newPageDays: 14,
    });
  });

  it('is no loss when the platform only cites fewer pages', () => {
    const { days, cited } = period([...Array(21).fill(6), ...Array(7).fill(2)]);
    const at = (share) =>
      new Map([...cited].map(([day, n]) => [day, day >= dayAt(21) ? n : n * share]));
    expect(pageDecay(days, cited, RULE)?.status).toBe('fading');
    expect(pageDecay(days, cited, RULE, at(1 / 3))).toBeNull();
    expect(pageDecay(days, cited, RULE, at(0.8))).toMatchObject({
      peakCitations: 42,
      nowCitations: 14,
    });
  });

  it('finds a page that stopped being cited', () => {
    const { days, cited } = period([
      1, 1, 1, 1, 1, 1, 1, 2, 3, 2, 4, 3, 2, 3, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(pageDecay(days, cited, RULE)).toEqual({
      status: 'stopped',
      peakDay: dayAt(10),
      peakCitations: 19,
      nowCitations: 0,
      lastCited: dayAt(15),
      decline: 1,
      days: 5,
    });
  });

  it('calls a page still cited at half its rate or less fading', () => {
    const { days, cited } = period([...Array(7).fill(2), ...Array(7).fill(1), 1, 0, 1, 0, 1, 0, 1]);
    expect(pageDecay(days, cited, RULE)?.status).toBe('fading');
  });

  it('skips days without a run, and compares rates', () => {
    const gaps = period([...Array(14).fill(2), 2, null, null, null, null, null, 2, 2, 2, 2, 2, 2]);
    expect(pageDecay(gaps.days, gaps.cited, RULE)).toBeNull();

    const base = period(Array(21).fill(4), 20);
    const days = base.days.map((d, i) => (i >= 14 ? { ...d, answers: 5 } : d));
    const cited = new Map(base.cited);
    for (let i = 14; i < 21; i += 1) cited.set(dayAt(i), 1);
    expect(pageDecay(days, cited, RULE)).toBeNull();
  });

  it('does not take added prompts for a fall', () => {
    // 3 a day all along; the answers go from 20 to 160 a day in the last week.
    const { days, cited } = period(Array(28).fill(3), 20);
    const grown = days.map((d, i) => (i >= 21 ? { ...d, answers: 160 } : d));
    expect(pageDecay(grown, cited, RULE)).toBeNull();
    // A page that did stop is still found.
    const gone = new Map([...cited].filter(([day]) => day < dayAt(21)));
    expect(pageDecay(grown, gone, RULE)?.status).toBe('stopped');
  });

  it('needs 5 citations on 3 days, and leaves new pages and short periods alone', () => {
    const twoDays = period([3, 0, 0, 3, 0, 0, 0, ...Array(14).fill(0)]);
    expect(pageDecay(twoDays.days, twoDays.cited, RULE)).toBeNull();
    const fresh = period([...Array(8).fill(0), 3, 3, 3, 3, ...Array(9).fill(0)]);
    expect(pageDecay(fresh.days, fresh.cited, RULE)).toBeNull();
    const short = period([3, 3, 3, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(pageDecay(short.days, short.cited, RULE)).toBeNull();
  });
});

describe('fillDays (server copy)', () => {
  it('lists every calendar day', () => {
    expect(fillDays('2026-12-01', '2026-12-02', [{ day: '2026-12-02', answers: 4 }])).toEqual([
      { day: '2026-12-01', answers: 0 },
      { day: '2026-12-02', answers: 4 },
    ]);
  });
});
