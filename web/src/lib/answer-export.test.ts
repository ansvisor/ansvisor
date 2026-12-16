import { describe, expect, it } from 'vitest';
import { daysBetween, exportRangeDays, isOpenExport, rangeProblem } from './answer-export';

/** The export dialog's ranges (00633): the same UTC days the API exports. */

const NOW = new Date('2026-12-15T10:00:00Z');

describe('exportRangeDays', () => {
  it('counts the last days up to today, both included', () => {
    expect(exportRangeDays('7d', { from: '', to: '' }, NOW)).toEqual({
      dayFrom: '2026-12-09',
      dayTo: '2026-12-15',
    });
    expect(exportRangeDays('90d', { from: '', to: '' }, NOW)).toEqual({
      dayFrom: '2026-09-17',
      dayTo: '2026-12-15',
    });
  });

  it('takes last calendar month, across a year', () => {
    expect(exportRangeDays('lastMonth', { from: '', to: '' }, NOW)).toEqual({
      dayFrom: '2026-11-01',
      dayTo: '2026-11-30',
    });
    expect(
      exportRangeDays('lastMonth', { from: '', to: '' }, new Date('2027-01-05T00:00:00Z')),
    ).toEqual({ dayFrom: '2026-12-01', dayTo: '2026-12-31' });
  });

  it('takes a custom range only once both days are picked', () => {
    expect(exportRangeDays('custom', { from: '2026-12-01', to: '' }, NOW)).toBeNull();
    expect(exportRangeDays('custom', { from: '2026-12-01', to: '2026-12-03' }, NOW)).toEqual({
      dayFrom: '2026-12-01',
      dayTo: '2026-12-03',
    });
  });
});

describe('rangeProblem', () => {
  it('says why a range cannot be exported', () => {
    expect(rangeProblem(null, NOW)).toBe('empty');
    expect(rangeProblem({ dayFrom: 'x', dayTo: '2026-12-01' }, NOW)).toBe('empty');
    expect(rangeProblem({ dayFrom: '2026-12-02', dayTo: '2026-12-01' }, NOW)).toBe('order');
    expect(rangeProblem({ dayFrom: '2026-09-01', dayTo: '2026-12-02' }, NOW)).toBe('tooLong');
    expect(rangeProblem({ dayFrom: '2026-12-16', dayTo: '2026-12-20' }, NOW)).toBe('future');
  });

  it('takes 92 days, and every preset', () => {
    expect(daysBetween('2026-09-01', '2026-12-01')).toBe(92);
    expect(rangeProblem({ dayFrom: '2026-09-01', dayTo: '2026-12-01' }, NOW)).toBeNull();
    expect(rangeProblem({ dayFrom: '2026-09-01', dayTo: '2026-12-02' }, NOW)).toBe('tooLong');
    for (const range of ['7d', '30d', 'lastMonth', '90d'] as const) {
      expect(rangeProblem(exportRangeDays(range, { from: '', to: '' }, NOW), NOW)).toBeNull();
    }
  });
});

it('reads queued and running as open', () => {
  expect(isOpenExport('queued')).toBe(true);
  expect(isOpenExport('running')).toBe(true);
  expect(isOpenExport('ready')).toBe(false);
});
