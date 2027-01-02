'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { TrendingDown, TrendingUp, Minus, AlertTriangle } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { CardImage } from '@/components/card-image';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { numberFormat, type NumberFormat } from '@/lib/number-format';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import { getInsightsBreakdown } from '@/lib/visibility-reads';
import {
  pickDriver,
  type BreakdownFilters,
  type BreakdownMetric,
  type BreakdownRow,
  type InsightsBreakdown,
} from '@/lib/insights-breakdown';
import { sortBreakdownRowsForDisplay } from './breakdown-display';
import { ABOUT_THE_SAME } from './kpi-format';
import { AnswersTab } from './_answers-tab';
import { TABLE_SURFACE } from '@/components/ui/table-surface';

/** The panel's tabs: each kind of slice it lists, and the answers behind the number. */
export type BreakdownTab = 'prompts' | 'platforms' | 'topics' | 'answers';

type SheetT = ReturnType<typeof useTranslations<'insights.breakdownSheet'>>;

/** The unit after a metric's value: "/100" for Visibility (#3815), none for counts. */
const unitOf = (metric: BreakdownMetric, t: SheetT) =>
  metric === 'visibility' ? t('outOf100') : '';

interface Props {
  brandId: string | null;
  metric: BreakdownMetric | null;
  onOpenChange: (open: boolean) => void;
  /** The window and filters the cards were loaded with, so the panel explains their numbers. */
  filters?: BreakdownFilters;
  /** The tab to open on, e.g. the one a "Why it changed" row belongs to; Prompts by default. */
  initialTab?: BreakdownTab;
}

export function MetricBreakdownSheet({
  brandId,
  metric,
  onOpenChange,
  filters,
  initialTab,
}: Props) {
  const open = Boolean(brandId && metric);
  const t = useTranslations('insights.breakdownSheet');
  const locale = useLocale();
  const caughtError = useCaughtErrorText();
  const [data, setData] = useState<InsightsBreakdown | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters is passed as a fresh object each render from the parent — derive a
  // stable cache key so the fetch effect doesn't re-run needlessly.
  const filtersKey = useMemo(() => JSON.stringify(filters ?? {}), [filters]);

  const [pictured, setPictured] = useState(false);
  useEffect(() => {
    if (!open || !brandId || !metric) {
      setData(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    getInsightsBreakdown(brandId, metric, filters, locale)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(caughtError(err, t('loadFailed')));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // filtersKey is the stable dependency; `filters` is intentionally omitted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, brandId, metric, filtersKey, locale, caughtError, t]);

  const tCompare = useTranslations('insights.compareWith');
  const title = metric ? t('title', { metric }) : '';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <div data-card="" className="flex min-h-0 flex-1 flex-col">
          <SheetHeader className="border-b px-5 py-4 pe-12">
            <div className="flex items-start justify-between gap-2">
              <SheetTitle className="text-base" data-card-image="skip">
                {title}
              </SheetTitle>
              {pictured && <CardImage card={`${metric}-breakdown`} title={title} />}
            </div>
            <SheetDescription className="text-xs">
              {!data
                ? t('compareHint')
                : data.windowDays === null
                  ? t('allTimeHint')
                  : filters?.previousDays
                    ? tCompare('sheet')
                    : t('lastVsPrevious', { days: data.windowDays })}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-5 py-4">
            {loading && <BreakdownSkeleton />}

            {error && !loading && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <div>{error}</div>
              </div>
            )}

            {!loading && !error && data && metric && (
              <BreakdownBody
                data={data}
                metric={metric}
                initialTab={initialTab}
                brandId={brandId!}
                filters={filters}
                onPictured={setPictured}
              />
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function BreakdownSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-8 w-60" />
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

function BreakdownBody({
  data,
  metric,
  initialTab,
  brandId,
  filters,
  onPictured,
}: {
  data: InsightsBreakdown;
  metric: BreakdownMetric;
  initialTab?: BreakdownTab;
  brandId: string;
  filters?: BreakdownFilters;
  /** Whether the tab open is a table to save as a picture: not the answers, nor an empty one. */
  onPictured: (pictured: boolean) => void;
}) {
  const [tab, setTab] = useState<BreakdownTab>(initialTab ?? 'prompts');
  const t = useTranslations('insights.breakdownSheet');
  const f = numberFormat(useLocale());
  const samePrompts = data.comparison?.basis === 'same';
  const newCount = data.comparison?.newPrompts ?? 0;

  const pickRows = () =>
    tab === 'prompts' ? data.byPrompt : tab === 'platforms' ? data.byPlatform : data.byTopic;
  const sliceKind = tab === 'answers' ? 'prompts' : tab;
  const pictured = tab !== 'answers' && pickRows().length > 0;
  useEffect(() => {
    onPictured(pictured);
    return () => onPictured(false);
  }, [pictured, onPictured]);

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="rounded-lg border bg-muted/30 p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">
              {data.windowDays === null ? t('allTime') : t('current', { days: data.windowDays })}
            </div>
            <div className="text-2xl font-semibold tabular-nums">
              {formatValue(data.curTotal, metric, f)}
              <span className="text-sm font-normal text-muted-foreground">{unitOf(metric, t)}</span>
            </div>
            {data.windowDays !== null && (
              <div className="text-xs text-muted-foreground">
                {samePrompts && data.comparison!.samePrompts === 0 ? (
                  t('noSamePrompt')
                ) : samePrompts ? (
                  <>
                    {t('samePrompts', { count: data.comparison!.samePrompts })}{' '}
                    <span className="tabular-nums">
                      {data.prevTotal === null ? '—' : formatValue(data.prevTotal, metric, f)} →{' '}
                      {formatValue(data.comparedCur, metric, f)}
                      {unitOf(metric, t)}
                    </span>
                  </>
                ) : (
                  <>
                    {t('vsPrevious')}{' '}
                    {data.prevTotal === null ? (
                      t('noData')
                    ) : (
                      <span className="tabular-nums">
                        {formatValue(data.prevTotal, metric, f)}
                        {unitOf(metric, t)}
                      </span>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          {data.delta !== null && (
            <DeltaPill delta={data.delta} deltaPct={data.deltaPct} metric={metric} big />
          )}
        </div>
        <RootCauseSummary data={data} metric={metric} />
        {newCount > 0 && (
          <div className="mt-2 border-t pt-2 text-xs text-muted-foreground">
            {samePrompts
              ? t('newNotCounted', { count: newCount })
              : t('newIncluded', { count: newCount })}
          </div>
        )}
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList className="w-full">
          <TabsTrigger value="prompts">
            {t('tabs.prompts')}
            <Badge variant="secondary" className="ms-1.5 h-5 px-1.5 text-[10px]">
              {data.byPrompt.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="platforms">
            {t('tabs.platforms')}
            <Badge variant="secondary" className="ms-1.5 h-5 px-1.5 text-[10px]">
              {data.byPlatform.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="topics">
            {t('tabs.topics')}
            <Badge variant="secondary" className="ms-1.5 h-5 px-1.5 text-[10px]">
              {data.byTopic.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="answers">{t('tabs.answers')}</TabsTrigger>
        </TabsList>

        <TabsContent value={tab} className="mt-3">
          {tab === 'answers' ? (
            <AnswersTab brandId={brandId} metric={metric} filters={filters} />
          ) : (
            <BreakdownTable
              rows={pickRows()}
              metric={metric}
              kind={sliceKind}
              comparable={data.windowDays !== null}
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function RootCauseSummary({ data, metric }: { data: InsightsBreakdown; metric: BreakdownMetric }) {
  const t = useTranslations('insights.breakdownSheet');
  const f = numberFormat(useLocale());
  const isDrop = (data.delta ?? 0) < 0;
  const topPrompt = pickDriver(data.byPrompt, data.delta);
  const topPlatform = pickDriver(data.byPlatform, data.delta);

  if (!topPrompt) {
    return (
      <div className="mt-2 text-xs text-muted-foreground leading-relaxed">{data.rootCause}</div>
    );
  }

  return (
    <div className="mt-2 text-xs text-muted-foreground leading-relaxed">
      {t('biggest', { direction: isDrop ? 'down' : 'up' })}{' '}
      <Link
        href={`/dashboard/prompts/${topPrompt.id}`}
        className="font-medium text-foreground underline-offset-2 hover:underline"
      >
        &quot;{truncate(topPrompt.label, 60)}&quot;
      </Link>{' '}
      {formatContribution(topPrompt, metric, f, t)}.
      {topPlatform && (
        <>
          {' '}
          {t('topPlatform', {
            direction: isDrop ? 'down' : 'up',
            platform: topPlatform.label,
          })}{' '}
          {formatContribution(topPlatform, metric, f, t)}.
        </>
      )}
    </div>
  );
}

function BreakdownTable({
  rows,
  metric,
  kind,
  comparable,
}: {
  rows: BreakdownRow[];
  metric: BreakdownMetric;
  kind: 'prompts' | 'platforms' | 'topics';
  /** False for All time: no previous window, so no Prev or Change column. */
  comparable: boolean;
}) {
  const t = useTranslations('insights.breakdown');
  const tSheet = useTranslations('insights.breakdownSheet');
  const f = numberFormat(useLocale());
  if (rows.length === 0) {
    return <div className="py-10 text-center text-sm text-muted-foreground">{tSheet('empty')}</div>;
  }

  return (
    <div className={cn('overflow-hidden rounded-md border', TABLE_SURFACE)}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className="text-start font-medium px-3 py-2">{tSheet('columns.name')}</th>
            {comparable && (
              <th className="text-end font-medium px-2 py-2 w-16">{tSheet('columns.prev')}</th>
            )}
            <th className="text-end font-medium px-2 py-2 w-16">{tSheet('columns.cur')}</th>
            {comparable && (
              <th className="text-end font-medium px-2 py-2 w-24">{tSheet('columns.change')}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {sortBreakdownRowsForDisplay(rows).map((r) => (
            <tr key={r.id} className="border-b last:border-b-0 hover:bg-muted/30">
              <td className="px-3 py-2.5 min-w-0">
                {kind === 'prompts' ? (
                  <Link
                    href={`/dashboard/prompts/${r.id}`}
                    className="line-clamp-2 text-sm transition-colors hover:text-primary hover:underline"
                  >
                    {r.label}
                  </Link>
                ) : (
                  <div className="line-clamp-2 text-sm">{r.label}</div>
                )}
                {r.sublabel && (
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{r.sublabel}</div>
                )}
              </td>
              {/* A window without answers for the row is "No data", never a 0
                  to change from; a score on under 20 answers is a low sample (VIS-005). */}
              {comparable && (
                <td className="px-2 py-2 text-end tabular-nums text-muted-foreground">
                  {r.prev === null ? (
                    '—'
                  ) : r.prevRuns === 0 ? (
                    <span className="whitespace-nowrap text-xs">{t('noData')}</span>
                  ) : (
                    formatValue(r.prev, metric, f)
                  )}
                </td>
              )}
              <td
                className={cn(
                  'px-2 py-2 text-end tabular-nums',
                  r.curRuns === 0 && 'text-muted-foreground',
                )}
              >
                {r.curRuns === 0 ? (
                  <span className="whitespace-nowrap text-xs">{t('noData')}</span>
                ) : (
                  formatValue(r.cur, metric, f)
                )}
              </td>
              {comparable && (
                <td className="px-2 py-2 text-end">
                  {r.prevRuns === 0 || r.curRuns === 0 ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : metric === 'visibility' &&
                    Math.min(r.prevRuns, r.curRuns) < LOW_SAMPLE_ANSWERS ? (
                    <span className="text-xs text-muted-foreground">{t('lowSample')}</span>
                  ) : (
                    <DeltaPill delta={r.delta ?? 0} deltaPct={r.deltaPct} metric={metric} />
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeltaPill({
  delta,
  deltaPct,
  metric,
  big = false,
}: {
  delta: number;
  deltaPct: number | null;
  metric: BreakdownMetric;
  big?: boolean;
}) {
  const tChange = useTranslations('metrics.change');
  const f = numberFormat(useLocale());
  // A score that moved under 1 either way reads "about the same" (#3815).
  const same = metric === 'visibility' && Math.abs(delta) < ABOUT_THE_SAME;
  if (delta === 0 || same) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-0.5 text-muted-foreground tabular-nums',
          big ? 'text-sm' : 'text-xs',
        )}
      >
        <Minus className={big ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
        {same ? tChange('same') : f.number(0)}
      </span>
    );
  }

  const positive = delta > 0;
  const Icon = positive ? TrendingUp : TrendingDown;
  const color = positive ? 'text-green-600 dark:text-green-400' : 'text-red-500';

  // Counts lead with how many were won or lost, the percent beside it
  // (#3815: "120 fewer (−43%)"); Visibility's change is a plain number
  // beside the before and after, never "pts".
  const sign = positive ? '+' : '−';
  const primary =
    metric === 'visibility'
      ? `${sign}${f.number(Math.abs(delta))}`
      : tChange(positive ? 'more' : 'fewer', { value: f.number(Math.abs(delta)) });
  const secondary =
    metric !== 'visibility' && deltaPct !== null ? `${sign}${f.percent(Math.abs(deltaPct))}` : null;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 font-medium whitespace-nowrap tabular-nums',
        big ? 'text-sm' : 'text-xs',
        color,
      )}
    >
      <Icon className={big ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
      <span>{primary}</span>
      {secondary && (
        <span className={cn('font-normal text-muted-foreground', big ? 'text-xs' : 'text-[10px]')}>
          ({secondary})
        </span>
      )}
    </span>
  );
}

function formatValue(value: number, metric: BreakdownMetric, f: NumberFormat): string {
  return f.number(metric === 'visibility' ? Math.round(value * 10) / 10 : value);
}

function formatContribution(
  row: BreakdownRow,
  metric: BreakdownMetric,
  f: NumberFormat,
  t: SheetT,
): string {
  const delta = row.delta ?? 0;
  const direction = delta < 0 ? 'down' : 'up';
  const abs = Math.abs(delta);

  if (metric === 'visibility') {
    return t('contributionPts', { direction, value: f.number(Math.round(abs * 10) / 10) });
  }

  const core = t('contributionMentions', { direction, count: abs });
  if (row.deltaPct === null) return core;
  const sign = row.deltaPct < 0 ? '−' : '+';
  return `${core} (${sign}${f.percent(Math.abs(row.deltaPct))})`;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
