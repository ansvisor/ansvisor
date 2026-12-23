import { describe, expect, it } from 'vitest';
import { widgetCsv, widgetCsvName, widgetTable } from './csv';
import { defaultWidget } from './layout';
import type { DashboardWidget } from './schema';

const insights = {
  summary: { totalResults: 120 },
  trackedPrompts: { activeInPeriod: 40 },
  trend: {
    entities: [
      { key: 'you', name: 'Acme', isOwnBrand: true },
      { key: 'c1', name: 'Rival, Inc', isOwnBrand: false },
    ],
    points: [
      { day: '2026-12-01', date: 'Dec 1', answers: 10, values: { you: 40, c1: 20 } },
      { day: '2026-12-02', date: 'Dec 2', answers: 12, values: { you: 50 } },
    ],
  },
  kpiSeries: [{ day: '2026-12-01', mentions: 3, citations: 1 }],
  competitors: {
    brands: [{ name: 'Acme', visibilityRate: 40, visiblePrompts: 4, promptCount: 10, change: 2 }],
  },
  platforms: [],
};

const kpi = (metric: string) =>
  ({ ...defaultWidget('kpi', 'k'), settings: { metric } }) as DashboardWidget;

describe('widget CSV', () => {
  it('gives a KPI its daily series, or its one figure', () => {
    expect(widgetCsv(kpi('visibility'), insights)).toBe(
      'day,visibility\n2026-12-01,40\n2026-12-02,50',
    );
    expect(widgetCsv(kpi('mentions'), insights)).toBe('day,mentions\n2026-12-01,3');
    expect(widgetCsv(kpi('trackedPrompts'), insights)).toBe('trackedPrompts\n40');
  });

  it('gives the trend one column per brand, quoted when needed', () => {
    const csv = widgetCsv(defaultWidget('visibility-trend', 't'), insights)!;
    expect(csv.split('\n')[0]).toBe('day,answers,Acme,"Rival, Inc"');
    expect(csv.split('\n')[2]).toBe('2026-12-02,12,50,');
  });

  it('keeps the cited domains the card shows', () => {
    const overview = {
      rows: [
        { domain: 'a.com', category: 'you', totalCitations: 5, resultsCiting: 3, usagePct: 10 },
        { domain: 'b.com', category: 'forum', totalCitations: 4, resultsCiting: 2, usagePct: 8 },
      ],
    };
    const widget = {
      ...defaultWidget('cited-domains', 'd'),
      settings: { scope: 'third_party', rows: 5 },
    } as DashboardWidget;
    expect(widgetTable(widget, overview)!.rows.map((r) => r.domain)).toEqual(['b.com']);
  });

  it('lists every platform in AI traffic, and nothing for a note', () => {
    const points = [
      { date: '2026-12-01', chatgpt: 3 },
      { date: '2026-12-02', perplexity: 1 },
    ];
    expect(widgetCsv(defaultWidget('ai-traffic', 'a'), points)).toBe(
      'date,chatgpt,perplexity\n2026-12-01,3,0\n2026-12-02,0,1',
    );
    expect(widgetCsv(defaultWidget('note', 'n'), points)).toBeNull();
  });

  it('names the file from the dashboard, the widget and the day', () => {
    expect(widgetCsvName('Haftalık yönetim', 'Ses payı', '2026-12-23')).toBe(
      'haftalik-yonetim-ses-payi-2026-12-23.csv',
    );
  });
});
