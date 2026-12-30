import { describe, expect, it } from 'vitest';
import { pageRise, type RiseWeeks } from './rise';

const DAYS = Array.from({ length: 28 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const weeks: RiseWeeks = {
  prevFrom: '2026-12-15',
  nowFrom: '2026-12-22',
};
/** The page's citations a day, by week, oldest first. */
const cited = (...perDay: number[]) =>
  new Map(DAYS.map((day, i) => [day, perDay[Math.floor(i / 7)]] as const).filter(([, n]) => n > 0));

/** Its level as counted, unless a platform cites more than it did. */
const rise = (days: Map<string, number>, share = 1) => {
  const now = [...days].reduce((sum, [day, n]) => (day >= weeks.nowFrom ? sum + n : sum), 0);
  return pageRise(DAYS, days, weeks, now * share);
};

describe('pageRise', () => {
  it('lists a page cited twice as much as the week before', () => {
    expect(rise(cited(1, 1, 1, 2))).toEqual({
      status: 'rising',
      now: 14,
      prev: 7,
    });
    expect(rise(cited(1, 1, 2, 3))).toBeNull();
  });

  it('compares with the week before, not the weakest one', () => {
    // Up from nothing in the first week, but falling again.
    expect(rise(cited(0, 1, 5, 4))).toBeNull();
  });

  it('says new for a page nothing cited earlier, and recovering for one below its old level', () => {
    expect(rise(cited(0, 0, 0, 2))?.status).toBe('new');
    expect(rise(cited(9, 9, 1, 4))?.status).toBe('recovering');
    expect(rise(cited(1, 0, 0, 2))).toEqual({
      status: 'rising',
      now: 14,
      prev: 0,
    });
  });

  it('needs 5 citations on 3 days', () => {
    expect(rise(new Map([['2026-12-28', 20]]))).toBeNull();
    const four = new Map([
      ['2026-12-23', 1],
      ['2026-12-24', 1],
      ['2026-12-25', 2],
    ]);
    expect(rise(four)).toBeNull();
  });

  it('is no rise when the platform only cites more pages', () => {
    // Three times the citations, from a platform giving three times as many.
    expect(rise(cited(1, 1, 1, 3), 1 / 3)).toBeNull();
    expect(rise(cited(1, 1, 1, 6), 1 / 3)?.now).toBe(42);
    expect(rise(cited(0, 0, 0, 1), 1 / 3)).toBeNull();
  });
});
