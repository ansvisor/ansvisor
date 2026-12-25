'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InfoTip } from '@/components/settings/info-tip';
import { ReadError } from '@/components/brand-visibility/read-error';
import { HideCardButton } from './_hide-card-button';
import { TrafficSetupDialog } from './_traffic-setup-dialog';
import { getInsightsSections } from '@/lib/visibility-reads';
import { getTrafficSources, getTrafficTrend } from '@/lib/traffic-reads';
import { getDateRange } from '@/lib/date-range';
import { actionTexts } from '@/lib/action-center/display';
import { getPlatformColor, PLATFORM_FALLBACK_COLOR } from '@/lib/platform-colors';
import { getPlatformName } from '@/lib/traffic-platforms';
import { snippetMailto } from '@/lib/traffic-snippet-message';
import { numberFormat } from '@/lib/number-format';
import { changeFrom, changeWords } from './kpi-format';
import { cn } from '@/lib/utils';
import {
  DEFAULT_EARNED_PERIOD,
  axisTicks,
  EDGE_DAYS,
  chartPaths,
  earnedMarkers,
  earnedTraffic,
  earnedWindow,
  ladderWindows,
  monthlyGains,
  periodLength,
  platformSplit,
  rankLadder,
  rankOf,
  scoreDays,
  startDayOf,
  trafficConnected,
  utcDay,
  visibilityChange,
  type EarnedMarker,
  type EarnedPeriod,
  type EarnedTraffic,
  type EarnedWindow,
} from '@/lib/insights-earned';

const CHART_WIDTH = 560;
const CHART_HEIGHT = 120;
/** The card's height while it reads, so nothing below it moves when it arrives. */
const CARD_MIN_HEIGHT = 'min-h-[420px]';

/** The reads the card makes: the Overview's own, through the routes that run them side by side. */
export interface EarnedReads {
  sections: typeof getInsightsSections;
  trafficSources: typeof getTrafficSources;
  trafficTrend: typeof getTrafficTrend;
}

const DEFAULT_READS: EarnedReads = {
  sections: getInsightsSections,
  trafficSources: getTrafficSources,
  trafficTrend: getTrafficTrend,
};

interface EarnedData {
  range: EarnedWindow;
  days: { day: string; value: number }[];
  change: { start: number; now: number; change: number } | null;
  gains: { month: string; gain: number }[];
  markers: EarnedMarker[];
  ladder: { ranks: number[]; count: number } | null;
  /** Null when AI traffic isn't connected; undefined when its read failed (the part is left out). */
  traffic: EarnedTraffic | null | undefined;
}

const windowOpts = (from: string, to: string) => getDateRange('custom', { from, to });

async function readEarned(
  reads: EarnedReads,
  brandId: string,
  range: EarnedWindow,
): Promise<EarnedData> {
  const rungs = ladderWindows(range);
  const rank = (w: { from: string; to: string } | null) =>
    w
      ? reads
          .sections(brandId, windowOpts(w.from, w.to), ['competitors'])
          .then((r) => rankOf(r.sections.competitors?.brands))
          .catch(() => null)
      : Promise.resolve(null);
  const traffic = reads
    .trafficSources(brandId)
    .then(async (sources) => {
      if (!trafficConnected(sources)) return null;
      const points = await reads.trafficTrend(brandId, {
        dateFrom: `${range.from}T00:00:00.000Z`,
        dateTo: `${range.to}T23:59:59.999Z`,
      });
      return earnedTraffic(points, range);
    })
    .catch(() => undefined);

  const [sections, start, middle, now, visits] = await Promise.all([
    reads.sections(brandId, windowOpts(range.from, range.to), ['trend', 'trendMarkers']),
    rank(rungs.start),
    rank(rungs.middle),
    rank(rungs.now),
    traffic,
  ]);
  if (sections.failedSections.includes('trend')) throw new Error('trend');
  const daily = sections.sections.trend?.daily ?? [];
  const days = scoreDays(daily);
  const change = visibilityChange(days);
  return {
    range,
    days,
    change,
    gains: change ? monthlyGains(days, change.start) : [],
    markers: earnedMarkers(sections.sections.trendMarkers, daily),
    ladder: rankLadder(start, middle, now),
    traffic: visits,
  };
}

function monthLabel(month: string, locale: string, long = false): string {
  return new Date(`${month}-15T00:00:00Z`).toLocaleDateString(locale, {
    month: long ? 'long' : 'short',
    timeZone: 'UTC',
  });
}

function UpPill({ value, suffix = '' }: { value: string; suffix?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[13px] font-semibold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-400">
      {value}
      {suffix}
    </span>
  );
}

function ChangePill({ change, text }: { change: number; text: string }) {
  if (change > 0) return <UpPill value={`▲ ${text}`} />;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[13px] font-semibold',
        change < 0
          ? 'bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-400'
          : 'bg-muted text-muted-foreground',
      )}
    >
      {change < 0 ? `▼ ${text}` : text}
    </span>
  );
}

function Chart({ data, locale }: { data: EarnedData; locale: string }) {
  const t = useTranslations('insights.earned');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const f = numberFormat(locale);
  const plot = CHART_HEIGHT - 10;
  const { line, area, x, y, low, high } = chartPaths(
    data.days,
    data.range.from,
    data.range.to,
    CHART_WIDTH,
    plot,
    10,
  );
  const ticks = axisTicks(low, high);
  const first = data.days[0];
  const last = data.days[data.days.length - 1];
  // Where a point sits in the plot, as a share of its width and height:
  // the SVG stretches to the card, so text and dots are placed in HTML.
  // Physical left, in Arabic too: the SVG draws time from
  // left to right, so its dots and labels follow it, not the text direction.
  const left = (day: string) => `${(x(day) / CHART_WIDTH) * 100}%`;
  const center = { transform: 'translate(-50%, -50%)' };
  const above = (x: string) => ({ transform: `translate(${x}, calc(-100% - 6px))` });
  const top = (value: number) => `${(y(value) / CHART_HEIGHT) * 100}%`;
  const dayLabel = (day: string) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  const middle = dayLabel(
    new Date((Date.parse(data.range.from) + Date.parse(data.range.to)) / 2)
      .toISOString()
      .slice(0, 10),
  );

  return (
    <figure className="my-2.5" data-testid="earned-chart">
      <figcaption className="mb-1.5 flex items-center gap-1 text-xs text-muted-foreground">
        {t('chartTitle')}
        <InfoTip label={t('chartInfoLabel')} text={t('chartInfo')} />
      </figcaption>
      <div className="flex gap-2" dir="ltr">
        <div
          className="relative w-9 shrink-0 text-end text-[11px] text-muted-foreground tabular-nums"
          style={{ height: CHART_HEIGHT }}
          aria-hidden
        >
          {ticks.map((v) => (
            <span
              key={v}
              data-tick={v}
              className="absolute end-0 -translate-y-1/2"
              style={{ top: top(v) }}
            >
              {f.number(v)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height: CHART_HEIGHT }}>
          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            width="100%"
            height={CHART_HEIGHT}
            preserveAspectRatio="none"
            className="absolute inset-0 overflow-visible"
            aria-hidden
          >
            {ticks.map((v) => (
              <line
                key={v}
                x1={0}
                x2={CHART_WIDTH}
                y1={y(v)}
                y2={y(v)}
                className="stroke-border"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {area && <path d={area} className="fill-foreground/[0.07]" />}
            {line && (
              <path
                d={line}
                fill="none"
                className="stroke-foreground"
                strokeWidth={2.5}
                vectorEffect="non-scaling-stroke"
              />
            )}
            {data.markers.map((marker) => (
              <line
                key={marker.day}
                x1={x(marker.day)}
                x2={x(marker.day)}
                y1={6}
                y2={plot}
                className="stroke-amber-500 dark:stroke-amber-400"
                strokeDasharray="4 4"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {data.markers.map((marker) => {
            const title = actionTexts(
              { kind: marker.actions[0].kind, payload: marker.actions[0].payload } as Parameters<
                typeof actionTexts
              >[0],
              tTexts,
            ).title;
            return (
              <span
                key={marker.day}
                data-marker={marker.day}
                title={`${dayLabel(marker.day)} · ${title}`}
                className="absolute size-2 rounded-full bg-amber-500 dark:bg-amber-400"
                style={{ left: left(marker.day), top: top(high), ...center }}
              />
            );
          })}
          {first && (
            <>
              <span
                className="absolute size-2 rounded-full bg-muted-foreground"
                style={{ left: left(first.day), top: top(first.value), ...center }}
                aria-hidden
              />
              <span
                data-point="first"
                className="absolute rounded bg-card/90 px-1 text-[11px] font-medium text-muted-foreground tabular-nums"
                style={{ left: left(first.day), top: top(first.value), ...above('0') }}
              >
                {f.number(first.value, 1)}
              </span>
            </>
          )}
          {last && last !== first && (
            <>
              <span
                className="absolute size-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                style={{ left: left(last.day), top: top(last.value), ...center }}
                aria-hidden
              />
              <span
                data-point="last"
                className="absolute rounded bg-card/90 px-1 text-[11px] font-semibold text-emerald-700 tabular-nums dark:text-emerald-400"
                style={{ left: left(last.day), top: top(last.value), ...above('-100%') }}
              >
                {f.number(last.value, 1)}
              </span>
            </>
          )}
        </div>
      </div>
      <div
        dir="ltr"
        className="mt-1 flex justify-between ps-11 text-[11px] text-muted-foreground"
        data-testid="earned-chart-days"
      >
        <span>{dayLabel(data.range.from)}</span>
        <span>{middle}</span>
        <span>{t('today')}</span>
      </div>
    </figure>
  );
}

function TrafficPart({ traffic, locale }: { traffic: EarnedTraffic; locale: string }) {
  const t = useTranslations('insights.earned');
  const f = numberFormat(locale);
  const split = platformSplit(traffic.platforms);
  const maxMonth = Math.max(1, ...traffic.months.map((m) => m.visits));
  return (
    <div className="border-t pt-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-1 text-[13px] text-muted-foreground">
            {t('visitsTitle')}
            {traffic.compare && (
              <InfoTip
                label={t('visitsInfoLabel')}
                text={t('visitsInfo', { days: traffic.compare.days })}
              />
            )}
          </p>
          <p className="flex items-center gap-2 text-2xl font-semibold tabular-nums">
            {f.number(traffic.compare ? traffic.compare.current : traffic.total)}
            {traffic.compare?.percent != null && (
              <ChangePill
                change={traffic.compare.percent}
                text={`${f.number(Math.abs(traffic.compare.percent))}%`}
              />
            )}
          </p>
          {traffic.compare && (
            <p className="text-xs text-muted-foreground">
              {t('lastDays', { days: traffic.compare.days })}
            </p>
          )}
        </div>
        {traffic.compare && (
          <p className="shrink-0 text-end text-[13px] text-muted-foreground">
            {t('firstDays', {
              days: traffic.compare.days,
              visits: f.number(traffic.compare.baseline),
            })}
          </p>
        )}
      </div>
      {traffic.months.length > 1 && (
        <div className="mt-2.5 flex h-10 items-end gap-1" aria-label={t('monthsLabel')} role="list">
          {traffic.months.map((m) => {
            const label = t(m.partial ? 'monthColumnPartial' : 'monthColumn', {
              month: monthLabel(m.month, locale, true),
              visits: f.number(m.visits),
            });
            return (
              <span
                key={m.month}
                role="listitem"
                title={label}
                aria-label={label}
                className={cn(
                  'flex-1 rounded-[3px] bg-foreground/70',
                  m.partial && 'bg-foreground/35',
                )}
                style={{ height: `${Math.max(6, (m.visits / maxMonth) * 100)}%` }}
              />
            );
          })}
        </div>
      )}
      {split.length > 0 && (
        <>
          <div className="mt-2.5 mb-2 flex h-3 overflow-hidden rounded-full" aria-hidden>
            {split.map((p) => (
              <span
                key={p.platform ?? 'other'}
                style={{
                  width: `${p.share * 100}%`,
                  background: p.platform ? getPlatformColor(p.platform) : PLATFORM_FALLBACK_COLOR,
                }}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
            {split.map((p) => (
              <span key={p.platform ?? 'other'} className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    background: p.platform ? getPlatformColor(p.platform) : PLATFORM_FALLBACK_COLOR,
                  }}
                  aria-hidden
                />
                {p.platform ? getPlatformName(p.platform) : t('other')} {f.number(p.visits)}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * "What we earned you" (Plan v3 item 5) on Visibility › Overview: the
 * brand's visibility from the day it started to today (the start struck
 * through), the line of the whole period with the latest completed actions
 * marked and the gain month by month, its rank among competitors then and
 * now, and the AI visits its site got, with a dashed "Connect AI traffic"
 * box when AI traffic isn't connected. "Share summary" copies the summary or
 * opens an e-mail with it; nothing is sent from Ansvisor. Every figure is
 * measured: it reads what the Overview reads, through the same routes. The
 * space is held while it reads; a failed read says so in place with Retry.
 */
export function EarnedCard({
  brandId,
  brandName,
  createdAt,
  className,
  reads = DEFAULT_READS,
  now: nowProp,
  onHide,
}: {
  brandId: string;
  brandName: string;
  createdAt: string | null | undefined;
  className?: string;
  reads?: EarnedReads;
  /** Hides the card for the person on the brand (the Overview's value cards). */
  onHide?: () => void;
  /** For tests: today. */
  now?: Date;
}) {
  const t = useTranslations('insights.earned');
  const words = changeWords(useTranslations('metrics.change'));
  const locale = useLocale();
  const f = numberFormat(locale);
  const [period, setPeriod] = useState<EarnedPeriod>(DEFAULT_EARNED_PERIOD);
  const [attempt, setAttempt] = useState(0);
  const [setupOpen, setSetupOpen] = useState(false);
  const [result, setResult] = useState<{ key: string; data: EarnedData | null } | null>(null);

  const today = utcDay(nowProp ?? new Date());
  const range = useMemo(
    () => earnedWindow(period, startDayOf(createdAt, today), today),
    [period, createdAt, today],
  );
  const key = `${brandId}|${range.from}|${range.to}|${attempt}`;

  useEffect(() => {
    let live = true;
    readEarned(reads, brandId, range)
      .then((data) => live && setResult({ key, data }))
      .catch(() => live && setResult({ key, data: null }));
    return () => {
      live = false;
    };
  }, [brandId, key, reads, range]);

  const shown = result?.key === key ? result : null;
  if (shown && !shown.data) {
    return (
      <ReadError
        compact
        title={t('readError')}
        onRetry={() => setAttempt((n) => n + 1)}
        className={cn(CARD_MIN_HEIGHT, className)}
      />
    );
  }
  const data = shown?.data ?? null;

  const length = periodLength(range);
  const sinceLabel = length.unit === 'last12' ? t('period.last12') : t('period.since');
  const lengthLabel =
    length.unit === 'days'
      ? t('lengthDays', { count: length.count })
      : length.unit === 'months'
        ? t('lengthMonths', { count: length.count })
        : null;
  const pillText =
    period === 'month'
      ? t('period.month')
      : lengthLabel
        ? `${sinceLabel} · ${lengthLabel}`
        : sinceLabel;

  const signed = (n: number) => f.signed(n);
  // "up from 11" (#3815): the score's change as where it came from, never "pts".
  const earnedChange = (c: { now: number; change: number }) =>
    changeFrom(c.now, c.change, words, { locale })!;
  const summary = data ? summaryOf() : null;

  function summaryOf() {
    const lines = [
      t('summary.subject', { brand: brandName }),
      t('summary.period', { period: pillText }),
    ];
    if (data!.change) {
      lines.push(
        t('summary.visibility', {
          start: f.number(data!.change.start, 1),
          now: f.number(data!.change.now, 1),
          change: earnedChange(data!.change).text,
        }),
      );
    }
    if (data!.ladder) {
      lines.push(
        t('summary.rank', {
          ranks: data!.ladder.ranks.map((r) => `#${r}`).join(' → '),
          count: data!.ladder.count,
        }),
      );
    }
    const traffic = data!.traffic;
    if (traffic?.compare) {
      lines.push(
        t('summary.visitsCompare', {
          days: traffic.compare.days,
          current: f.number(traffic.compare.current),
          baseline: f.number(traffic.compare.baseline),
        }),
      );
    } else if (traffic) {
      lines.push(t('summary.visits', { visits: f.number(traffic.total) }));
    }
    return { subject: lines[0], body: lines.join('\n') };
  }

  async function copySummary() {
    if (!summary) return;
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(summary.body);
      toast.success(t('share.copied'));
    } catch {
      toast.error(t('share.copyFailed'));
    }
  }
  const mailto = summary ? snippetMailto(summary) : null;

  return (
    <Card className={cn(CARD_MIN_HEIGHT, className)} data-testid="earned-card">
      <TrafficSetupDialog
        brandId={brandId}
        open={setupOpen}
        onOpenChange={setSetupOpen}
        onConnected={() => setAttempt((n) => n + 1)}
      />
      <CardHeader className="pb-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <CardTitle className="truncate text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t('title')}
            </CardTitle>
            <InfoTip label={t('infoLabel')} text={t('info')} />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Select
              value={period}
              onValueChange={(v) => v && setPeriod(v as EarnedPeriod)}
              items={[
                { value: 'since', label: sinceLabel },
                { value: 'month', label: t('period.month') },
              ]}
            >
              <SelectTrigger
                aria-label={t('period.label')}
                className="h-7 shrink-0 rounded-full bg-card px-3 text-xs text-muted-foreground"
              >
                <SelectValue>{() => pillText}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="since">{sinceLabel}</SelectItem>
                <SelectItem value="month">{t('period.month')}</SelectItem>
              </SelectContent>
            </Select>
            {data && <CardImage card="what-ai-earned-you" range={pillText} />}
            {onHide && <HideCardButton label={t('hide')} onHide={onHide} />}
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {!data ? (
          <div className="mt-3 space-y-3" aria-busy="true" aria-label={t('loading')}>
            <Skeleton className="h-11 w-48" />
            <Skeleton className="h-[120px] w-full" />
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : (
          <>
            {data.change ? (
              <>
                <div className="mt-3.5 flex flex-wrap items-baseline gap-3">
                  <span className="text-xl text-muted-foreground/70 tabular-nums line-through">
                    {f.number(data.change.start, 1)}
                  </span>
                  <span className="text-4xl font-semibold tabular-nums">
                    {f.number(data.change.now, 1)}
                  </span>
                  <ChangePill change={data.change.change} text={earnedChange(data.change).text} />
                </div>
                <p className="flex items-center gap-1 text-[13px] text-muted-foreground">
                  {t('scoreCaption')}
                  <InfoTip
                    label={t('scoreInfoLabel')}
                    text={t('scoreInfo', {
                      days: Math.min(EDGE_DAYS, Math.floor(data.days.length / 2)),
                    })}
                  />
                </p>
                <Chart data={data} locale={locale} />
                {data.gains.length > 1 && (
                  <div
                    className="mb-2.5 flex flex-wrap gap-1.5 text-xs"
                    aria-label={t('gainsLabel')}
                    role="list"
                  >
                    {data.gains.map((g) => (
                      <span
                        key={g.month}
                        role="listitem"
                        className={cn(
                          'rounded-md px-2 py-0.5 tabular-nums',
                          g.gain > 0
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-400'
                            : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {monthLabel(g.month, locale)} {signed(g.gain)}
                      </span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="mt-3.5 mb-2.5 text-sm text-muted-foreground">{t('noScore')}</p>
            )}

            {data.ladder && (
              <div className="mb-3.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{t('ladder')}</span>
                {data.ladder.ranks.map((r, i) => (
                  <span key={i} className="flex items-center gap-2">
                    {i > 0 && <span aria-hidden>→</span>}
                    <span
                      className={cn(
                        'rounded-md px-2 py-1 tabular-nums',
                        i === data.ladder!.ranks.length - 1
                          ? 'bg-foreground font-semibold text-background'
                          : 'bg-muted',
                      )}
                    >
                      #{r}
                    </span>
                  </span>
                ))}
                <span>· {t('ladderCount', { count: data.ladder.count })}</span>
                <InfoTip label={t('ladderInfoLabel')} text={t('ladderInfo')} />
              </div>
            )}

            {data.traffic === null ? (
              <div className="border-t pt-3.5">
                <p className="text-[13px] text-muted-foreground">{t('visitsTitle')}</p>
                <div
                  className="my-2.5 h-3 rounded-full bg-[repeating-linear-gradient(90deg,var(--muted)_0_10px,transparent_10px_20px)]"
                  aria-hidden
                />
                <div className="flex items-center justify-between gap-3.5 rounded-xl border border-dashed p-4 text-sm">
                  <span>{t('empty')}</span>
                  <Button
                    type="button"
                    size="sm"
                    className="shrink-0 rounded-full"
                    onClick={() => setSetupOpen(true)}
                  >
                    {t('connect')}
                  </Button>
                </div>
              </div>
            ) : data.traffic ? (
              <TrafficPart traffic={data.traffic} locale={locale} />
            ) : null}

            <div className="mt-auto flex items-center justify-between gap-3 border-t pt-3.5 text-sm text-muted-foreground">
              <span>{t('share.line')}</span>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button size="sm" className="shrink-0 rounded-full" />}
                >
                  {t('share.button')}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => void copySummary()}>
                    {t('share.copy')}
                  </DropdownMenuItem>
                  {mailto && (
                    <DropdownMenuItem
                      onClick={() => {
                        globalThis.location.href = mailto;
                      }}
                    >
                      {t('share.email')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
