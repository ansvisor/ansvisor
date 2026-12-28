import { describe, expect, it } from 'vitest';
import { getDateRange } from '@/lib/date-range';
import { presetPeriod, wholeDayPeriod } from './period';

const NOW = new Date('2026-12-28T00:59:00Z');

describe('presetPeriod', () => {
  it.each(['7d', '30d', '90d'] as const)('covers the days Overview does for %s', (preset) => {
    const { dateFrom, dateTo } = presetPeriod(preset, NOW);
    const overview = getDateRange(preset, { from: '', to: '' }, NOW).days;
    expect(wholeDayPeriod(dateFrom, dateTo).days).toEqual(overview);
  });

  it('ends with today and has as many days as it says', () => {
    expect(presetPeriod('7d', NOW)).toEqual({
      dateFrom: '2026-12-22T00:00:00.000Z',
      dateTo: '2026-12-28T23:59:59.999Z',
    });
  });
});

describe('wholeDayPeriod', () => {
  it('widens a period that starts or ends inside a day to those days', () => {
    expect(wholeDayPeriod('2026-12-21T00:59:00.000Z', '2026-12-28T00:59:00.000Z')).toEqual({
      dateFrom: '2026-12-21T00:00:00.000Z',
      dateTo: '2026-12-28T23:59:59.999Z',
      days: { dayFrom: '2026-12-21', dayTo: '2026-12-28' },
    });
  });

  it("keeps a bare last day whole, as Chat's report tool gives it", () => {
    expect(wholeDayPeriod('2026-10-01', '2026-10-07').dateTo).toBe('2026-10-07T23:59:59.999Z');
  });

  it('refuses a period it cannot read', () => {
    expect(() => wholeDayPeriod('', '2026-10-07')).toThrow('needs a period');
    expect(() => wholeDayPeriod('soon', '2026-10-07')).toThrow('needs a period');
  });
});
