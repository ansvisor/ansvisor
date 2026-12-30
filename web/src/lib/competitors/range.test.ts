import { describe, expect, it } from 'vitest';
import { ALL_DATE_PRESETS } from '@/config/date-presets';
import {
  OVERVIEW_DEFAULT_RANGE,
  readSharedFilters,
  sharedFilterQuery,
} from '@/lib/brand-visibility';
import {
  COMPETITOR_DATE_PRESETS,
  COMPETITORS_DEFAULT_RANGE,
  competitorComparisonWindow,
  competitorsHref,
  latestRunWindow,
} from './range';

describe("Competitors' range, kept in step with the Overview's", () => {
  it("offers the Overview's presets in its order, and opens on its default", () => {
    expect(COMPETITOR_DATE_PRESETS).toEqual(['24h', '7d', '30d', '90d', 'all', 'custom']);
    expect(COMPETITOR_DATE_PRESETS).toEqual(ALL_DATE_PRESETS);
    expect(COMPETITORS_DEFAULT_RANGE).toBe(OVERVIEW_DEFAULT_RANGE);
  });

  it('reads a fixed preset over whole UTC days, as the Overview does', () => {
    const { days } = competitorComparisonWindow('30d', { from: '', to: '' });
    expect((Date.parse(days.dayTo!) - Date.parse(days.dayFrom!)) / 86_400_000).toBe(29);
    expect(competitorComparisonWindow('all', { from: '', to: '' }).days).toEqual({});
    expect(
      competitorComparisonWindow('custom', { from: '2026-11-01', to: '2026-11-15' }),
    ).toMatchObject({
      days: { dayFrom: '2026-11-01', dayTo: '2026-11-15' },
    });
  });
});

describe('latestRunWindow', () => {
  const now = new Date('2026-12-02T12:00:00Z');

  it("is the latest run's days and times, as the Overview's 24h", () => {
    expect(
      latestRunWindow(
        {
          anchored: { dateFrom: '2026-12-01T08:00:00.000Z', dateTo: '2026-12-02T08:30:00.000Z' },
          runDays: { dayFrom: '2026-12-02', dayTo: '2026-12-02' },
        },
        now,
      ),
    ).toEqual({
      days: { dayFrom: '2026-12-02', dayTo: '2026-12-02' },
      dateFrom: '2026-12-01T08:00:00.000Z',
      dateTo: '2026-12-02T08:30:00.000Z',
    });
  });

  it('is the last 24 hours before a first completed run', () => {
    expect(latestRunWindow(null, now)).toEqual({
      days: { dayFrom: '2026-12-01', dayTo: '2026-12-02' },
      dateFrom: '2026-12-01T12:00:00.000Z',
      dateTo: undefined,
    });
  });
});

describe('the range carries between Visibility and Competitors', () => {
  it("opens Competitors on the Overview's range, its default left out", () => {
    expect(competitorsHref({ range: '24h' })).toBe('/dashboard/competitors');
    expect(competitorsHref({ range: '90d' })).toBe('/dashboard/competitors?preset=90d');
    expect(competitorsHref({ range: 'all' }, 'c1')).toBe(
      '/dashboard/competitors?competitor=c1&preset=all',
    );
    expect(competitorsHref({ range: 'custom', from: '2026-11-01', to: '2026-11-15' })).toBe(
      '/dashboard/competitors?preset=custom&from=2026-11-01&to=2026-11-15',
    );
    // A day a preset doesn't take is dropped; an unknown range opens the default.
    expect(competitorsHref({ range: '7d', from: '2026-11-01' })).toBe(
      '/dashboard/competitors?preset=7d',
    );
    expect(competitorsHref({ range: 'ytd' })).toBe('/dashboard/competitors');
  });

  it('opens at the comparison only when asked, with a competitor to compare', () => {
    const range = { range: 'custom', from: '2026-12-22', to: '2026-12-24' };
    expect(competitorsHref(range, 'c1', { atComparison: true })).toBe(
      '/dashboard/competitors?competitor=c1&preset=custom&from=2026-12-22&to=2026-12-24&view=comparison',
    );
    expect(competitorsHref(range, undefined, { atComparison: true })).not.toContain('view=');
  });

  it('comes back to the Overview on the same range', () => {
    for (const range of ALL_DATE_PRESETS) {
      const from = range === 'custom' ? '2026-11-01' : '';
      const to = range === 'custom' ? '2026-11-15' : '';
      const competitors = new URL(competitorsHref({ range, from, to }), 'https://app.example');
      const preset = competitors.searchParams.get('preset') ?? COMPETITORS_DEFAULT_RANGE;
      const overview = sharedFilterQuery('overview', {
        range: preset,
        from: competitors.searchParams.get('from') ?? '',
        to: competitors.searchParams.get('to') ?? '',
        engine: '',
        region: '',
        topic: '',
      });
      const back = readSharedFilters('overview', new URLSearchParams(overview));
      expect(back.range || OVERVIEW_DEFAULT_RANGE).toBe(range);
      expect([back.from, back.to]).toEqual([from, to]);
    }
  });
});
