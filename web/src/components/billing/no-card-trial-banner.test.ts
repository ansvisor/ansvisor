import { describe, expect, it } from 'vitest';
import { daysLeft } from './no-card-trial-banner';

describe('daysLeft', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');

  it('counts a part day as one, and never below 0', () => {
    expect(daysLeft('2026-12-11T12:00:00Z', now)).toBe(7);
    expect(daysLeft('2026-12-04T13:00:00Z', now)).toBe(1);
    expect(daysLeft('2026-12-01T12:00:00Z', now)).toBe(0);
  });
});
