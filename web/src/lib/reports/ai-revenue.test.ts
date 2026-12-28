// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { aiRevenueSection, revenueDays } from './ai-revenue';

describe("a report's AI revenue (growth plan item 17)", () => {
  it('reads the period day for day, its last day included, and as many days before', () => {
    expect(revenueDays('2026-11-10T00:00:00.000Z', '2026-12-09T23:59:59.999Z')).toEqual({
      current: { since: '2026-11-10', until: '2026-12-09' },
      previous: { since: '2026-10-11', until: '2026-11-09' },
    });
    expect(revenueDays('2026-12-03', '2026-12-09')).toEqual({
      current: { since: '2026-12-03', until: '2026-12-09' },
      previous: { since: '2026-11-26', until: '2026-12-02' },
    });
  });

  it('keeps one day for a one-day report', () => {
    expect(revenueDays('2027-01-01', '2027-01-01')).toEqual({
      current: { since: '2027-01-01', until: '2027-01-01' },
      previous: { since: '2026-12-31', until: '2026-12-31' },
    });
  });

  it('keeps the amounts to the cent, and the AI sessions', () => {
    expect(
      aiRevenueSection({ revenue: 12480.404, sessions: 3120 }, { revenue: 9984.0001 }, 'EUR'),
    ).toEqual({ currency: 'EUR', revenue: 12480.4, revenuePrev: 9984, sessions: 3120 });
  });

  it('says nothing for a brand whose Analytics records no purchases from AI', () => {
    expect(aiRevenueSection({ revenue: 0, sessions: 900 }, { revenue: 0 })).toBeNull();
    // Sales before but none now still belong in the report.
    expect(aiRevenueSection({ revenue: 0, sessions: 40 }, { revenue: 250 })).toEqual({
      currency: null,
      revenue: 0,
      revenuePrev: 250,
      sessions: 40,
    });
  });
});
