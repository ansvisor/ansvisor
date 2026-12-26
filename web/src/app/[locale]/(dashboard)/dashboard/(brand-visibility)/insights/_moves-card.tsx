'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { DateRangePreset } from '@/config/date-presets';
import type { LostPeriod } from '@/lib/lost-prompts';
import {
  movesPeriodForPreset,
  trackedPromptsMoveHref,
  type PromptMove,
  type PromptMoves,
} from '@/lib/prompt-moves';
import { readPromptMoves } from '@/lib/prompts-reads';
import { cn } from '@/lib/utils';

/** Visibility's Lost prompts page on the same period and location (its week is the default). */
function lostPageHref(period: LostPeriod, region: string): string {
  const params = new URLSearchParams();
  if (period !== 'week') params.set('period', period);
  if (region) params.set('region', region);
  const query = params.toString();
  return query ? `/dashboard/insights/lost?${query}` : '/dashboard/insights/lost';
}

export interface MovesCardFilters {
  datePreset: DateRangePreset;
  dateFrom: string;
  dateTo: string;
  region: string;
}

/**
 * Lost and Won prompts on Visibility › Overview (owner, 2026-12-21): the
 * Lost tab left the top tabs, since it read negative as the second one. One
 * summary card, low on the page, with two halves: the prompts lost and won
 * over the period closest to the page's range (as Tracked Prompts compares
 * them), each opening Tracked Prompts on that filter. Summary only: no list.
 * Nothing shows on its first read, on a failed read, with too little data to
 * compare, or when both are 0. Its location carries; the topic doesn't,
 * since Tracked Prompts has no topic filter and the counts must match.
 */
export function MovesCard({
  brandId,
  filters,
  className,
  read = readPromptMoves,
}: {
  brandId: string;
  filters: MovesCardFilters;
  className?: string;
  /** The read; tests pass their own. */
  read?: typeof readPromptMoves;
}) {
  const t = useTranslations('insights.moves');
  const format = useFormatter();
  const { datePreset, dateFrom, dateTo, region } = filters;
  const period = movesPeriodForPreset(datePreset, dateFrom, dateTo);
  const key = `${brandId}:${period}:${region}`;
  const [result, setResult] = useState<{
    key: string;
    brandId: string;
    period: LostPeriod;
    moves: PromptMoves | null;
  } | null>(null);

  useEffect(() => {
    let live = true;
    read(brandId, { period, region: region || null }).then(
      (moves) => live && setResult({ key, brandId, period, moves }),
      () => live && setResult({ key, brandId, period, moves: null }),
    );
    return () => {
      live = false;
    };
  }, [read, brandId, period, region, key]);

  // Another range's stay, dimmed and under their own period, while its own
  // are read: gone and back again, the card moved the page under it.
  const kept = result?.brandId === brandId ? result : null;
  const pending = kept !== null && kept.key !== key;
  const moves = kept?.moves;
  if (!moves || !moves.comparable) return null;
  const won = moves.wonUnavailable ? 0 : moves.won.length;
  if (moves.lost.length === 0 && won === 0) return null;

  const half = (move: PromptMove, count: number | null) => {
    const Icon = move === 'lost' ? ArrowDownRight : ArrowUpRight;
    return (
      <Link
        href={trackedPromptsMoveHref(move, {
          preset: datePreset,
          from: dateFrom,
          to: dateTo,
          region,
        })}
        data-move={move}
        className="group flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg border px-4 py-3 transition-colors hover:bg-muted/50"
      >
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{t(move)}</p>
          <p className="text-2xl font-semibold tabular-nums">
            {count === null ? t('noCount') : format.number(count)}
          </p>
        </div>
        <span
          data-card-image="skip"
          className={cn(
            'flex items-center gap-1 text-xs font-medium group-hover:underline',
            move === 'lost'
              ? 'text-red-600 dark:text-red-400'
              : 'text-emerald-600 dark:text-emerald-400',
          )}
        >
          <Icon className="h-4 w-4" aria-hidden />
          {t('open')}
        </span>
      </Link>
    );
  };

  return (
    <Card
      className={cn(className, pending && 'pointer-events-none opacity-60')}
      aria-busy={pending || undefined}
      data-testid="moves-card"
    >
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle className="text-base">{t('title')}</CardTitle>
          <p className="text-sm text-muted-foreground">{t(`period.${kept?.period ?? period}`)}</p>
        </div>
        {/* The Lost prompts page, with who took each place and the two answers. */}
        <div className="flex items-center gap-1.5">
          <Link
            href={lostPageHref(period, region)}
            data-action="insights.moves.details"
            data-card-image="skip"
            className="text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            {t('details')}
          </Link>
          {/* The line under the title says which days it compares. */}
          <CardImage card="lost-and-won-prompts" range="" />
        </div>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
        {half('lost', moves.lost.length)}
        {half('won', moves.wonUnavailable ? null : won)}
      </CardContent>
    </Card>
  );
}
