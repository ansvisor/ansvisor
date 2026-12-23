import { describe, expect, it } from 'vitest';
import { mentionsPlatformOf } from '@/lib/brand-visibility';
import { POSITION_PLATFORMS } from '@/lib/prompt-positions';
import {
  citationsArgs,
  hasOwnFilters,
  insightsArgs,
  mentionsArgs,
  trafficArgs,
  widgetFilters,
  widgetRead,
} from './reads';
import type { DashboardWidget } from './schema';

const NOW = new Date('2026-12-23T12:00:00.000Z');
const TOPIC = '11111111-1111-4111-8111-111111111111';

const kpi: DashboardWidget = {
  id: 'k1',
  type: 'kpi',
  x: 0,
  y: 0,
  w: 4,
  h: 2,
  settings: { metric: 'visibility' },
} as DashboardWidget;

describe('widgetFilters', () => {
  it("takes the dashboard's filters unless the widget keeps its own", () => {
    const bar = { range: '7d' as const, region: 'us' };
    expect(widgetFilters(kpi, bar)).toEqual(bar);
    expect(hasOwnFilters(kpi)).toBe(false);
    const own = { ...kpi, settings: { metric: 'visibility', filters: { range: '90d' } } };
    expect(widgetFilters(own as DashboardWidget, bar)).toEqual({ range: '90d' });
    expect(hasOwnFilters(own as DashboardWidget)).toBe(true);
  });

  it('gives AI traffic the range only, and a note nothing', () => {
    const traffic = { ...kpi, type: 'ai-traffic', settings: {} } as DashboardWidget;
    expect(widgetFilters(traffic, { range: '90d', region: 'us', platform: 'gpt-5' })).toEqual({
      range: '90d',
    });
    const note = { ...kpi, type: 'note', settings: { text: 'Hi' } } as DashboardWidget;
    expect(widgetRead(note, { range: '7d' }, NOW)).toBeNull();
  });
});

describe('the reads', () => {
  it('sends Insights the Overview’s options, 30 days by default', () => {
    const args = insightsArgs({ platform: 'gpt-5', topicId: TOPIC, stage: 'learn' }, NOW);
    expect(args).toMatchObject({
      model: 'gpt-5',
      region: undefined,
      topicId: TOPIC,
      stage: 'learn',
      days: { dayFrom: '2026-11-24', dayTo: '2026-12-23' },
      samePrompts: true,
    });
  });

  it('reads 12 months as a custom year', () => {
    const args = insightsArgs({ range: '12m' }, NOW);
    expect(args.dateFrom?.slice(0, 10)).toBe('2025-12-24');
    expect(args.days).toEqual({ dayFrom: '2025-12-24', dayTo: '2026-12-23' });
    expect(citationsArgs({ range: '12m' }, NOW)).toMatchObject({
      datePreset: 'custom',
      dateFrom: '2025-12-24',
    });
  });

  it('gives Citations one-item lists, as its tab does', () => {
    expect(citationsArgs({ range: '7d', platform: 'gpt-5', region: 'us' }, NOW)).toEqual({
      datePreset: '7d',
      dateFrom: '2026-12-16T12:00:00.000Z',
      platforms: ['gpt-5'],
      regions: ['us'],
      topicIds: undefined,
    });
  });

  it('gives Mentions its platform id and no stage', () => {
    const engine = POSITION_PLATFORMS[0].id;
    const q = mentionsArgs({ range: '7d', platform: engine, stage: 'learn', region: 'us' }, NOW);
    expect(q).not.toBeNull();
    expect(q!.platform).toBe(mentionsPlatformOf(engine));
    expect(q!.platform).toBeTruthy();
    expect(q!.region).toBe('us');
    expect(q).not.toHaveProperty('stage');
  });

  it('gives AI traffic whole days ending today', () => {
    expect(trafficArgs({ range: '7d' }, NOW)).toEqual({
      dateFrom: '2026-12-17',
      dateTo: '2026-12-23',
    });
  });

  it('shares one read between widgets with the same filters', () => {
    const trend = { ...kpi, id: 't1', type: 'visibility-trend', settings: {} } as DashboardWidget;
    const a = widgetRead(kpi, { range: '7d' }, NOW)!;
    const b = widgetRead(trend, { range: '7d' }, NOW)!;
    expect(a.key).toBe(b.key);
    expect(widgetRead(kpi, { range: '30d' }, NOW)!.key).not.toBe(a.key);
  });
});
