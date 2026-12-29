import { describe, expect, it } from 'vitest';
import { pageRise, type RiseWeeks } from './rise';

const DAYS = Array.from({ length: 28 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const weeks: RiseWeeks = {
  prevFrom: '2026-12-15',
  nowFrom: '2026-12-22',
  prevAnswers: 700,
  nowAnswers: 700,
};
/** The page's citations a day, by week, oldest first. */
const cited = (...perDay: number[]) =>
  new Map(DAYS.map((day, i) => [day, perDay[Math.floor(i / 7)]] as const).filter(([, n]) => n > 0));

describe('pageRise', () => {
  it('lists a page cited twice as much as the week before', () => {
    expect(pageRise(DAYS, cited(1, 1, 1, 2), weeks)).toEqual({
      status: 'rising',
      now: 14,
      prev: 7,
    });
    expect(pageRise(DAYS, cited(1, 1, 2, 3), weeks)).toBeNull();
  });

  it('compares with the week before, not the weakest one', () => {
    // Up from nothing in the first week, but falling again.
    expect(pageRise(DAYS, cited(0, 1, 5, 4), weeks)).toBeNull();
  });

  it('says new for a page nothing cited earlier, and recovering for one below its old level', () => {
    expect(pageRise(DAYS, cited(0, 0, 0, 2), weeks)?.status).toBe('new');
    expect(pageRise(DAYS, cited(9, 9, 1, 4), weeks)?.status).toBe('recovering');
    expect(pageRise(DAYS, cited(1, 0, 0, 2), weeks)).toEqual({
      status: 'rising',
      now: 14,
      prev: 0,
    });
  });

  it('needs 5 citations on 3 days', () => {
    expect(pageRise(DAYS, new Map([['2026-12-28', 20]]), weeks)).toBeNull();
    const four = new Map([
      ['2026-12-23', 1],
      ['2026-12-24', 1],
      ['2026-12-25', 2],
    ]);
    expect(pageRise(DAYS, four, weeks)).toBeNull();
  });

  it('is no rise when only the answers grew', () => {
    // Twice the citations from three times the answers.
    expect(pageRise(DAYS, cited(1, 1, 1, 2), { ...weeks, nowAnswers: 2100 })).toBeNull();
  });
});
