import { describe, expect, it } from 'vitest';
import { rollupDayWindow, runDayWindow, withOutOfRunAnswers } from './rollup-window';

const NOW = new Date('2026-10-08T21:00:00Z');

describe('rollupDayWindow', () => {
  it('counts today in the 7, 30 and 90 day windows', () => {
    expect(rollupDayWindow({ datePreset: '7d' }, NOW)).toEqual({
      dayFrom: '2026-10-02',
      dayTo: '2026-10-08',
    });
    expect(rollupDayWindow({ datePreset: '30d' }, NOW)).toEqual({
      dayFrom: '2026-09-09',
      dayTo: '2026-10-08',
    });
    expect(rollupDayWindow({ datePreset: '90d' }, NOW)).toEqual({
      dayFrom: '2026-07-11',
      dayTo: '2026-10-08',
    });
  });

  it('leaves all time unbounded', () => {
    expect(rollupDayWindow({ datePreset: 'all' }, NOW)).toEqual({});
  });

  it('takes the days of a custom range', () => {
    expect(
      rollupDayWindow({ datePreset: 'custom', dateFrom: '2026-09-01', dateTo: '2026-09-15' }, NOW),
    ).toEqual({ dayFrom: '2026-09-01', dayTo: '2026-09-15' });
    expect(rollupDayWindow({ datePreset: 'custom', dateFrom: '2026-09-01' }, NOW)).toEqual({
      dayFrom: '2026-09-01',
      dayTo: undefined,
    });
  });

  it('asks for the latest run on the 24h view', () => {
    expect(rollupDayWindow({ datePreset: '24h' }, NOW)).toBe('latest-run');
  });

  it('sends a prompt filter to the raw functions', () => {
    expect(rollupDayWindow({ datePreset: '30d', promptIds: ['p1'] }, NOW)).toBeNull();
    expect(rollupDayWindow({ datePreset: '30d', promptIds: [] }, NOW)).not.toBeNull();
  });
});

describe('runDayWindow', () => {
  it('spans a run that crossed UTC midnight', () => {
    expect(
      runDayWindow({ started_at: '2026-10-07T23:40:00Z', completed_at: '2026-10-08T02:10:00Z' }),
    ).toEqual({ dayFrom: '2026-10-07', dayTo: '2026-10-08' });
  });
});

describe('withOutOfRunAnswers', () => {
  const window = {
    anchored: { dateFrom: '2026-10-07T11:04:00Z', dateTo: '2026-10-08T11:04:00Z' },
    runDays: { dayFrom: '2026-10-08', dayTo: '2026-10-08' },
  };

  it('takes in the answers that came after the run', () => {
    expect(withOutOfRunAnswers(window, '2026-10-09T20:00:00Z', null)).toEqual({
      anchored: { dateFrom: window.anchored.dateFrom, dateTo: '2026-10-09T20:00:00Z' },
      runDays: { dayFrom: '2026-10-08', dayTo: '2026-10-09' },
    });
  });

  it('keeps them while the next run streams in, its own day left out', () => {
    const next = '2026-10-09T00:00:00Z';
    expect(withOutOfRunAnswers(window, '2026-10-08T20:00:00Z', next)).toEqual({
      anchored: { dateFrom: window.anchored.dateFrom, dateTo: '2026-10-08T20:00:00Z' },
      runDays: window.runDays,
    });
    // Tracked on the run's own day, before it: that day holds both.
    expect(
      withOutOfRunAnswers(window, '2026-10-09T00:30:00Z', '2026-10-09T01:00:00Z').runDays,
    ).toEqual(window.runDays);
  });
});
