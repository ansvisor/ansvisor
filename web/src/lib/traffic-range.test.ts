import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TRAFFIC_PRESET,
  TRAFFIC_RANGE_KEY,
  previousTrafficWindow,
  readTrafficRange,
  trafficWindow,
  writeTrafficRange,
} from './traffic-range';
import { isHourlyWindow, listUtcHours, utcHourKey } from './traffic-buckets';

/** AT-017: the page opens on the last 30 days, or the member's last range. */

function memoryStorage(initial?: string) {
  const values = new Map<string, string>(
    initial === undefined ? [] : [[TRAFFIC_RANGE_KEY, initial]],
  );
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    values,
  };
}

describe('readTrafficRange', () => {
  it('opens on the last 30 days the first time', () => {
    expect(DEFAULT_TRAFFIC_PRESET).toBe('30d');
    expect(readTrafficRange(memoryStorage())).toEqual({ preset: '30d', from: '', to: '' });
    expect(readTrafficRange(null)).toEqual({ preset: '30d', from: '', to: '' });
  });

  it('opens on the last range chosen', () => {
    expect(readTrafficRange(memoryStorage('{"preset":"24h"}'))).toEqual({
      preset: '24h',
      from: '',
      to: '',
    });
    expect(
      readTrafficRange(memoryStorage('{"preset":"custom","from":"2026-10-01","to":"2026-10-10"}')),
    ).toEqual({ preset: 'custom', from: '2026-10-01', to: '2026-10-10' });
  });

  it('falls back to 30 days on anything it cannot read', () => {
    const fallback = { preset: '30d', from: '', to: '' };
    expect(readTrafficRange(memoryStorage('not json'))).toEqual(fallback);
    expect(readTrafficRange(memoryStorage('{"preset":"1y"}'))).toEqual(fallback);
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(readTrafficRange(blocked)).toEqual(fallback);
  });

  it("keeps a custom range's days only when they are days", () => {
    expect(
      readTrafficRange(memoryStorage('{"preset":"custom","from":"yesterday","to":"2026-10-10"}')),
    ).toEqual({ preset: 'custom', from: '', to: '2026-10-10' });
  });
});

describe('writeTrafficRange', () => {
  it('stores a preset, and a custom range with its days', () => {
    const storage = memoryStorage();
    writeTrafficRange(storage, { preset: '7d', from: '2026-10-01', to: '' });
    expect(JSON.parse(storage.values.get(TRAFFIC_RANGE_KEY)!)).toEqual({
      preset: '7d',
      from: '',
      to: '',
    });
    writeTrafficRange(storage, { preset: 'custom', from: '2026-10-01', to: '2026-10-10' });
    expect(readTrafficRange(storage)).toEqual({
      preset: 'custom',
      from: '2026-10-01',
      to: '2026-10-10',
    });
  });

  it('does nothing when storage refuses the write', () => {
    const full = {
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => writeTrafficRange(full, { preset: '24h', from: '', to: '' })).not.toThrow();
  });
});

describe('trend buckets', () => {
  it('reads a day or less hour by hour, and longer windows by day', () => {
    const to = '2026-10-18T13:00:00.000Z';
    expect(isHourlyWindow('2026-10-17T13:00:00.000Z', to)).toBe(true);
    expect(isHourlyWindow('2026-10-11T13:00:00.000Z', to)).toBe(false);
    // All time has no start.
    expect(isHourlyWindow(undefined, to)).toBe(false);
  });

  it('lists every hour of the last 24, on the hour', () => {
    const hours = listUtcHours('2026-10-17T13:25:00.000Z', '2026-10-18T13:25:00.000Z');
    expect(hours).toHaveLength(25);
    expect(hours[0]).toBe('2026-10-17T13:00:00.000Z');
    expect(hours[24]).toBe('2026-10-18T13:00:00.000Z');
  });

  it('puts a visit in the hour it happened', () => {
    expect(utcHourKey('2026-10-17T09:30:12.123+00:00')).toBe('2026-10-17T09:00:00.000Z');
  });
});

describe('trafficWindow', () => {
  const now = new Date('2026-06-30T13:50:00.000Z');
  const none = { from: '', to: '' };

  it('reads 7, 30 and 90 days as that many whole UTC days, today included', () => {
    // Opened mid-day, 30 days touched 31 of Analytics' days.
    expect(trafficWindow('7d', none, now)).toEqual({ dateFrom: '2026-06-24T00:00:00.000Z' });
    expect(trafficWindow('30d', none, now)).toEqual({ dateFrom: '2026-06-01T00:00:00.000Z' });
    expect(trafficWindow('90d', none, now)).toEqual({ dateFrom: '2026-04-02T00:00:00.000Z' });
  });

  it('keeps the 24 hours rolling, a custom range its days, and all time open', () => {
    expect(trafficWindow('24h', none, now)).toEqual({ dateFrom: '2026-06-29T13:50:00.000Z' });
    expect(trafficWindow('custom', { from: '2026-06-01', to: '2026-06-05' }, now)).toEqual({
      dateFrom: '2026-06-01',
      dateTo: '2026-06-05T23:59:59.999Z',
    });
    expect(trafficWindow('all', none, now)).toEqual({});
  });
});

describe('previousTrafficWindow', () => {
  it('takes as many days just before, up to the same time of day', () => {
    expect(previousTrafficWindow('2026-06-01T00:00:00.000Z', '2026-06-30T13:50:00.000Z')).toEqual({
      from: '2026-05-02T00:00:00.000Z',
      to: '2026-05-31T13:50:00.000Z',
    });
  });

  it('never shares a day with a custom range', () => {
    expect(previousTrafficWindow('2026-06-01', '2026-06-05T23:59:59.999Z')).toEqual({
      from: '2026-05-27T00:00:00.000Z',
      to: '2026-05-31T23:59:59.999Z',
    });
  });

  it('is the 24 hours before for a window that opens mid-day', () => {
    expect(previousTrafficWindow('2026-06-29T13:50:00.000Z', '2026-06-30T13:50:00.000Z')).toEqual({
      from: '2026-06-28T13:50:00.000Z',
      to: '2026-06-29T13:50:00.000Z',
    });
  });
});
