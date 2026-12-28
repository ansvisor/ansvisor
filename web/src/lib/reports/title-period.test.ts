import { describe, expect, it } from 'vitest';
import { reportDay, reportPeriod, titleWithoutPeriod } from './title-period';

describe('a report title in the list (the owner’s mockup, 2026-11-30)', () => {
  it('leaves out the period an older default title ends in: the Period column shows it', () => {
    expect(
      titleWithoutPeriod('Ansvisor — Weekly Visibility Summary (2026-08-14 → 2026-08-21)'),
    ).toBe('Ansvisor — Weekly Visibility Summary');
    expect(titleWithoutPeriod('Q2 review (2026-04-01 - 2026-06-30)')).toBe('Q2 review');
    expect(titleWithoutPeriod('Q2 review (2026-04-01 – 2026-06-30)  ')).toBe('Q2 review');
    expect(titleWithoutPeriod('Q2 review (2026-04-01 to 2026-06-30)')).toBe('Q2 review');
  });

  it('keeps every other title as it is', () => {
    expect(titleWithoutPeriod('Monthly Executive Report')).toBe('Monthly Executive Report');
    // Dates that aren't a period at the end stay: the person wrote them.
    expect(titleWithoutPeriod('Launch (2026-08-14) recap')).toBe('Launch (2026-08-14) recap');
    expect(titleWithoutPeriod('(2026-08-14 → 2026-08-21) recap')).toBe(
      '(2026-08-14 → 2026-08-21) recap',
    );
  });

  it('keeps a title that is nothing but a period', () => {
    expect(titleWithoutPeriod('(2026-08-14 → 2026-08-21)')).toBe('(2026-08-14 → 2026-08-21)');
  });
});

describe('the Period column', () => {
  it('names the year once when both days share it', () => {
    expect(reportPeriod('2026-08-14T12:00:00Z', '2026-08-21T12:00:00Z', 'en-US')).toBe(
      'Aug 14 — Aug 21, 2026',
    );
  });

  it('names both years across a new year', () => {
    expect(reportPeriod('2025-12-28T12:00:00Z', '2026-01-04T12:00:00Z', 'en-US')).toBe(
      'Dec 28, 2025 — Jan 4, 2026',
    );
  });

  it('names the UTC days, wherever it is read', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'Europe/Istanbul';
    try {
      expect(reportPeriod('2026-12-22T00:00:00.000Z', '2026-12-28T23:59:59.999Z', 'en-US')).toBe(
        'Dec 22 — Dec 28, 2026',
      );
      expect(reportDay('2026-12-31T23:59:59.999Z', 'en-US')).toBe('Dec 31, 2026');
    } finally {
      process.env.TZ = zone;
    }
  });

  it('is in the interface language', () => {
    expect(reportPeriod('2026-08-14T12:00:00Z', '2026-08-21T12:00:00Z', 'de')).toBe(
      '14. Aug. — 21. Aug. 2026',
    );
  });
});
