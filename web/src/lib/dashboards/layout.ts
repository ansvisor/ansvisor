import { GRID_COLUMNS, MAX_WIDGETS, type DashboardWidget, type WidgetType } from './schema';

/**
 * Custom dashboards (#3643): the editor's layout moves, without a grid
 * library. A dashboard is laid out in reading order: each widget takes its
 * width in the row, and starts a new row when it no longer fits. Moving a
 * widget changes its place in that order; packLayout works out x and y
 * from it, so a saved layout never has gaps or overlaps.
 */

/** The widgets in reading order: row by row, left to right. */
export function inLayoutOrder(widgets: DashboardWidget[]): DashboardWidget[] {
  return [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);
}

/** x and y for widgets in this order: left to right, a new row when one doesn't fit. */
export function packLayout(ordered: DashboardWidget[]): DashboardWidget[] {
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return ordered.map((widget) => {
    if (x + widget.w > GRID_COLUMNS) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    // The same object when it stays where it was, so its card isn't drawn again.
    const placed =
      widget.x === x && widget.y === y ? widget : ({ ...widget, x, y } as DashboardWidget);
    x += widget.w;
    rowHeight = Math.max(rowHeight, widget.h);
    return placed;
  });
}

/** One place earlier (-1) or later (+1) in reading order. */
export function moveWidget(
  widgets: DashboardWidget[],
  id: string,
  delta: -1 | 1,
): DashboardWidget[] {
  const ordered = inLayoutOrder(widgets);
  const from = ordered.findIndex((w) => w.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ordered.length) return widgets;
  [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
  return packLayout(ordered);
}

/** Dropped on another widget: takes that widget's place, the rest move along. */
export function moveWidgetTo(
  widgets: DashboardWidget[],
  id: string,
  targetId: string,
): DashboardWidget[] {
  if (id === targetId) return widgets;
  const ordered = inLayoutOrder(widgets);
  const from = ordered.findIndex((w) => w.id === id);
  const to = ordered.findIndex((w) => w.id === targetId);
  if (from < 0 || to < 0) return widgets;
  const [moved] = ordered.splice(from, 1);
  ordered.splice(to, 0, moved);
  return packLayout(ordered);
}

export function resizeWidget(
  widgets: DashboardWidget[],
  id: string,
  w: DashboardWidget['w'],
): DashboardWidget[] {
  return packLayout(
    inLayoutOrder(widgets).map((widget) =>
      widget.id === id ? ({ ...widget, w } as DashboardWidget) : widget,
    ),
  );
}

export function removeWidget(widgets: DashboardWidget[], id: string): DashboardWidget[] {
  return packLayout(inLayoutOrder(widgets).filter((widget) => widget.id !== id));
}

/** A widget with its own settings changed, its place kept. */
export function updateWidget(widgets: DashboardWidget[], next: DashboardWidget): DashboardWidget[] {
  return widgets.map((widget) => (widget.id === next.id ? next : widget));
}

/** A new widget's size and settings: the size its card reads best at. */
export function defaultWidget(type: WidgetType, id: string): DashboardWidget {
  const at = { id, x: 0, y: 0 };
  switch (type) {
    case 'kpi':
      return { ...at, type, w: 4, h: 2, settings: { metric: 'visibility' } };
    case 'note':
      return { ...at, type, w: 4, h: 2, settings: { text: '' } };
    case 'visibility-trend':
      return { ...at, type, w: 8, h: 4, settings: {} };
    case 'share-of-voice':
      return { ...at, type, w: 4, h: 4, settings: {} };
    default:
      return { ...at, type, w: 6, h: 4, settings: {} } as DashboardWidget;
  }
}

/** A fresh id for a widget of this type, unique on the dashboard. */
export function newWidgetId(widgets: DashboardWidget[], type: WidgetType): string {
  const taken = new Set(widgets.map((w) => w.id));
  for (let n = 1; ; n++) {
    const id = `${type}-${n}`;
    if (!taken.has(id)) return id;
  }
}

/** The dashboard with a new widget at its end; unchanged when it is full. */
export function addWidget(widgets: DashboardWidget[], type: WidgetType): DashboardWidget[] {
  if (widgets.length >= MAX_WIDGETS) return widgets;
  const widget = defaultWidget(type, newWidgetId(widgets, type));
  return packLayout([...inLayoutOrder(widgets), widget]);
}
