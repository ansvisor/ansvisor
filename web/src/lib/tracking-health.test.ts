// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { clockIn, duration, formatGb, readable } from './tracking-health';

describe('tracking-health helpers', () => {
  it('reads a part, or null when it failed', () => {
    expect(readable({ a: 1 })).toEqual({ a: 1 });
    expect(readable({ error: 'x' })).toBeNull();
    expect(readable(null)).toBeNull();
  });

  it('shows an instant in a brand’s zone', () => {
    expect(clockIn('2026-12-15T00:00:00Z', 'Europe/Istanbul')).toBe('03:00');
    expect(clockIn('2026-12-15T02:41:00Z', 'UTC')).toBe('02:41');
    expect(clockIn('2026-12-15T02:41:00Z', 'Not/AZone')).toBe('02:41');
  });

  it('says how long a run took, and sizes in GB', () => {
    expect(duration('2026-12-15T02:00:00Z', '2026-12-15T03:05:00Z')).toBe('1 h 05 min');
    expect(duration('2026-12-15T02:00:00Z', '2026-12-15T02:31:00Z')).toBe('31 min');
    expect(formatGb(1.5 * 1024 ** 3)).toBe('1.5 GB');
  });
});
