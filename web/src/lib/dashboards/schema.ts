import { z } from 'zod';
import { FUNNEL_STAGES } from '@/lib/funnel-stages';
import { KPI_KEYS } from '@/lib/insights-kpi-pins';

/**
 * Custom dashboards (#3643, 00665): the widgets a dashboard may hold and
 * the shape of what it saves, in a plain module so the server actions
 * (lib/actions/dashboards.ts), the page and its tests share one list.
 *
 * Each widget is one of the existing cards and reads what its page reads;
 * nothing here adds a read. A saved dashboard is checked against this
 * schema before it is written, and read back leniently: a widget whose type
 * or settings this version doesn't know is dropped, never an error.
 */

export const WIDGET_TYPES = [
  'kpi',
  'visibility-trend',
  'share-of-voice',
  'platform-breakdown',
  'cited-domains',
  'mentions-trend',
  'ai-traffic',
  'note',
] as const;
export type WidgetType = (typeof WIDGET_TYPES)[number];

/** Grid columns; a widget's width is one of these spans. */
export const GRID_COLUMNS = 12;
export const WIDGET_WIDTHS = [4, 6, 8, 12] as const;
/** Grid rows a widget is tall: S, M, L (a KPI is S). */
export const WIDGET_HEIGHTS = [2, 4, 6] as const;

export const MAX_WIDGETS = 24;
export const MAX_DASHBOARDS_PER_BRAND = 10;
export const MAX_DASHBOARD_NAME = 80;
export const MAX_WIDGET_TITLE = 60;
export const MAX_NOTE_TEXT = 500;
/** As many as the Overview's trend chart pins (MAX_PINNED_COMPETITORS). */
export const MAX_TREND_COMPETITORS = 5;

/** Date ranges a dashboard or a widget can follow (the shared control's, less custom). */
export const DASHBOARD_RANGES = ['7d', '30d', '90d', '12m'] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

/**
 * A filter set: the dashboard's bar, or a widget's own when it doesn't
 * follow the bar. A missing key means "all".
 */
export const dashboardFiltersSchema = z
  .object({
    range: z.enum(DASHBOARD_RANGES).optional(),
    platform: z.string().trim().min(1).max(40).optional(),
    region: z.string().trim().min(1).max(40).optional(),
    topicId: z.guid().optional(),
    stage: z.enum(FUNNEL_STAGES).optional(),
  })
  .strict();
export type DashboardFilters = z.infer<typeof dashboardFiltersSchema>;

const base = {
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  x: z
    .number()
    .int()
    .min(0)
    .max(GRID_COLUMNS - 1),
  y: z.number().int().min(0).max(1000),
  w: z.literal([...WIDGET_WIDTHS]),
  h: z.literal([...WIDGET_HEIGHTS]),
};

/** Settings every data widget has: its own title, and its own filters or none (follow the bar). */
const common = {
  title: z.string().trim().min(1).max(MAX_WIDGET_TITLE).optional(),
  filters: dashboardFiltersSchema.optional(),
};

const metric = z.enum(KPI_KEYS);

export const widgetSchema = z.discriminatedUnion('type', [
  z.object({
    ...base,
    type: z.literal('kpi'),
    settings: z.object({ ...common, metric }).strict(),
  }),
  z.object({
    ...base,
    type: z.literal('visibility-trend'),
    settings: z
      .object({
        ...common,
        metric: metric.optional(),
        competitorIds: z.array(z.guid()).max(MAX_TREND_COMPETITORS).optional(),
      })
      .strict(),
  }),
  z.object({
    ...base,
    type: z.literal('share-of-voice'),
    settings: z.object({ ...common, rows: z.literal([5, 10]).optional() }).strict(),
  }),
  z.object({
    ...base,
    type: z.literal('platform-breakdown'),
    settings: z.object({ ...common, metric: metric.optional() }).strict(),
  }),
  z.object({
    ...base,
    type: z.literal('cited-domains'),
    settings: z
      .object({
        ...common,
        scope: z.enum(['all', 'own', 'competitors', 'third_party']).optional(),
        rows: z.literal([5, 10]).optional(),
      })
      .strict(),
  }),
  z.object({
    ...base,
    type: z.literal('mentions-trend'),
    settings: z.object({ ...common }).strict(),
  }),
  z.object({
    ...base,
    type: z.literal('ai-traffic'),
    // The traffic reads take a date range only.
    settings: z
      .object({
        title: common.title,
        filters: z
          .object({ range: z.enum(DASHBOARD_RANGES).optional() })
          .strict()
          .optional(),
      })
      .strict(),
  }),
  z.object({
    ...base,
    type: z.literal('note'),
    settings: z
      .object({
        title: common.title,
        text: z.string().trim().max(MAX_NOTE_TEXT),
      })
      .strict(),
  }),
]);
export type DashboardWidget = z.infer<typeof widgetSchema>;

/** Two widgets that share an id would make editing one change both. */
export const widgetsSchema = z
  .array(widgetSchema)
  .max(MAX_WIDGETS)
  .refine((ws) => new Set(ws.map((w) => w.id)).size === ws.length, 'duplicate widget id')
  .refine((ws) => ws.every((w) => w.x + w.w <= GRID_COLUMNS), 'widget past the grid');

export const DASHBOARD_VISIBILITIES = ['private', 'team'] as const;
export type DashboardVisibility = (typeof DASHBOARD_VISIBILITIES)[number];

export const dashboardNameSchema = z.string().trim().min(1).max(MAX_DASHBOARD_NAME);

/** What the editor saves. */
export const dashboardDraftSchema = z
  .object({
    name: dashboardNameSchema,
    visibility: z.enum(DASHBOARD_VISIBILITIES),
    filters: dashboardFiltersSchema,
    widgets: widgetsSchema,
  })
  .strict();
export type DashboardDraft = z.infer<typeof dashboardDraftSchema>;

/**
 * A stored widgets value, read leniently: anything that isn't a widget this
 * version knows is left out, and so is a second widget with an id already
 * seen. Never throws.
 */
export function readWidgets(value: unknown): DashboardWidget[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: DashboardWidget[] = [];
  for (const item of value.slice(0, MAX_WIDGETS)) {
    const parsed = widgetSchema.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    if (parsed.data.x + parsed.data.w > GRID_COLUMNS) continue;
    seen.add(parsed.data.id);
    out.push(parsed.data);
  }
  return out;
}

/** A stored filters value, read leniently: unknown or bad keys are dropped. */
export function readFilters(value: unknown): DashboardFilters {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, unknown> = {};
  const shape = dashboardFiltersSchema.shape;
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    const parsed = shape[key].safeParse((value as Record<string, unknown>)[key]);
    if (parsed.success && parsed.data !== undefined) out[key] = parsed.data;
  }
  return out as DashboardFilters;
}

/**
 * The starting layouts offered on an empty dashboard: only v1 widgets, no
 * model involved. Each returns fresh widgets for one brand's dashboard.
 */
export const DASHBOARD_TEMPLATES = ['board', 'competitors', 'sources'] as const;
export type DashboardTemplate = (typeof DASHBOARD_TEMPLATES)[number];

export function templateWidgets(template: DashboardTemplate): DashboardWidget[] {
  switch (template) {
    case 'board':
      return [
        { id: 'kpi-1', type: 'kpi', x: 0, y: 0, w: 4, h: 2, settings: { metric: 'visibility' } },
        { id: 'kpi-2', type: 'kpi', x: 4, y: 0, w: 4, h: 2, settings: { metric: 'shareOfVoice' } },
        { id: 'kpi-3', type: 'kpi', x: 8, y: 0, w: 4, h: 2, settings: { metric: 'avgPosition' } },
        { id: 'trend', type: 'visibility-trend', x: 0, y: 2, w: 8, h: 4, settings: {} },
        { id: 'sov', type: 'share-of-voice', x: 8, y: 2, w: 4, h: 4, settings: {} },
        { id: 'domains', type: 'cited-domains', x: 0, y: 6, w: 6, h: 4, settings: {} },
        { id: 'traffic', type: 'ai-traffic', x: 6, y: 6, w: 6, h: 4, settings: {} },
      ];
    case 'competitors':
      return [
        { id: 'trend', type: 'visibility-trend', x: 0, y: 0, w: 12, h: 4, settings: {} },
        { id: 'sov', type: 'share-of-voice', x: 0, y: 4, w: 6, h: 4, settings: {} },
        { id: 'platforms', type: 'platform-breakdown', x: 6, y: 4, w: 6, h: 4, settings: {} },
      ];
    case 'sources':
      return [
        { id: 'domains', type: 'cited-domains', x: 0, y: 0, w: 6, h: 4, settings: {} },
        { id: 'mentions', type: 'mentions-trend', x: 6, y: 0, w: 6, h: 4, settings: {} },
        { id: 'traffic', type: 'ai-traffic', x: 0, y: 4, w: 12, h: 4, settings: {} },
      ];
  }
}
