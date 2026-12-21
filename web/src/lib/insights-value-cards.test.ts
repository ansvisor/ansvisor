import { describe, expect, it } from 'vitest';
import {
  VALUE_CARDS_EARLY_DAYS,
  brandDayNumber,
  inValueCardsEarlyDays,
  sinceCreated,
} from './insights-value-cards';

const NOW = Date.parse('2026-12-21T10:00:00Z');

describe('brandDayNumber', () => {
  it('counts the day the brand was created as day 1', () => {
    expect(brandDayNumber('2026-12-21T01:00:00Z', NOW)).toBe(1);
    expect(brandDayNumber('2026-12-20T23:59:00Z', NOW)).toBe(2);
    expect(brandDayNumber('2026-12-08T12:00:00Z', NOW)).toBe(14);
  });

  it('is null without a usable date, and never below 1', () => {
    expect(brandDayNumber(null, NOW)).toBeNull();
    expect(brandDayNumber('not a date', NOW)).toBeNull();
    expect(brandDayNumber('2026-12-25T00:00:00Z', NOW)).toBe(1);
  });
});

describe('inValueCardsEarlyDays', () => {
  it('holds through day 14 and stops on day 15', () => {
    expect(VALUE_CARDS_EARLY_DAYS).toBe(14);
    expect(inValueCardsEarlyDays({ createdAt: '2026-12-08T12:00:00Z', now: NOW })).toBe(true);
    expect(inValueCardsEarlyDays({ createdAt: '2026-12-07T12:00:00Z', now: NOW })).toBe(false);
  });

  it('never holds for the demo brand or without a creation date', () => {
    expect(
      inValueCardsEarlyDays({ createdAt: '2026-12-20T12:00:00Z', isDemo: true, now: NOW }),
    ).toBe(false);
    expect(inValueCardsEarlyDays({ createdAt: undefined, now: NOW })).toBe(false);
  });
});

describe('sinceCreated', () => {
  it('reads from the brand creation to now', () => {
    expect(sinceCreated('2026-12-20T08:30:00Z', NOW)).toEqual({
      from: '2026-12-20T08:30:00.000Z',
      to: '2026-12-21T10:00:00.000Z',
    });
  });
});
