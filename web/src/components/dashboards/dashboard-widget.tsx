'use client';

import { memo, useDeferredValue, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  ArrowRight,
  Columns3,
  Download,
  GripVertical,
  ImageDown,
  RotateCw,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';
import { CardImage, CardImageScope } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { BYTE_ORDER_MARK } from '@/lib/action-center/export';
import { saveBlob } from '@/lib/download';
import { widgetCsv, widgetCsvName } from '@/lib/dashboards/csv';
import { cn } from '@/lib/utils';
import { KpiRows } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_kpi-cards';
import { TrendCard } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_trend-card';
import { Leaderboard } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_leaderboard';
import { PlatformTable } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_platform-table';
import { TrendCard as MentionsTrendCard } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/mentions/_trend-card';
import { DomainsTable } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/citations/_domains-table';
import { inSourceScope } from '@/lib/citations/scope';
import { DEFAULT_DASHBOARD_RANGE, hasOwnFilters, widgetFilters } from '@/lib/dashboards/reads';
import {
  MAX_TREND_COMPETITORS,
  type DashboardFilters,
  type DashboardWidget,
} from '@/lib/dashboards/schema';
import type { InsightsData } from '@/lib/actions/tracking';
import type { CitationsOverview } from '@/lib/actions/citations';
import type { TrafficTrendPoint } from '@/lib/actions/traffic';
import type { MentionsOverview } from '@/lib/mentions-overview';
import type { ReadState } from './use-dashboard-reads';

// The chart library comes with the chart, not with the page.
const ReferralTrendChart = dynamic(
  () =>
    import('@/app/[locale]/(dashboard)/dashboard/traffic/_charts').then(
      (m) => m.ReferralTrendChart,
    ),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[220px] w-full" />,
  },
);

/** What the editor can do to a widget; absent when the dashboard is only viewed. */
export interface WidgetEditing {
  first: boolean;
  last: boolean;
  onMove: (delta: -1 | 1) => void;
  onResize: (w: DashboardWidget['w']) => void;
  onSettings: () => void;
  onRemove: () => void;
  /** The widget with settings changed on its card (the trend's pins). */
  onChange: (next: DashboardWidget) => void;
}

/**
 * About as tall as each card is with its figures in, so the ones under it
 * stay where they are when they come.
 */
export function widgetPlace(widget: Pick<DashboardWidget, 'type' | 'settings'>): string {
  switch (widget.type) {
    case 'kpi':
      return 'min-h-[174px]';
    case 'visibility-trend':
      return 'min-h-[464px]';
    case 'share-of-voice':
      return 'min-h-[400px]';
    case 'platform-breakdown':
      return 'min-h-[333px]';
    case 'cited-domains':
      return 'rows' in widget.settings && widget.settings.rows === 5
        ? 'min-h-[411px]'
        : 'min-h-[706px]';
    case 'mentions-trend':
      return 'min-h-[306px]';
    case 'ai-traffic':
      return 'min-h-[296px]';
    case 'note':
      return '';
  }
}

/** What a widget last showed: the read, and the filters it was read for. */
interface WidgetFigures {
  brandId: string;
  read: ReadState;
  filters: DashboardFilters;
}

/** Widths offered, as a share of the row. */
const SIZES: { w: DashboardWidget['w']; key: 'third' | 'half' | 'twoThirds' | 'full' }[] = [
  { w: 4, key: 'third' },
  { w: 6, key: 'half' },
  { w: 8, key: 'twoThirds' },
  { w: 12, key: 'full' },
];

const ICON_BUTTON =
  'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40';

/**
 * One widget of a custom dashboard (#3643): the same card its page shows,
 * on the data the dashboard read for it. The line above the card names a
 * widget's own title and range, and holds its tools: Download CSV when
 * viewed; move, size, settings and remove when edited. A widget whose read
 * failed offers Retry. Each card saves as a picture (#3892): from its own
 * header, or, for a KPI, which has no room there, from the line.
 */
export function DashboardWidgetView({
  brandId,
  dashboardName,
  widget,
  bar,
  read,
  onRetry,
  editing,
  shared,
}: {
  brandId: string;
  dashboardName: string;
  widget: DashboardWidget;
  bar: DashboardFilters;
  read: ReadState | undefined;
  onRetry: () => void;
  editing?: WidgetEditing;
  /** On a public link (PR 4): no way into the app, and CSV only when the link allows it. */
  shared?: { allowCsv: boolean };
}) {
  const t = useTranslations('dashboards');
  const own = hasOwnFilters(widget);
  const f = useMemo(() => widgetFilters(widget, bar), [widget, bar]);
  // A new range's figures are on their way: the last ones stay, dimmed, with
  // the range they were read for. A placeholder in their place is another
  // height, and every widget under it jumped.
  const waiting = !read || read.status === 'loading';
  const [last, setLast] = useState<WidgetFigures | null>(null);
  const kept = last?.brandId === brandId ? last : null;
  // Adjust-state-during-render: remembered as they are shown.
  if (read?.status === 'ok' && (kept?.read !== read || kept.filters !== f)) {
    setLast({ brandId, read, filters: f });
  }
  const held = waiting && kept !== null;
  const heldRead = held ? kept.read : read;
  const heldFilters = held ? kept.filters : f;
  // Every widget on the bar's range gets its figures in one answer: the cards
  // are drawn a piece at a time, so the page still scrolls and clicks meanwhile.
  const shownRead = useDeferredValue(heldRead);
  const shownFilters = useDeferredValue(heldFilters);
  const pending = held || (shownRead !== heldRead && shownRead?.status === 'ok');
  const name = widget.settings.title || t(`widgets.${widget.type}`);
  const caption = [
    widget.settings.title,
    own ? t(`ranges.${f.range ?? DEFAULT_DASHBOARD_RANGE}`) : null,
  ].filter(Boolean);
  const data = shownRead?.status === 'ok' ? shownRead.data : null;
  const csv = widget.type !== 'note' && data !== null && (!shared || shared.allowCsv);

  const download = () => {
    const text = widgetCsv(widget, data);
    if (text === null) return;
    const day = new Date().toISOString().slice(0, 10);
    saveBlob(
      new Blob([BYTE_ORDER_MARK, text], { type: 'text/csv;charset=utf-8;' }),
      widgetCsvName(dashboardName, name, day),
    );
    // Nobody is signed in on a public link.
    if (!shared) noteExport(brandId, 'dashboards', 'csv');
  };

  // The line's place is held for the download that comes with the figures.
  const csvLater = widget.type !== 'note' && waiting && (!shared || shared.allowCsv);
  const showLine = editing || caption.length > 0 || csv || csvLater;

  // The picture says the widget's own title and the dates of the figures on
  // screen. A public link has no pictures, as every page outside the app.
  const sentimentShown = useSentimentShown();
  const isKpi = widget.type === 'kpi';
  const kpiShown = isKpi && (sentimentShown || widget.settings.metric !== 'netSentiment');
  const kpiPicture = kpiShown && !shared && !editing && data !== null;
  const dates = t(`rangePhrase.${shownFilters.range ?? DEFAULT_DASHBOARD_RANGE}`);
  const imageRange = [isKpi ? null : widget.settings.title, dates].filter(Boolean).join(' · ');

  return (
    <CardImageScope
      range={shared ? null : imageRange}
      stale={pending}
      brandId={brandId}
      icon={ImageDown}
    >
      <div
        data-slot="dashboard-widget"
        data-widget={widget.type}
        data-card={isKpi ? 'box' : undefined}
        className="flex min-w-0 flex-1 flex-col gap-1"
      >
        {showLine && (
          <div
            className="flex min-h-7 items-center gap-0.5 ps-1"
            data-slot="widget-line"
            data-card-image="skip"
          >
            {editing && (
              <GripVertical
                className="size-4 shrink-0 cursor-grab text-muted-foreground"
                aria-hidden
                data-slot="widget-drag-handle"
              />
            )}
            <p
              className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
              data-slot="widget-caption"
            >
              {editing ? name : widget.type === 'note' ? '' : caption.join(' · ')}
            </p>
            {kpiPicture && (
              <CardImage card="dashboard-kpi" title={widget.settings.title || dashboardName} />
            )}
            {editing ? (
              <>
                <button
                  type="button"
                  className={ICON_BUTTON}
                  disabled={editing.first}
                  aria-label={t('edit.moveEarlier', { widget: name })}
                  onClick={() => editing.onMove(-1)}
                >
                  <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden />
                </button>
                <button
                  type="button"
                  className={ICON_BUTTON}
                  disabled={editing.last}
                  aria-label={t('edit.moveLater', { widget: name })}
                  onClick={() => editing.onMove(1)}
                >
                  <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden />
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    className={ICON_BUTTON}
                    aria-label={t('edit.size', { widget: name })}
                  >
                    <Columns3 className="size-3.5" aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuRadioGroup
                      value={String(widget.w)}
                      onValueChange={(v) => editing.onResize(Number(v) as DashboardWidget['w'])}
                    >
                      {SIZES.map((size) => (
                        <DropdownMenuRadioItem key={size.w} value={String(size.w)}>
                          {t(`sizes.${size.key}`)}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
                <button
                  type="button"
                  className={ICON_BUTTON}
                  aria-label={t('edit.settings', { widget: name })}
                  data-guide="widget-settings"
                  onClick={editing.onSettings}
                >
                  <Settings2 className="size-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  className={cn(ICON_BUTTON, 'hover:text-destructive')}
                  aria-label={t('edit.remove', { widget: name })}
                  onClick={editing.onRemove}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </>
            ) : (
              csv && (
                <button
                  type="button"
                  className={ICON_BUTTON}
                  // Not the last range's figures under the new range's name.
                  disabled={pending}
                  aria-label={t('csv.download', { widget: name })}
                  title={t('csv.download', { widget: name })}
                  onClick={download}
                  data-action="dashboards.csv"
                >
                  <Download className="size-3.5" aria-hidden />
                </button>
              )
            )}
          </div>
        )}
        <div
          data-slot="widget-body"
          aria-busy={pending || undefined}
          className={cn(
            'flex min-w-0 flex-1 flex-col [&>*]:flex-1',
            pending && 'pointer-events-none opacity-60',
          )}
        >
          <WidgetBody
            brandId={brandId}
            widget={widget}
            filters={shownFilters}
            read={shownRead}
            onRetry={onRetry}
            onChange={editing?.onChange}
            shared={Boolean(shared)}
          />
        </div>
      </div>
    </CardImageScope>
  );
}

/**
 * The widget's card. Drawn again only when its own read, settings or filters
 * change: a dashboard's charts are heavy, and dragging a widget or another
 * card's read arriving would otherwise draw every one of them.
 */
const WidgetBody = memo(function WidgetBody({
  brandId,
  widget,
  filters,
  read,
  onRetry,
  onChange,
  shared = false,
}: {
  brandId: string;
  widget: DashboardWidget;
  filters: DashboardFilters;
  read: ReadState | undefined;
  onRetry: () => void;
  onChange?: (next: DashboardWidget) => void;
  shared?: boolean;
}) {
  const t = useTranslations('dashboards');
  const router = useRouter();
  const [pinned, setPinned] = useState<string[] | null>(null);
  const trafficChart = useRef<HTMLDivElement>(null);

  if (widget.type === 'note') {
    return (
      <Card>
        {widget.settings.title && (
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{widget.settings.title}</CardTitle>
          </CardHeader>
        )}
        <CardContent
          className={cn('whitespace-pre-wrap text-sm', !widget.settings.title && 'pt-6')}
        >
          {widget.settings.text}
        </CardContent>
      </Card>
    );
  }

  if (!read || read.status === 'loading') {
    return (
      <Skeleton data-slot="widget-loading" className={cn('rounded-xl', widgetPlace(widget))} />
    );
  }
  if (read.status === 'error') {
    return (
      <Card data-slot="widget-error">
        <CardContent className="flex flex-col items-center justify-center gap-2 py-8 text-center">
          <p className="text-sm text-muted-foreground">{t('widget.loadFailed')}</p>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={onRetry}>
            <RotateCw className="h-3.5 w-3.5" aria-hidden />
            {t('widget.retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const range = filters.range ?? DEFAULT_DASHBOARD_RANGE;

  switch (widget.type) {
    case 'kpi':
    case 'visibility-trend':
    case 'share-of-voice':
    case 'platform-breakdown': {
      const insights = read.data as InsightsData;
      const trend = insights.trend && insights.trend.points.length > 0 ? insights.trend : null;
      const competitors = insights.competitors.brands.length > 1 ? insights.competitors : null;
      if (widget.type === 'kpi') {
        return (
          <KpiRows
            only={widget.settings.metric}
            summary={insights.summary}
            trend={trend}
            trackedPrompts={insights.trackedPrompts}
            coverage={insights.coverage}
            sov={insights.sov.byPlatform.length > 0 ? insights.sov : null}
            competitors={competitors}
            comparison={insights.comparison}
            series={insights.kpiSeries}
            onBreakdown={() => !shared && router.push('/dashboard/insights')}
            onNavigate={(path) => !shared && router.push(path)}
          />
        );
      }
      if (widget.type === 'visibility-trend') {
        const chosen = pinned ?? widget.settings.competitorIds ?? null;
        return (
          <TrendCard
            brandId={brandId}
            data={trend && chosen ? { ...trend, pinned: chosen } : trend}
            // A public link shows no markers: they open the workspace's actions.
            markers={shared ? null : insights.trendMarkers}
            rangeLabel={t(`rangePhrase.${range}`)}
            answers={insights.summary.totalResults}
            // The widget's own pins: never the brand's (the Overview's).
            savePins={false}
            onPinnedChange={(next) => {
              setPinned(next);
              // While editing, the pins become the widget's, saved with the dashboard.
              if (onChange && widget.type === 'visibility-trend')
                onChange({
                  ...widget,
                  settings: {
                    ...widget.settings,
                    competitorIds: next.slice(0, MAX_TREND_COMPETITORS),
                  },
                });
            }}
          />
        );
      }
      if (widget.type === 'share-of-voice') {
        if (!competitors) return <EmptyCard text={t('widget.noCompetitors')} />;
        return (
          <Leaderboard
            brands={competitors.brands}
            providerRows={competitors.providerRows}
            platforms={insights.platforms}
            answers={insights.summary.totalResults}
          />
        );
      }
      if (!insights.platforms || insights.platforms.length === 0) {
        return <EmptyCard text={t('widget.noData')} />;
      }
      return <PlatformTable rows={insights.platforms} />;
    }
    case 'cited-domains': {
      const overview = read.data as CitationsOverview;
      const scope = widget.settings.scope ?? 'all';
      const rows = overview.rows
        .filter((row) => inSourceScope(row.category, scope))
        .slice(0, widget.settings.rows ?? 10);
      return (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <CardTitle className="text-sm font-medium">{t('widgets.cited-domains')}</CardTitle>
              {rows.length > 0 && <CardImage card="cited-domains" />}
            </div>
          </CardHeader>
          <CardContent>
            <DomainsTable
              rows={rows}
              // No brand on a public link: no "add as competitor" there.
              brandId={shared ? '' : brandId}
              onAdded={onRetry}
              page={0}
              onPage={() => {}}
              filters={{ datePreset: range === '12m' ? 'custom' : range }}
              onResetFilters={() => !shared && router.push('/dashboard/citations')}
              hasAnyCitations={overview.rows.length > 0}
              loadFailed={false}
              onRetry={onRetry}
            />
          </CardContent>
        </Card>
      );
    }
    case 'mentions-trend':
      return <MentionsTrendCard overview={read.data as MentionsOverview} />;
    case 'ai-traffic': {
      const points = read.data as TrafficTrendPoint[];
      return (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <CardTitle className="text-sm font-medium">{t('widgets.ai-traffic')}</CardTitle>
              {points.length > 0 && !shared && (
                <CardImage card="ai-traffic" chartRef={trafficChart} />
              )}
            </div>
          </CardHeader>
          <CardContent>
            {points.length > 0 ? (
              <div ref={trafficChart}>
                <ReferralTrendChart data={points} />
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {t('widget.noTraffic')}
              </p>
            )}
          </CardContent>
        </Card>
      );
    }
  }
});

function EmptyCard({ text }: { text: string }) {
  return (
    <Card>
      <CardContent className="flex min-h-[140px] items-center justify-center text-sm text-muted-foreground">
        {text}
      </CardContent>
    </Card>
  );
}
