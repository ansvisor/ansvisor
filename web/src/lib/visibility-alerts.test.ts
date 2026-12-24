// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { alertStatus, parseThreshold } from './visibility-alerts';

describe('parseThreshold', () => {
  it('takes a whole number from 1 to 100', () => {
    expect(parseThreshold('40')).toBe(40);
    expect(parseThreshold(' 1 ')).toBe(1);
    expect(parseThreshold(100)).toBe(100);
  });

  it('clears the line when empty', () => {
    expect(parseThreshold('')).toBeNull();
    expect(parseThreshold('  ')).toBeNull();
    expect(parseThreshold(null)).toBeNull();
    expect(parseThreshold(undefined)).toBeNull();
  });

  it('refuses anything else', () => {
    for (const value of ['0', '101', '12.5', '-3', 'abc', '1e2', 12.5, 0]) {
      expect(parseThreshold(value)).toBeUndefined();
    }
  });
});

describe('alertStatus', () => {
  const base = {
    threshold: 40,
    alertedAt: null,
    lastScore: 45,
    checkedAt: '2026-12-10T06:30:00Z',
  };

  it('says what the line is waiting for', () => {
    expect(alertStatus({ ...base, threshold: null })).toBe('none');
    expect(alertStatus({ ...base, checkedAt: null, lastScore: null })).toBe('pending');
    expect(alertStatus({ ...base, lastScore: null })).toBe('noAnswers');
    expect(alertStatus(base)).toBe('above');
    expect(alertStatus({ ...base, lastScore: 40 })).toBe('above');
    expect(alertStatus({ ...base, lastScore: 39.9 })).toBe('below');
    expect(alertStatus({ ...base, lastScore: 20, alertedAt: '2026-12-10T06:30:00Z' })).toBe(
      'alerted',
    );
  });
});
