'use client';

import { useLocale, useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { numberFormat } from '@/lib/number-format';
import type { CompetitorComparisonEntry } from '@/lib/actions/tracking';
import { firstMeasurementBars, firstMeasurementStanding } from '@/lib/insights-first-days';

/**
 * The trend card's place in a brand's first days (the owner's mockup, 17 Dec
 * 2026): a one-point trend says nothing, so the first measurement is shown
 * next to the competitors instead, as bars in the leaderboard's order (the
 * strongest six and the brand, its bar in gold), with the brand's rank and
 * its gap to the leader. A note says the trend line takes over from day 3.
 * Every figure is the leaderboard's.
 */
export function FirstMeasurementCard({
  brands,
  className,
}: {
  /** Brands in rank order, yours included (the leaderboard's). */
  brands: CompetitorComparisonEntry[];
  className?: string;
}) {
  const t = useTranslations('insights.firstMeasurement');
  const f = numberFormat(useLocale());
  const bars = firstMeasurementBars(brands);
  const standing = firstMeasurementStanding(brands);
  const max = Math.max(...bars.map((b) => b.score ?? 0), 0);

  return (
    <Card data-slot="first-measurement" className={className}>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{t('subtitle')}</p>
          </div>
          {standing && (
            <div className="shrink-0 text-end">
              <div className="text-2xl font-bold tabular-nums">
                {t('rank', { rank: f.number(standing.rank), count: f.number(standing.count) })}
              </div>
              <div className="text-xs text-muted-foreground">
                {standing.other.side === 'tied'
                  ? t('tied', { name: standing.other.name })
                  : t(standing.other.side, {
                      value: f.number(standing.other.gap),
                      name: standing.other.name,
                    })}
              </div>
            </div>
          )}
          <CardImage card="first-measurement" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul aria-label={t('barsLabel')} className="flex flex-col gap-2.5">
          {bars.map((b) => {
            const score = b.score ?? 0;
            return (
              <li
                key={b.competitorId ?? b.name}
                data-own={b.isOwnBrand || undefined}
                className="flex items-center gap-3 text-sm"
              >
                <span
                  className={cn(
                    'w-28 shrink-0 truncate sm:w-36',
                    b.isOwnBrand ? 'font-semibold' : 'text-muted-foreground',
                  )}
                  title={b.name}
                >
                  {b.name}
                  {b.isOwnBrand && (
                    <span className="ms-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t('you')}
                    </span>
                  )}
                </span>
                <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                  <span
                    className={cn(
                      'block h-full rounded-full',
                      b.isOwnBrand ? 'bg-gold' : 'bg-muted-foreground/35',
                    )}
                    style={{ width: max > 0 ? `${(score / max) * 100}%` : '0%' }}
                  />
                </span>
                <span
                  className={cn(
                    'w-10 shrink-0 text-end tabular-nums',
                    b.isOwnBrand && 'font-semibold',
                  )}
                >
                  {b.score === null || b.score === undefined ? '—' : f.number(b.score)}
                </span>
              </li>
            );
          })}
        </ul>
        <p
          data-slot="first-measurement-note"
          className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground"
        >
          {t.rich('note', {
            b: (chunks) => <strong className="font-semibold text-foreground">{chunks}</strong>,
          })}
        </p>
      </CardContent>
    </Card>
  );
}
