import { describe, expect, it } from 'vitest';
import {
  DAILY_RUNS_CHOICES,
  MAX_DAILY_RUNS,
  dailyRunsAllowedOn,
  effectiveMaxDailyRuns,
  extraRunLocations,
  isDailyRuns,
} from './daily-runs';

describe('runs per day (00638)', () => {
  it('is given only to Growth and Enterprise accounts', () => {
    expect(dailyRunsAllowedOn('growth')).toBe(true);
    expect(dailyRunsAllowedOn('enterprise')).toBe(true);
    expect(dailyRunsAllowedOn('starter')).toBe(false);
    expect(dailyRunsAllowedOn('self_hosted')).toBe(false);
  });

  it('takes whole numbers from 1 to 4', () => {
    for (const runs of [1, 2, 3, 4]) expect(isDailyRuns(runs)).toBe(true);
    for (const bad of [0, 5, 2.5, -1, '2', null, undefined]) expect(isDailyRuns(bad)).toBe(false);
    expect(MAX_DAILY_RUNS).toBe(4);
    expect([...DAILY_RUNS_CHOICES]).toEqual([2, 3, 4]);
  });

  it('runs once a day on a plan without it, whatever is stored', () => {
    expect(effectiveMaxDailyRuns('growth', 3)).toBe(3);
    expect(effectiveMaxDailyRuns('enterprise', 4)).toBe(4);
    expect(effectiveMaxDailyRuns('starter', 3)).toBe(1);
    expect(effectiveMaxDailyRuns('growth', 9)).toBe(1);
    expect(effectiveMaxDailyRuns('growth', null)).toBe(1);
  });

  it('counts each run past the first as its locations once more', () => {
    expect(extraRunLocations(2, 1)).toBe(0);
    expect(extraRunLocations(2, 3)).toBe(4);
    expect(extraRunLocations(1, 4)).toBe(3);
  });
});
