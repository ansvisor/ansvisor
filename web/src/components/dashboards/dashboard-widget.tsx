'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { RotateCw } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { KpiRows } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_kpi-cards';
import { TrendCard } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_trend-card';
import { Leaderboard } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_leaderboard';
import { PlatformTable } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_platform-table';
import { TrendCard as MentionsTrendCard } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/mentions/_trend-card';
import { DomainsTable } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/citations/_domains-table';
import { ReferralTrendChart } from '@/app/[locale]/(dashboard)/dashboard/traffic/_charts';
import { inSourceScope } from '@/lib/citations/scope';
import { DEFAULT_DASHBOARD_RANGE, hasOwnFilters, widgetFilters } from '@/lib/dashboards/reads';
import type { DashboardFilters, DashboardWidget } from '@/lib/dashboards/schema';
import type { InsightsData } from '@/lib/actions/tracking';
import type { CitationsOverview } from '@/lib/actions/citations';
import type { TrafficTrendPoint } from '@/lib/actions/traffic';
import type { MentionsOverview } from '@/lib/mentions-overview';
import type { ReadState } from './use-dashboard-reads';

/**
 * One widget of a custom dashboard (#3643): the same card its page shows,
 * on the data the dashboard read for it. A widget with its own filters says
 * which above its card; one whose read failed offers Retry.
 */
export function DashboardWidgetView({
  brandId,
  widget,
  bar,
  read,
  onRetry,
}: {
  brandId: string;
  widget: DashboardWidget;
  bar: DashboardFilters;
  read: ReadState | undefined;
  onRetry: () => void;
}) {
  const t = useTranslations('dashboards');
  const own = hasOwnFilters(widget);
  const f = widgetFilters(widget, bar);
  const caption = [
    widget.settings.title,
    own ? t(`ranges.${f.range ?? DEFAULT_DASHBOARD_RANGE}`) : null,
  ].filter(Boolean);

  return (
    <div
      data-slot="dashboard-widget"
      data-widget={widget.type}
      className="flex min-w-0 flex-1 flex-col gap-1.5"
    >
      {caption.length > 0 && widget.type !== 'note' && (
        <p className="truncate px-1 text-xs text-muted-foreground" data-slot="widget-caption">
          {caption.join(' · ')}
        </p>
      )}
      <div className="flex min-w-0 flex-1 flex-col [&>*]:flex-1">
        <WidgetBody brandId={brandId} widget={widget} filters={f} read={read} onRetry={onRetry} />
      </div>
    </div>
  );
}

function WidgetBody({
  brandId,
  widget,
  filters,
  read,
  onRetry,
}: {
  brandId: string;
  widget: DashboardWidget;
  filters: DashboardFilters;
  read: ReadState | undefined;
  onRetry: () => void;
}) {
  const t = useTranslations('dashboards');
  const router = useRouter();
  const [pinned, setPinned] = useState<string[] | null>(null);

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
    return <Skeleton data-slot="widget-loading" className="min-h-[140px] rounded-xl" />;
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
            onBreakdown={() => router.push('/dashboard/insights')}
            onNavigate={(path) => router.push(path)}
          />
        );
      }
      if (widget.type === 'visibility-trend') {
        const chosen = pinned ?? widget.settings.competitorIds ?? null;
        return (
          <TrendCard
            brandId={brandId}
            data={trend && chosen ? { ...trend, pinned: chosen } : trend}
            markers={insights.trendMarkers}
            rangeLabel={t(`rangePhrase.${range}`)}
            answers={insights.summary.totalResults}
            onPinnedChange={setPinned}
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
            <CardTitle className="text-sm font-medium">{t('widgets.cited-domains')}</CardTitle>
          </CardHeader>
          <CardContent>
            <DomainsTable
              rows={rows}
              brandId={brandId}
              onAdded={onRetry}
              page={0}
              onPage={() => {}}
              filters={{ datePreset: range === '12m' ? 'custom' : range }}
              onResetFilters={() => router.push('/dashboard/citations')}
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
            <CardTitle className="text-sm font-medium">{t('widgets.ai-traffic')}</CardTitle>
          </CardHeader>
          <CardContent>
            {points.length > 0 ? (
              <ReferralTrendChart data={points} />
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
}

function EmptyCard({ text }: { text: string }) {
  return (
    <Card>
      <CardContent className="flex min-h-[140px] items-center justify-center text-sm text-muted-foreground">
        {text}
      </CardContent>
    </Card>
  );
}
