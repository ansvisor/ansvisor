import { describe, expect, it } from 'vitest';
import { quotaWindowEnd } from './quota-window';

const end = (endsAt: string | null, now: string) =>
  quotaWindowEnd(endsAt, new Date(now)).toISOString();

describe('quotaWindowEnd', () => {
  it('is the renewal itself on a monthly plan', () => {
    expect(end('2027-01-14T10:30:00.000Z', '2026-12-28T12:00:00Z')).toBe(
      '2027-01-14T10:30:00.000Z',
    );
    // Day 31, seen from a shorter month: still the renewal.
    expect(end('2027-03-31T10:00:00.000Z', '2027-03-01T00:00:00Z')).toBe(
      '2027-03-31T10:00:00.000Z',
    );
  });

  it('is the next monthly anniversary on a yearly plan ending in 7 months', () => {
    expect(end('2027-07-14T10:00:00.000Z', '2026-12-28T12:00:00Z')).toBe(
      '2027-01-14T10:00:00.000Z',
    );
    expect(end('2027-07-14T10:00:00.000Z', '2026-12-10T12:00:00Z')).toBe(
      '2026-12-14T10:00:00.000Z',
    );
    // From the anniversary's minute on, the next window.
    expect(end('2027-07-14T10:00:00.000Z', '2027-01-14T10:00:00Z')).toBe(
      '2027-02-14T10:00:00.000Z',
    );
  });

  it('ends a shorter month on its last day, as the server steps back from day 31', () => {
    expect(end('2027-07-31T10:00:00.000Z', '2027-06-10T00:00:00Z')).toBe(
      '2027-06-30T10:00:00.000Z',
    );
    expect(end('2027-03-31T10:00:00.000Z', '2027-02-10T00:00:00Z')).toBe(
      '2027-02-28T10:00:00.000Z',
    );
    expect(end('2028-03-31T10:00:00.000Z', '2028-02-10T00:00:00Z')).toBe(
      '2028-02-29T10:00:00.000Z',
    );
  });

  it('moves on when the renewal has passed and Stripe’s event isn’t in yet', () => {
    expect(end('2026-12-28T10:00:00.000Z', '2026-12-28T10:05:00Z')).toBe(
      '2027-01-28T10:00:00.000Z',
    );
  });

  it('is the next calendar month without an end date', () => {
    expect(end(null, '2026-12-28T12:00:00Z')).toBe('2027-01-01T00:00:00.000Z');
    expect(end('soon', '2026-11-30T23:59:00Z')).toBe('2026-12-01T00:00:00.000Z');
  });
});
