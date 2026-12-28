import { describe, expect, it } from 'vitest';
import {
  atLeastCount,
  changeFrom,
  changeWords,
  countChange,
  namedRate,
  rateSamples,
  arrowChange,
  formatWindowBound,
  lowerIsGood,
  signedChange,
  signedValue,
  upIsGood,
} from './kpi-format';

describe('KPI card formatting', () => {
  it('writes changes with a sign, and no change as ±0', () => {
    expect(signedChange(1.5)).toBe('+1.5');
    expect(signedChange(-3.2)).toBe('−3.2');
    expect(signedChange(0)).toBe('±0');
  });

  it('writes a zero value as 0, not as a change', () => {
    expect(signedValue(34)).toBe('+34');
    expect(signedValue(-6)).toBe('−6');
    expect(signedValue(0)).toBe('0');
  });

  it('colours a rise good and a fall bad on most cards', () => {
    expect(upIsGood(18, { percent: true })).toEqual({ text: '+18%', tone: 'good' });
    expect(upIsGood(-4)).toEqual({ text: '−4', tone: 'bad' });
    expect(upIsGood(0, { percent: true })).toEqual({ text: '±0', tone: 'neutral' });
    expect(upIsGood(null)).toBeNull();
  });

  it('writes every number in the UI’s locale (VIS-005)', () => {
    expect(signedChange(-1234.5, 'tr')).toBe('−1.234,5');
    expect(upIsGood(18.5, { percent: true, locale: 'tr' })?.text).toBe('+%18,5');
    expect(lowerIsGood(-0.3, 'tr')?.text).toBe('↑0,3');
    expect(arrowChange(4.1, 'tr')?.text).toBe('↑ 4,1');
    expect(formatWindowBound('2026-08-16', 'tr')).toBe('16 Ağu 2026');
  });

  it('reads a lower Avg. position as an improvement', () => {
    expect(lowerIsGood(-0.3)).toEqual({ text: '↑0.3', tone: 'good' });
    expect(lowerIsGood(0.5)).toEqual({ text: '↓0.5', tone: 'bad' });
    expect(lowerIsGood(0)).toEqual({ text: '±0', tone: 'neutral' });
  });

  it('writes a leaderboard change with an arrow', () => {
    expect(arrowChange(4.1)).toEqual({ text: '↑ 4.1', tone: 'good' });
    expect(arrowChange(-1.06)).toEqual({ text: '↓ 1.1', tone: 'bad' });
    expect(arrowChange(0)).toEqual({ text: '±0', tone: 'neutral' });
    expect(arrowChange(null)).toBeNull();
  });

  it('takes each rate over its own answers (VIS-005)', () => {
    const samples = rateSamples({ totalResults: 300, mentioningResults: 6, positionedResults: 4 });
    expect(samples.visibility).toEqual({ count: 300, of: 'all' });
    expect(samples.citationRate).toEqual({ count: 300, of: 'all' });
    // Net sentiment and Avg. position can be a low sample in a full period.
    expect(samples.netSentiment).toEqual({ count: 6, of: 'named' });
    expect(samples.avgPosition).toEqual({ count: 4, of: 'placed' });
  });

  it('labels whole-day windows by their UTC days', () => {
    // A day-only bound is the UTC day itself, whatever the viewer's zone.
    expect(formatWindowBound('2026-08-16')).toBe('Aug 16, 2026');
  });

  /** Tracked AI answers is never an exact number (owner, 14 Dec 2026). */
  it('writes a count rounded down to two figures, with "+" when anything was cut', () => {
    expect(atLeastCount(19_200)).toBe('19K+');
    expect(atLeastCount(19_999)).toBe('19K+');
    expect(atLeastCount(1_672)).toBe('1.6K+');
    expect(atLeastCount(24_310)).toBe('24K+');
    expect(atLeastCount(250_412)).toBe('250K+');
    expect(atLeastCount(1_234_567)).toBe('1.2M+');
    expect(atLeastCount(337)).toBe('330+');
    // Already round, or under 100: as it is.
    expect(atLeastCount(19_000)).toBe('19K');
    expect(atLeastCount(99)).toBe('99');
    expect(atLeastCount(0)).toBe('0');
    // In the UI's language.
    expect(atLeastCount(19_200, 'tr')).toBe('19\u00a0bin+');
  });
});

/** Plain numbers instead of "pts" (#3815): both numbers, or how many, never a difference in points. */
describe('changes in plain numbers', () => {
  const words = changeWords(
    (key, v = {}) =>
      ({
        from: `${v.direction} from ${v.value}`,
        arrow: `${v.direction === 'up' ? '↑' : '↓'} from ${v.value}`,
        was: `was ${v.value}`,
        more: `${v.value} more`,
        fewer: `${v.value} fewer`,
        same: 'about the same',
      })[key]!,
  );

  it('writes a score or a share as where it came from', () => {
    expect(changeFrom(12, 1.2, words)).toEqual({ text: 'up from 10.8', tone: 'good' });
    expect(changeFrom(18, -6, words, { percent: true })).toEqual({
      text: 'down from 24%',
      tone: 'bad',
    });
    expect(changeFrom(12, 1.2, words, { arrow: true })?.text).toBe('↑ from 10.8');
    expect(changeFrom(12, 1.2, words, { locale: 'tr' })?.text).toBe('up from 10,8');
    expect(changeFrom(null, 1, words)).toBeNull();
    expect(changeFrom(12, null, words)).toBeNull();
  });

  it('reads a change under 1 either way as about the same', () => {
    expect(changeFrom(12, 0.4, words)).toEqual({ text: 'about the same', tone: 'neutral' });
    expect(changeFrom(12, -0.9, words)).toEqual({ text: 'about the same', tone: 'neutral' });
    expect(changeFrom(12, 1, words)?.text).toBe('up from 11');
  });

  it('in a narrow column, always says what it was', () => {
    expect(changeFrom(60, 10, words, { percent: true, short: true })).toEqual({
      text: 'was 50%',
      tone: 'good',
    });
    expect(changeFrom(50, 0, words, { percent: true, short: true })).toEqual({
      text: 'was 50%',
      tone: 'neutral',
    });
  });

  it('writes a count as how many more or fewer, short as the card', () => {
    expect(countChange(2300, 4000, words)).toEqual({ text: '1.7K fewer', tone: 'bad' });
    expect(countChange(340, 303, words)).toEqual({ text: '37 more', tone: 'good' });
    expect(countChange(340, 340, words)).toEqual({ text: 'about the same', tone: 'neutral' });
    expect(countChange(340, null, words)).toBeNull();
  });

  it('says how often AI names the brand', () => {
    expect(namedRate(20, 100)).toEqual({ kind: 'oneIn', n: '5' });
    expect(namedRate(64, 100)).toEqual({ kind: 'share', share: '64%' });
    expect(namedRate(0, 100)).toBeNull();
    expect(namedRate(3, 0)).toBeNull();
  });
});
