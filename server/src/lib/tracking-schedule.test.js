import { describe, expect, it } from 'vitest';
import {
  inRunWindow,
  isDailyRunDue,
  lastDueStart,
  localClock,
  trackingZoneOf,
} from './tracking-schedule.js';

const at = (iso) => new Date(iso);
const due = (zone, now, lastRunAt = null) => isDailyRunDue({ zone, lastRunAt, now: at(now) });

describe('trackingZoneOf', () => {
  it('is the brand’s zone when this runtime knows it', () => {
    expect(trackingZoneOf({ tracking_time_zone: 'Europe/Istanbul' })).toBe('Europe/Istanbul');
    expect(trackingZoneOf({ tracking_time_zone: 'UTC' })).toBe('UTC');
  });

  it('is null without one, or for a name that only looks like a zone: the 02:00 UTC batch', () => {
    expect(trackingZoneOf({ tracking_time_zone: null })).toBeNull();
    expect(trackingZoneOf({})).toBeNull();
    expect(trackingZoneOf(null)).toBeNull();
    expect(trackingZoneOf({ tracking_time_zone: '' })).toBeNull();
    expect(trackingZoneOf({ tracking_time_zone: 'Europe/Nowhere' })).toBeNull();
  });
});

describe('localClock', () => {
  it('reads the day and hour in the zone', () => {
    expect(localClock(at('2026-12-15T21:30:00Z'), 'Europe/Istanbul')).toEqual({
      day: '2026-12-16',
      hour: 0,
    });
    expect(localClock(at('2026-12-15T04:00:00Z'), 'America/New_York')).toEqual({
      day: '2026-12-14',
      hour: 23,
    });
  });
});

describe('isDailyRunDue', () => {
  it('starts a brand at 03:00 its time: Istanbul at 00:00 UTC, New York at 08:00, Los Angeles at 11:00', () => {
    expect(due('Europe/Istanbul', '2026-12-15T23:00:00Z')).toBe(false);
    expect(due('Europe/Istanbul', '2026-12-16T00:00:00Z')).toBe(true);
    expect(due('America/New_York', '2026-12-15T07:00:00Z')).toBe(false);
    expect(due('America/New_York', '2026-12-15T08:00:00Z')).toBe(true);
    expect(due('America/Los_Angeles', '2026-12-15T11:00:00Z')).toBe(true);
    expect(due('Asia/Tokyo', '2026-12-15T18:00:00Z')).toBe(true);
  });

  it('catches up a missed hour until 08:59 local, never later', () => {
    expect(due('America/New_York', '2026-12-15T13:00:00Z')).toBe(true);
    expect(due('America/New_York', '2026-12-15T14:00:00Z')).toBe(false);
    expect(due('America/New_York', '2026-12-15T20:00:00Z')).toBe(false);
  });

  it('runs once a local day', () => {
    const ranAt = '2026-12-15T08:00:05.123Z';
    expect(due('America/New_York', '2026-12-15T09:00:00Z', ranAt)).toBe(false);
    expect(due('America/New_York', '2026-12-15T13:00:00Z', ranAt)).toBe(false);
    expect(due('America/New_York', '2026-12-16T08:00:00Z', ranAt)).toBe(true);
    // PostgREST's own format of the column.
    expect(due('America/New_York', '2026-12-16T08:00:00Z', '2026-12-15T08:00:05.123+00:00')).toBe(
      true,
    );
  });

  it('never starts in the three hours before UTC midnight: Dubai and Kolkata start at 00:00 UTC', () => {
    // Dubai's 03:00 is 23:00 UTC; Kolkata's is 21:30 UTC.
    expect(due('Asia/Dubai', '2026-12-15T23:00:00Z')).toBe(false);
    expect(due('Asia/Dubai', '2026-12-16T00:00:00Z')).toBe(true);
    expect(due('Asia/Kolkata', '2026-12-15T22:00:00Z')).toBe(false);
    expect(due('Asia/Kolkata', '2026-12-15T23:00:00Z')).toBe(false);
    expect(due('Asia/Kolkata', '2026-12-16T00:00:00Z')).toBe(true);
    expect(inRunWindow('Asia/Kolkata', at('2026-12-16T00:00:00Z'))).toBe(true);
  });

  it('starts Bangkok at 20:00 UTC and not again at 00:00, the same local day', () => {
    expect(due('Asia/Bangkok', '2026-12-15T20:00:00Z')).toBe(true);
    expect(due('Asia/Bangkok', '2026-12-16T00:00:00Z', '2026-12-15T20:00:01Z')).toBe(false);
  });

  it('runs on the day summer time starts at 03:00 (Athens): at 04:00, the first hour there is', () => {
    // 2027-03-28: 03:00 EET jumps to 04:00 EEST at 01:00 UTC.
    expect(due('Europe/Athens', '2027-03-28T00:00:00Z', '2027-03-27T01:00:00Z')).toBe(false);
    expect(due('Europe/Athens', '2027-03-28T01:00:00Z', '2027-03-27T01:00:00Z')).toBe(true);
  });

  it('runs once on the day summer time ends, when 03:00 comes twice (Athens)', () => {
    // 2026-10-25: 04:00 EEST goes back to 03:00 EET at 01:00 UTC.
    expect(due('Europe/Athens', '2026-10-25T00:00:00Z', '2026-10-24T00:00:00Z')).toBe(true);
    expect(due('Europe/Athens', '2026-10-25T01:00:00Z', '2026-10-25T00:00:02Z')).toBe(false);
  });

  it('follows New York across summer time: 08:00 UTC in winter, 07:00 in summer', () => {
    // 2027-03-14: 02:00 EST jumps to 03:00 EDT at 07:00 UTC.
    expect(due('America/New_York', '2027-03-14T07:00:00Z', '2027-03-13T08:00:00Z')).toBe(true);
    expect(due('America/New_York', '2027-03-15T07:00:00Z', '2027-03-14T07:00:00Z')).toBe(true);
  });

  it('neither skips nor doubles a day when the zone changes', () => {
    // Tokyo → Los Angeles: ran at 18:00 UTC (03:00 Tokyo); LA's next 03:00 runs it.
    expect(due('America/Los_Angeles', '2026-12-16T11:00:00Z', '2026-12-15T18:00:00Z')).toBe(true);
    // Los Angeles → Tokyo: ran at 11:00 UTC; Tokyo's 03:00 the same UTC day is a
    // new local day (its answers are left out by "one answer a day").
    expect(due('Asia/Tokyo', '2026-12-15T18:00:00Z', '2026-12-15T11:00:00Z')).toBe(true);
    // Istanbul → New York, and back.
    expect(due('America/New_York', '2026-12-15T08:00:00Z', '2026-12-15T00:00:00Z')).toBe(true);
    expect(due('Europe/Istanbul', '2026-12-16T00:00:00Z', '2026-12-15T08:00:00Z')).toBe(true);
    // A zone that moves the window onto the hour it already ran in: not twice.
    expect(due('Europe/Berlin', '2026-12-16T02:00:00Z', '2026-12-16T00:00:00Z')).toBe(false);
  });

  it('runs a brand that never ran, or whose last start is unreadable', () => {
    expect(due('Europe/Istanbul', '2026-12-16T00:00:00Z', null)).toBe(true);
    expect(due('Europe/Istanbul', '2026-12-16T00:00:00Z', 'not a time')).toBe(true);
  });
});

describe('lastDueStart', () => {
  const start = (zone, iso) => lastDueStart(zone, at(iso))?.toISOString();

  it('is the first hour of the latest window that has begun', () => {
    expect(start('America/New_York', '2026-12-15T09:30:00Z')).toBe('2026-12-15T08:00:00.000Z');
    expect(start('America/New_York', '2026-12-15T07:59:00Z')).toBe('2026-12-14T08:00:00.000Z');
    expect(start('UTC', '2026-10-06T02:00:00Z')).toBe('2026-10-05T03:00:00.000Z');
  });

  it('follows the quiet hours and summer time as the scheduler does', () => {
    expect(start('Asia/Kolkata', '2026-12-16T06:00:00Z')).toBe('2026-12-16T00:00:00.000Z');
    expect(start('Asia/Bangkok', '2026-12-16T02:00:00Z')).toBe('2026-12-15T20:00:00.000Z');
    expect(start('Europe/Athens', '2027-03-28T05:00:00Z')).toBe('2027-03-28T01:00:00.000Z');
  });
});
