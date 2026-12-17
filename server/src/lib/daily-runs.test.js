import { describe, expect, it } from 'vitest';
import {
  effectiveMaxDailyRuns,
  isRunHour,
  promptRuns,
  runHoursToday,
  runsDueNow,
} from './daily-runs.js';

/** The run hours' UTC times today, as HH:MM. */
const hours = (runs, zone, now = '2026-12-16T10:30:00Z') =>
  runHoursToday(runs, zone, new Date(now)).map((at) => at.toISOString().slice(11, 16));

describe('runs per day (00638)', () => {
  it('spreads a prompt’s runs from 03:00 in its brand’s zone', () => {
    // Istanbul is UTC+3: 03, 15 / 03, 11, 19 / 03, 09, 15, 21 local.
    expect(hours(1, 'Europe/Istanbul')).toEqual(['00:00']);
    expect(hours(2, 'Europe/Istanbul')).toEqual(['00:00', '12:00']);
    expect(hours(3, 'Europe/Istanbul')).toEqual(['00:00', '08:00', '16:00']);
    expect(hours(4, 'Europe/Istanbul')).toEqual(['00:00', '06:00', '12:00', '18:00']);
  });

  it('starts from 02:00 UTC for a brand without a zone, as the nightly batch', () => {
    expect(hours(4, null)).toEqual(['02:00', '08:00', '14:00', '20:00']);
  });

  it('keeps every run of a UTC day in that day, out of the three hours before midnight', () => {
    // Dubai’s 03:00 is 23:00 UTC: that run moves to 20:00 UTC.
    expect(hours(2, 'Asia/Dubai')).toEqual(['11:00', '20:00']);
    // New York’s 21:00 is 02:00 UTC the next day: each UTC day has one of each run.
    expect(hours(4, 'America/New_York')).toEqual(['02:00', '08:00', '14:00', '20:00']);
  });

  it('wants as many answers as the run hours come so far today, and at least one', () => {
    expect(runsDueNow(1, null, new Date('2026-12-16T23:00:00Z'))).toBe(1);
    expect(runsDueNow(4, null, new Date('2026-12-16T01:00:00Z'))).toBe(1);
    expect(runsDueNow(4, null, new Date('2026-12-16T08:00:00Z'))).toBe(2);
    expect(runsDueNow(4, null, new Date('2026-12-16T13:59:00Z'))).toBe(2);
    expect(runsDueNow(4, null, new Date('2026-12-16T20:30:00Z'))).toBe(4);
    expect(runsDueNow(2, null, new Date('2026-12-16T14:00:00Z'))).toBe(2);
  });

  it('knows the hour a run starts', () => {
    expect(isRunHour(2, null, new Date('2026-12-16T14:40:00Z'))).toBe(true);
    expect(isRunHour(2, null, new Date('2026-12-16T15:00:00Z'))).toBe(false);
  });

  it('runs a prompt no more often than its workspace may, on Growth and Enterprise only', () => {
    expect(effectiveMaxDailyRuns('growth', 3)).toBe(3);
    expect(effectiveMaxDailyRuns('enterprise', 4)).toBe(4);
    expect(effectiveMaxDailyRuns('starter', 4)).toBe(1);
    expect(effectiveMaxDailyRuns('growth', 7)).toBe(1);
    expect(promptRuns({ daily_runs: 4 }, 2)).toBe(2);
    expect(promptRuns({ daily_runs: 2 }, 4)).toBe(2);
    expect(promptRuns({}, 4)).toBe(1);
  });
});
