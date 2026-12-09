'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { getPortfolio } from '@/lib/actions/portfolio';
import {
  PORTFOLIO_SORTS,
  PORTFOLIO_WEEKS,
  hasPortfolio,
  sortPortfolio,
  summarizePortfolio,
  type PortfolioBrand,
  type PortfolioSort,
} from '@/lib/portfolio';
import { BrandAvatar } from '@/components/brand-avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** Where a row opens: the brand's Visibility. */
const BRAND_HOME = '/dashboard/insights';

/**
 * Portfolio (development plan, item 06): every brand of the account on one
 * screen, for an account with two brands or more. With fewer it isn't
 * offered, and its address opens Visibility.
 */
export default function PortfolioPage() {
  const t = useTranslations('brands.portfolio');
  const tBrands = useTranslations('brands');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const { brands, loaded, setActiveBrand } = useBrandStore();
  const shown = hasPortfolio(brands);
  const [rows, setRows] = useState<PortfolioBrand[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sort, setSort] = useState<PortfolioSort>('drops');

  useEffect(() => {
    if (loaded && !shown) router.replace(BRAND_HOME);
  }, [loaded, shown, router]);

  useEffect(() => {
    if (!shown) return;
    let active = true;
    getPortfolio()
      .then((read) => {
        if (active) setRows(read);
      })
      .catch((err) => {
        console.error('[portfolio] load failed', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [shown, attempt]);

  const sorted = useMemo(
    () => (rows ? sortPortfolio(rows, sort, locale) : []),
    [rows, sort, locale],
  );
  const summary = useMemo(() => summarizePortfolio(rows ?? []), [rows]);

  if (!shown) return null;

  const score = (value: number | null) =>
    value === null
      ? '—'
      : format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const open = (brandId: string) => {
    setActiveBrand(brandId);
    router.push(BRAND_HOME);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      {failed ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 py-6 text-sm text-muted-foreground">
            {t('loadFailed')}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
            >
              {t('retry')}
            </Button>
          </CardContent>
        </Card>
      ) : rows === null ? (
        <div className="space-y-6" data-testid="portfolio-loading">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryCard
              title={t('cards.brands')}
              value={format.number(summary.brands)}
              sub={t('cards.brandsSub')}
            />
            <SummaryCard
              title={t('cards.visibility')}
              value={score(summary.averageVisibility)}
              sub={
                summary.averageChange === null ? (
                  t('cards.visibilityNoChange')
                ) : (
                  <Change value={summary.averageChange} suffix={t('cards.thisWeek')} />
                )
              }
            />
            <SummaryCard
              title={t('cards.down')}
              value={format.number(summary.down)}
              sub={t('cards.downSub', { count: summary.lostPrompts })}
            />
            <SummaryCard
              title={t('cards.actions')}
              value={format.number(summary.openActions)}
              sub={t('cards.actionsSub')}
            />
          </div>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-base">{t('tableTitle')}</CardTitle>
              <div role="group" aria-label={t('sortLabel')} className="flex flex-wrap gap-1.5">
                {PORTFOLIO_SORTS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    data-sort={key}
                    aria-pressed={sort === key}
                    onClick={() => setSort(key)}
                    className={cn(
                      'inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium transition-colors',
                      sort === key
                        ? 'border-foreground bg-foreground text-background'
                        : 'hover:bg-muted/50',
                    )}
                  >
                    {t(`sorts.${key}`)}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b text-start text-xs text-muted-foreground">
                    <th className="py-2 pe-3 text-start font-medium">{t('columns.brand')}</th>
                    <th className="py-2 pe-3 text-start font-medium">
                      {t('columns.visibility', { weeks: PORTFOLIO_WEEKS })}
                    </th>
                    <th className="py-2 pe-3 text-start font-medium">{t('columns.change')}</th>
                    <th className="py-2 pe-3 text-end font-medium">{t('columns.lost')}</th>
                    <th className="py-2 pe-3 text-end font-medium">{t('columns.actions')}</th>
                    <th className="py-2 text-start font-medium">{t('columns.report')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((brand) => (
                    <tr
                      key={brand.id}
                      data-brand={brand.id}
                      tabIndex={0}
                      aria-label={t('openBrand', { name: brand.name })}
                      onClick={() => open(brand.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          open(brand.id);
                        }
                      }}
                      className="cursor-pointer border-b last:border-0 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                    >
                      <td className="py-3 pe-3">
                        <div className="flex items-center gap-2.5">
                          <BrandAvatar
                            logoUrl={brand.logoUrl ?? undefined}
                            name={brand.name}
                            primaryDomain={brand.domain ?? undefined}
                            className="h-7 w-7 shrink-0 rounded-md bg-zinc-50 dark:bg-zinc-100"
                          />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 truncate font-medium">
                              <span className="truncate">{brand.name}</span>
                              {!brand.isActive && (
                                <span className="shrink-0 rounded bg-amber-500/15 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">
                                  {tBrands('paused')}
                                </span>
                              )}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {brand.failed ? t('rowFailed') : brand.domain}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pe-3">
                        <div className="flex items-center gap-3">
                          <span className="w-10 font-semibold tabular-nums">
                            {score(brand.visibility)}
                          </span>
                          <Sparkline
                            values={brand.trend}
                            label={t('trendLabel', {
                              values: brand.trend.map(score).join(', '),
                            })}
                          />
                        </div>
                      </td>
                      <td className="py-3 pe-3">
                        {brand.change === null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <Change value={brand.change} />
                        )}
                      </td>
                      <td
                        className={cn(
                          'py-3 pe-3 text-end tabular-nums',
                          brand.lostPrompts ? 'font-medium' : 'text-muted-foreground',
                        )}
                      >
                        {brand.lostPrompts === null ? '—' : format.number(brand.lostPrompts)}
                      </td>
                      <td className="py-3 pe-3 text-end tabular-nums">
                        {brand.openActions === null ? '—' : format.number(brand.openActions)}
                      </td>
                      <td className="py-3 text-muted-foreground">
                        {brand.lastReport
                          ? format.dateTime(new Date(brand.lastReport), {
                              month: 'short',
                              day: 'numeric',
                            })
                          : t('noReport')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted-foreground">
                {t('footer', { weeks: PORTFOLIO_WEEKS })}
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function SummaryCard({
  title,
  value,
  sub,
}: {
  title: string;
  value: string;
  sub: React.ReactNode;
}) {
  return (
    <Card data-slot="portfolio-card">
      <CardHeader className="pb-1">
        <CardTitle className="text-xs font-medium text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-bold tabular-nums">{value}</div>
        <div className="mt-1 text-xs text-muted-foreground">{sub}</div>
      </CardContent>
    </Card>
  );
}

/** A change in points: an arrow and a sign, red down and green up, never colour alone. */
function Change({ value, suffix }: { value: number; suffix?: string }) {
  const format = useFormatter();
  const t = useTranslations('brands.portfolio');
  const text = format.number(value, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  });
  const Icon = value < 0 ? ArrowDown : value > 0 ? ArrowUp : null;
  return (
    <span
      data-change={value}
      aria-label={t('changeLabel', { change: text })}
      className={cn(
        'inline-flex items-center gap-0.5 font-medium tabular-nums',
        value < 0
          ? 'text-red-600 dark:text-red-400'
          : value > 0
            ? 'text-green-700 dark:text-green-400'
            : 'text-muted-foreground',
      )}
    >
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {text}
      {suffix && <span className="ms-1 font-normal text-muted-foreground">{suffix}</span>}
    </span>
  );
}

/**
 * The last weeks' scores as a line, each brand on its own scale: a 2px line
 * with a dot on this week. A week with no answers leaves a gap.
 */
function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const known = values.filter((v): v is number => v !== null);
  const width = 72;
  const height = 22;
  if (known.length < 2) {
    return <span className="inline-block w-[72px] text-xs text-muted-foreground">—</span>;
  }
  const min = Math.min(...known);
  const max = Math.max(...known);
  const x = (i: number) => (i / (values.length - 1)) * (width - 4) + 2;
  const y = (v: number) =>
    max === min ? height / 2 : height - 3 - ((v - min) / (max - min)) * (height - 6);
  const segments: string[] = [];
  let path = '';
  values.forEach((v, i) => {
    if (v === null) {
      if (path) segments.push(path);
      path = '';
      return;
    }
    path += `${path ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
  });
  if (path) segments.push(path);
  const lastIndex = values.length - 1;
  const last = values[lastIndex];
  return (
    <svg
      role="img"
      aria-label={label}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 text-foreground"
    >
      <title>{label}</title>
      {segments.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {last !== null && <circle cx={x(lastIndex)} cy={y(last)} r={2.5} fill="currentColor" />}
    </svg>
  );
}
