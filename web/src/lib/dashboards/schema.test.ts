import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_TEMPLATES,
  GRID_COLUMNS,
  MAX_WIDGETS,
  dashboardDraftSchema,
  readFilters,
  readWidgets,
  templateWidgets,
  widgetsSchema,
} from './schema';

const kpi = (id: string, x = 0) => ({
  id,
  type: 'kpi',
  x,
  y: 0,
  w: 4,
  h: 2,
  settings: { metric: 'visibility' },
});

describe('dashboard widgets', () => {
  it('accepts every template', () => {
    for (const template of DASHBOARD_TEMPLATES) {
      const widgets = templateWidgets(template);
      expect(widgetsSchema.safeParse(widgets).success).toBe(true);
      expect(readWidgets(widgets)).toEqual(widgets);
    }
  });

  it('refuses a type, metric or size it does not know', () => {
    expect(widgetsSchema.safeParse([{ ...kpi('a'), type: 'chart' }]).success).toBe(false);
    expect(widgetsSchema.safeParse([{ ...kpi('a'), settings: { metric: 'x' } }]).success).toBe(
      false,
    );
    expect(widgetsSchema.safeParse([{ ...kpi('a'), w: 5 }]).success).toBe(false);
    expect(
      widgetsSchema.safeParse([{ ...kpi('a'), settings: { metric: 'visibility', brandId: 'x' } }])
        .success,
    ).toBe(false);
  });

  it('refuses duplicate ids, a widget past the grid and too many widgets', () => {
    expect(widgetsSchema.safeParse([kpi('a'), kpi('a', 4)]).success).toBe(false);
    expect(widgetsSchema.safeParse([kpi('a', GRID_COLUMNS - 2)]).success).toBe(false);
    const many = Array.from({ length: MAX_WIDGETS + 1 }, (_, i) => kpi(`k${i}`));
    expect(widgetsSchema.safeParse(many).success).toBe(false);
  });

  it('keeps traffic widgets to a date range', () => {
    const traffic = { id: 't', type: 'ai-traffic', x: 0, y: 0, w: 6, h: 4 };
    expect(
      widgetsSchema.safeParse([{ ...traffic, settings: { filters: { range: '90d' } } }]).success,
    ).toBe(true);
    expect(
      widgetsSchema.safeParse([{ ...traffic, settings: { filters: { platform: 'chatgpt' } } }])
        .success,
    ).toBe(false);
  });

  it('reads stored widgets leniently: drops unknown, broken and repeated ones', () => {
    expect(readWidgets(null)).toEqual([]);
    expect(readWidgets({})).toEqual([]);
    const read = readWidgets([
      kpi('a'),
      { type: 'later-widget' },
      kpi('a', 4),
      kpi('b', 10),
      kpi('c', 8),
    ]);
    expect(read.map((w) => w.id)).toEqual(['a', 'c']);
  });
});

describe('dashboard filters', () => {
  it('reads stored filters leniently', () => {
    expect(readFilters(null)).toEqual({});
    expect(readFilters([])).toEqual({});
    expect(
      readFilters({ range: '30d', stage: 'nope', topicId: 'not-a-uuid', region: 'US', other: 1 }),
    ).toEqual({ range: '30d', region: 'US' });
  });

  it('checks the draft the editor saves', () => {
    const draft = {
      name: ' Board ',
      visibility: 'team',
      filters: { range: '7d' },
      widgets: [kpi('a')],
    };
    const parsed = dashboardDraftSchema.safeParse(draft);
    expect(parsed.success && parsed.data.name).toBe('Board');
    expect(dashboardDraftSchema.safeParse({ ...draft, name: '  ' }).success).toBe(false);
    expect(dashboardDraftSchema.safeParse({ ...draft, visibility: 'public' }).success).toBe(false);
  });
});
