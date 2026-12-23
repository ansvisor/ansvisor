'use client';

import { cn } from '@/lib/utils';
import type { DashboardFilters, DashboardWidget } from '@/lib/dashboards/schema';
import { DashboardWidgetView } from './dashboard-widget';
import type { ReadState } from './use-dashboard-reads';

/** A widget's width on the 12-column grid; one column below the grid's own width. */
const SPAN: Record<DashboardWidget['w'], string> = {
  4: '@3xl:col-span-4',
  6: '@3xl:col-span-6',
  8: '@3xl:col-span-8',
  12: '@3xl:col-span-12',
};

/** The widgets in reading order: row by row, left to right. */
export function inLayoutOrder(widgets: DashboardWidget[]): DashboardWidget[] {
  return [...widgets].sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * A dashboard's widgets on a 12-column grid (no grid library): each widget
 * spans its width, in reading order, and the grid falls to one column when
 * its own width is narrow.
 */
export function DashboardGrid({
  brandId,
  widgets,
  bar,
  reads,
  onRetry,
}: {
  brandId: string;
  widgets: DashboardWidget[];
  bar: DashboardFilters;
  reads: Record<string, ReadState>;
  onRetry: () => void;
}) {
  return (
    <div className="@container">
      <div
        data-slot="dashboard-grid"
        className="grid grid-cols-1 items-stretch gap-4 @3xl:grid-cols-12"
      >
        {inLayoutOrder(widgets).map((widget) => (
          <div key={widget.id} className={cn('flex min-w-0', SPAN[widget.w])}>
            <DashboardWidgetView
              brandId={brandId}
              widget={widget}
              bar={bar}
              read={reads[widget.id]}
              onRetry={onRetry}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
