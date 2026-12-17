import { describe, expect, it } from 'vitest';
import { runTimes } from './daily-run-times';

/** The run hours the server uses (server/src/lib/daily-runs.js), as the dialog shows them. */
describe('runTimes', () => {
  it('starts at 03:00 in the brand’s zone and spreads the runs over the day', () => {
    expect(runTimes(1, 'Europe/Istanbul')).toEqual(['03:00']);
    expect(runTimes(2, 'Europe/Istanbul')).toEqual(['03:00', '15:00']);
    expect(runTimes(3, 'Europe/Istanbul')).toEqual(['03:00', '11:00', '19:00']);
    expect(runTimes(4, 'Europe/Istanbul')).toEqual(['03:00', '09:00', '15:00', '21:00']);
  });

  it('starts at 02:00 UTC for a brand without a zone', () => {
    expect(runTimes(2, null)).toEqual(['02:00', '14:00']);
  });

  it('reads anything else as once a day', () => {
    expect(runTimes(7, null)).toEqual(['02:00']);
    expect(runTimes(0, null)).toEqual(['02:00']);
  });
});
