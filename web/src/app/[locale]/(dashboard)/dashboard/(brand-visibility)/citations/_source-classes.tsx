'use client';

import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  SOURCE_CLASSES,
  classTrendChange,
  classTrendEnds,
  type ClassTrendDay,
  type MarketUgc,
  type SourceClass,
  type SourceClassShare,
} from '@/lib/citations/classes';
import { regionLabel } from '@/lib/region';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { cn } from '@/lib/utils';

/**
 * The classes' colours: the first five categorical slots, in the classes'
 * order, checked for colour-blind separation on the light and dark cards.
 * Each part of the bar has its name and share written under it.
 */
export const CLASS_COLORS: Record<SourceClass, string> = {
  yours: 'bg-[#257de0] dark:bg-[#338ced]',
  earned: 'bg-[#f47230] dark:bg-[#e76624]',
  social: 'bg-[#00b894] dark:bg-[#00a888]',
  competitor: 'bg-[#f2a600] dark:bg-[#d28e05]',
  gap: 'bg-[#ee7fac] dark:bg-[#e24d8b]',
};

/**
 * The five class cards: by the card's own width, not the window's, so a page
 * narrowed by the sidebar and Chat shows them three and two rather than five
 * with a word or two a line (owner, 24 Dec 2026).
 */
const CLASS_GRID = 'grid gap-3 @sm:grid-cols-2 @lg:grid-cols-3 @3xl:grid-cols-5';

/**
 * Source classes (development plan, item 05): the share of the period's
 * citations each of the five classes holds, as a bar and a card each.
 * Clicking a class lists its sites on Domains; Gap opens Competitor Gaps.
 */
export function SourceClassesCard({
  shares,
  failed,
  onRetry,
  selected,
  onSelect,
  trend,
  pending = false,
}: {
  /** Null while the competitor gaps the Gap class needs are read. */
  shares: SourceClassShare[] | null;
  failed: boolean;
  onRetry: () => void;
  selected: SourceClass | null;
  onSelect: (sourceClass: SourceClass) => void;
  /** The last 30 days by class; undefined while read, null without one (before 00651). */
  trend?: ClassTrendDay[] | null;
  /** The last filters' figures, while the new ones' are read. */
  pending?: boolean;
}) {
  const t = useTranslations('citations.classes');
  const format = useFormatter();
  const percent = (pct: number) =>
    format.number(pct / 100, { style: 'percent', maximumFractionDigits: 0 });
  const citations = shares?.reduce((sum, s) => sum + s.citations, 0) ?? 0;
  const domains = shares?.reduce((sum, s) => sum + s.domains, 0) ?? 0;

  return (
    <Card data-slot="source-classes">
      <CardHeader className="space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <CardTitle className="text-base">{t('title')}</CardTitle>
          {shares && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
              {t('total', { citations, domains })}
              {!failed && <CardImage card="source-classes" />}
            </span>
          )}
        </div>
        {/* It says where to click, which a saved picture can't answer. */}
        <p className="text-sm text-muted-foreground" data-card-image="skip">
          {t('description')}
        </p>
      </CardHeader>
      <CardContent
        aria-busy={(pending && shares !== null) || undefined}
        className={cn('@container space-y-4', pending && shares && !failed && 'opacity-60')}
      >
        {failed ? (
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            {t('gapsFailed')}
            <Button variant="outline" size="sm" onClick={onRetry}>
              {t('retry')}
            </Button>
          </div>
        ) : !shares ? (
          <div className="space-y-4" data-testid="source-classes-loading">
            <Skeleton className="h-2 w-full" />
            <div className={CLASS_GRID}>
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-28" />
              ))}
            </div>
            <ClassTrendLoading />
          </div>
        ) : (
          <>
            <div
              role="img"
              aria-label={t('barLabel')}
              className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
            >
              {shares
                .filter((share) => share.citations > 0)
                .map((share) => (
                  <div
                    key={share.sourceClass}
                    title={t('segment', {
                      name: t(`names.${share.sourceClass}`),
                      pct: percent(share.pct),
                    })}
                    className={cn(
                      'h-full first:rounded-s-full last:rounded-e-full',
                      CLASS_COLORS[share.sourceClass],
                    )}
                    style={{ width: `${share.pct}%`, minWidth: '0.25rem' }}
                  />
                ))}
            </div>
            <div className={CLASS_GRID} data-card-image="keep">
              {shares.map((share) => (
                <button
                  key={share.sourceClass}
                  type="button"
                  data-source-class={share.sourceClass}
                  aria-pressed={selected === share.sourceClass}
                  disabled={share.domains === 0}
                  onClick={() => onSelect(share.sourceClass)}
                  className={cn(
                    'rounded-lg border p-3 text-start transition-colors enabled:hover:bg-muted/50 disabled:opacity-60',
                    selected === share.sourceClass && cn('border-gold', GOLD_SELECTED),
                  )}
                >
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide">
                    <span
                      aria-hidden
                      className={cn('h-2.5 w-2.5 rounded-sm', CLASS_COLORS[share.sourceClass])}
                    />
                    {t(`names.${share.sourceClass}`)}
                  </span>
                  <span className="mt-1 block text-2xl font-bold tabular-nums">
                    {percent(share.pct)}
                  </span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {t('counts', { domains: share.domains, citations: share.citations })}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {t(`about.${share.sourceClass}`)}
                  </span>
                </button>
              ))}
            </div>
            {trend === undefined && <ClassTrendLoading />}
            {trend && trend.some((d) => d.total > 0) && <ClassTrend trend={trend} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** The trend's place while it is read, at its height: the sources below stay where they are. */
function ClassTrendLoading() {
  return (
    <div data-testid="source-classes-trend-loading" className="space-y-2 border-t pt-4">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}

/**
 * Who AI cites over time (owner's mockup, 21 Dec 2026): each day's split of
 * the citations by class over the last 30 days, as one stacked column a day,
 * and how many points Yours moved from the first week to the last.
 */
function ClassTrend({ trend }: { trend: ClassTrendDay[] }) {
  const t = useTranslations('citations.classes.trend');
  const tNames = useTranslations('citations.classes.names');
  const format = useFormatter();
  const percent = (pct: number) =>
    format.number(pct / 100, { style: 'percent', maximumFractionDigits: 0 });
  const day = (d: string) =>
    format.dateTime(new Date(`${d}T00:00:00Z`), {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  const yours = classTrendChange(trend, 'yours');
  const yoursEnds = classTrendEnds(trend, 'yours');

  return (
    <section data-slot="source-classes-trend" className="space-y-2 border-t pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{t('title')}</h3>
        {yours !== null && (
          <span
            data-slot="source-classes-trend-yours"
            className={cn(
              'text-xs tabular-nums',
              yours > 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : yours < 0
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-muted-foreground',
            )}
          >
            {yours === 0
              ? t('yoursFlat')
              : // Both shares, never a change in points (#3815).
                t('yoursChange', {
                  now: format.number(yoursEnds!.last / 100, { style: 'percent' }),
                  before: format.number(yoursEnds!.first / 100, { style: 'percent' }),
                })}
          </span>
        )}
      </div>
      <div
        role="img"
        aria-label={t('label', { from: day(trend[0].day), to: day(trend[trend.length - 1].day) })}
        className="flex h-28 items-stretch gap-px"
      >
        {trend.map((d) => (
          <div
            key={d.day}
            data-slot="source-classes-trend-day"
            title={
              d.total
                ? `${day(d.day)} · ${SOURCE_CLASSES.filter((c) => d.pct[c] > 0)
                    .map((c) => `${tNames(c)} ${percent(d.pct[c])}`)
                    .join(' · ')}`
                : t('noCitations', { day: day(d.day) })
            }
            className="flex min-w-0 flex-1 flex-col-reverse overflow-hidden rounded-[2px] bg-muted"
          >
            {SOURCE_CLASSES.filter((c) => d.pct[c] > 0).map((c) => (
              <div key={c} className={CLASS_COLORS[c]} style={{ height: `${d.pct[c]}%` }} />
            ))}
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>{day(trend[0].day)}</span>
        <span>{day(trend[trend.length - 1].day)}</span>
      </div>
      <p className="text-xs text-muted-foreground">{t('note')}</p>
    </section>
  );
}

/**
 * User content in your markets: the main forums and review sites of every
 * market the brand is tracked in, and how often AI cited each in the period.
 */
export function MarketUgcCard({ markets }: { markets: MarketUgc[] }) {
  const t = useTranslations('citations.classes.ugc');
  const locale = useLocale();
  return (
    <Card data-slot="market-ugc">
      <CardHeader className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{t('title')}</CardTitle>
          <CardImage card="forums-and-reviews" />
        </div>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        {markets.map((market) => (
          <section key={market.market} data-market={market.market} className="space-y-2">
            <h3 className="text-sm font-medium">
              {market.countries.map((country) => regionLabel(country, locale)).join(', ')}
            </h3>
            <ul className="divide-y rounded-md border">
              {market.sites.map((site) => (
                <li
                  key={site.domain}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{site.domain}</span>
                    <span className="block text-xs text-muted-foreground">{t(site.kind)}</span>
                  </span>
                  <span
                    className={cn(
                      'shrink-0 text-xs tabular-nums',
                      site.citations > 0 ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {site.citations > 0 ? t('cited', { count: site.citations }) : t('notCited')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}
