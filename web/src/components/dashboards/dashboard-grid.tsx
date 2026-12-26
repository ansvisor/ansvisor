'use client';

import { useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { inLayoutOrder } from '@/lib/dashboards/layout';
import {
  templateWidgets,
  type DashboardFilters,
  type DashboardWidget,
} from '@/lib/dashboards/schema';
import { DashboardWidgetView, widgetPlace, type WidgetEditing } from './dashboard-widget';
import type { ReadState } from './use-dashboard-reads';

/** A widget's width on the 12-column grid; one column below the grid's own width. */
const SPAN: Record<DashboardWidget['w'], string> = {
  4: '@3xl:col-span-4',
  6: '@3xl:col-span-6',
  8: '@3xl:col-span-8',
  12: '@3xl:col-span-12',
};

/** What the editor does with the layout; absent when the dashboard is only viewed. */
export interface GridEditing {
  onMove: (id: string, delta: -1 | 1) => void;
  /** A widget dragged onto another takes its place. */
  onDrop: (id: string, targetId: string) => void;
  onResize: (id: string, w: DashboardWidget['w']) => void;
  onSettings: (id: string) => void;
  onRemove: (id: string) => void;
  onChange: (next: DashboardWidget) => void;
}

/**
 * A dashboard's widgets on a 12-column grid (no grid library): each widget
 * spans its width, in reading order, and the grid falls to one column when
 * its own width is narrow. While editing, a widget can be dragged onto
 * another to take its place (the arrows do the same from the keyboard).
 */
export function DashboardGrid({
  brandId,
  dashboardName,
  widgets,
  bar,
  reads,
  onRetry,
  editing,
  shared,
}: {
  brandId: string;
  dashboardName: string;
  widgets: DashboardWidget[];
  bar: DashboardFilters;
  reads: Record<string, ReadState>;
  onRetry: () => void;
  editing?: GridEditing;
  shared?: { allowCsv: boolean };
}) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const ordered = inLayoutOrder(widgets);

  return (
    <div className="@container">
      <div
        data-slot="dashboard-grid"
        className="grid grid-cols-1 items-stretch gap-4 @3xl:grid-cols-12"
      >
        {ordered.map((widget, index) => {
          const tools: WidgetEditing | undefined = editing && {
            first: index === 0,
            last: index === ordered.length - 1,
            onMove: (delta) => editing.onMove(widget.id, delta),
            onResize: (w) => editing.onResize(widget.id, w),
            onSettings: () => editing.onSettings(widget.id),
            onRemove: () => editing.onRemove(widget.id),
            onChange: editing.onChange,
          };
          return (
            <div
              key={widget.id}
              data-widget-id={widget.id}
              className={cn(
                'flex min-w-0',
                SPAN[widget.w],
                editing && 'rounded-xl outline-1 outline-offset-4 outline-border outline-dashed',
                dragged === widget.id && 'opacity-50',
                over === widget.id && dragged !== widget.id && 'outline-2 outline-primary',
              )}
              draggable={Boolean(editing)}
              onDragStart={(e) => {
                if (!editing) return;
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', widget.id);
                setDragged(widget.id);
              }}
              onDragOver={(e) => {
                if (!editing || !dragged) return;
                e.preventDefault();
                if (over !== widget.id) setOver(widget.id);
              }}
              onDragLeave={() => over === widget.id && setOver(null)}
              onDrop={(e) => {
                if (!editing || !dragged) return;
                e.preventDefault();
                editing.onDrop(dragged, widget.id);
                setDragged(null);
                setOver(null);
              }}
              onDragEnd={() => {
                setDragged(null);
                setOver(null);
              }}
            >
              <DashboardWidgetView
                brandId={brandId}
                dashboardName={dashboardName}
                widget={widget}
                bar={bar}
                read={reads[widget.id]}
                onRetry={onRetry}
                editing={tools}
                shared={shared}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Before the dashboard is known: the first template's cards, as most dashboards start. */
export function DashboardGridSkeleton() {
  return (
    <div className="@container" aria-hidden data-slot="dashboard-grid-loading">
      <div className="grid grid-cols-1 items-stretch gap-4 @3xl:grid-cols-12">
        {templateWidgets('board').map((widget) => (
          <div key={widget.id} className={cn('flex min-w-0 pt-8', SPAN[widget.w])}>
            <Skeleton className={cn('flex-1 rounded-xl', widgetPlace(widget))} />
          </div>
        ))}
      </div>
    </div>
  );
}
