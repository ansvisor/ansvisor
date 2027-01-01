import { describe, expect, it } from 'vitest';
import { brandFreshness, FRESH, pausedRangePreset, STALE_AFTER_MS } from './brand-freshness';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const run = (lastRunAt: string | null, dateTo?: string) => ({
  lastRunAt,
  anchored: dateTo ? { dateFrom: hoursAgo(100), dateTo } : null,
});

describe('brandFreshness', () => {
  it('keeps a brand whose last run came in last night current', () => {
    expect(brandFreshness(false, run(hoursAgo(10)), NOW)).toEqual({
      stale: false,
      paused: false,
      lastDataAt: hoursAgo(10),
    });
  });

  it('marks a brand stale once its last run is over 36 hours old', () => {
    expect(STALE_AFTER_MS).toBe(36 * 3600_000);
    expect(brandFreshness(false, run(hoursAgo(36)), NOW).stale).toBe(false);
    expect(brandFreshness(false, run(hoursAgo(37)), NOW)).toEqual({
      stale: true,
      paused: false,
      lastDataAt: hoursAgo(37),
    });
  });

  it('marks a paused brand stale at once, before its window is read too', () => {
    expect(brandFreshness(true, run(hoursAgo(2)), NOW)).toEqual({
      stale: true,
      paused: true,
      lastDataAt: hoursAgo(2),
    });
    expect(brandFreshness(true, null, NOW)).toEqual({
      stale: true,
      paused: true,
      lastDataAt: null,
    });
  });

  it('dates the figures by the newest answer, a Track now after the run included', () => {
    expect(brandFreshness(true, run(hoursAgo(60), hoursAgo(50)), NOW).lastDataAt).toBe(
      hoursAgo(50),
    );
    // A window that ends before the run leaves the run's day.
    expect(brandFreshness(true, run(hoursAgo(60), hoursAgo(70)), NOW).lastDataAt).toBe(
      hoursAgo(60),
    );
    // The run decides whether the brand is stale, not a Track now.
    expect(brandFreshness(false, run(hoursAgo(60), hoursAgo(5)), NOW).stale).toBe(true);
  });

  it('leaves a brand with no run yet, or not read yet, as it is', () => {
    expect(brandFreshness(false, run(null), NOW)).toEqual(FRESH);
    expect(brandFreshness(false, null, NOW)).toEqual(FRESH);
    expect(brandFreshness(false, run('not a date'), NOW)).toEqual({
      stale: false,
      paused: false,
      lastDataAt: null,
    });
  });
});

describe('pausedRangePreset', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');
  const paused = (lastDataAt: string | null) => ({ stale: true, paused: true, lastDataAt });

  it.each([
    ['2026-12-30T03:00:00Z', '7d'],
    ['2026-12-25T13:00:00Z', '30d'],
    ['2026-12-15T03:00:00Z', '30d'],
    ['2026-11-20T03:00:00Z', '90d'],
    // Not read yet, or no answer ever.
    [null, '7d'],
  ])('reaches the last answers of %s with %s', (last, range) => {
    expect(pausedRangePreset(paused(last), now)).toBe(range);
  });

  it('leaves a tracked brand on the page’s own window', () => {
    expect(pausedRangePreset(FRESH, now)).toBeNull();
  });
});
