'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { isQuickWin, unsteadyPage } from '@/lib/content/opportunity-unsteady';
import type { ContentOpportunity, OpportunityUnsteady } from '@/types';
import { cn } from '@/lib/utils';

/**
 * Opportunities on prompts AI names the brand for only sometimes (owner,
 * 30 Dec 2026): their labels, the 30 days behind them and the panel's card.
 * The server reads them (opportunity-steadiness.js); the rule is Tracked's.
 */

const AMBER =
  'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300';
const GREEN =
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300';

function usePercent() {
  const format = useFormatter();
  return (share: number) => format.number(share, { style: 'percent', maximumFractionDigits: 0 });
}

/**
 * "Sometimes named", with "Quick win" when a page of the brand's is already
 * close; or, on work already started, that AI names the brand steadily now.
 */
export function SteadinessBadges({
  opportunity,
}: {
  opportunity: Pick<ContentOpportunity, 'unsteady' | 'steady' | 'decision' | 'sourceData'>;
}) {
  const t = useTranslations('content.unsteady');
  const tRule = useTranslations('prompts.performance');
  if (opportunity.steady) {
    return (
      <Badge variant="outline" data-slot="steady-badge" className={cn('text-[10px]', GREEN)}>
        {t('steady')}
      </Badge>
    );
  }
  if (!opportunity.unsteady) return null;
  return (
    <>
      <Badge
        variant="outline"
        data-slot="unsteady-badge"
        title={tRule('unsteadyRule')}
        className={cn('text-[10px]', AMBER)}
      >
        {tRule('unsteady')}
      </Badge>
      {isQuickWin(opportunity) && (
        <Badge
          variant="outline"
          data-slot="quick-win-badge"
          title={t('quickWinHint')}
          className={cn('text-[10px]', GREEN)}
        >
          {t('quickWin')}
        </Badge>
      )}
    </>
  );
}

/** A bar a day for 30 days, as tall as that day's share; the last 7 are underlined. */
export function UnsteadyDays({ figures }: { figures: OpportunityUnsteady }) {
  const t = useTranslations('content.unsteady');
  const percent = usePercent();
  const bar = (share: number | null, day: number) => (
    <span
      key={day}
      className={cn(
        'w-[3px] rounded-[1px]',
        share ? 'bg-amber-500 dark:bg-amber-400' : 'bg-muted-foreground/30',
      )}
      style={{ height: `${Math.max(2, Math.round((share ?? 0) * 14))}px` }}
    />
  );
  const recent = figures.days.length - 7;
  return (
    <span
      role="img"
      data-slot="unsteady-days"
      aria-label={t('daysLabel', { month: percent(figures.month), week: percent(figures.week) })}
      className="inline-flex h-[18px] shrink-0 items-end gap-px"
    >
      <span className="flex h-full items-end gap-px pb-[3px]">
        {figures.days.slice(0, recent).map(bar)}
      </span>
      <span className="flex h-full items-end gap-px border-b border-foreground/50 pb-[2px]">
        {figures.days.slice(recent).map(bar)}
      </span>
    </span>
  );
}

/** Under a row's title: the labels, the days and both shares. */
export function SteadinessLine({ opportunity }: { opportunity: ContentOpportunity }) {
  const t = useTranslations('content.unsteady');
  const percent = usePercent();
  const { unsteady } = opportunity;
  if (!unsteady && !opportunity.steady) return null;
  return (
    <span
      data-slot="steadiness-line"
      className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] whitespace-normal text-muted-foreground"
    >
      <span className="flex flex-wrap items-center gap-1">
        <SteadinessBadges opportunity={opportunity} />
      </span>
      {unsteady && (
        <>
          <UnsteadyDays figures={unsteady} />
          <span className="tabular-nums">
            {t('figures', { week: percent(unsteady.week), month: percent(unsteady.month) })}
          </span>
        </>
      )}
    </span>
  );
}

/** Over the list, beside the stages: how many there are; picked, only they show. */
export function UnsteadyFilterChip({
  count,
  picked,
  onPick,
}: {
  count: number;
  picked: boolean;
  onPick: (picked: boolean) => void;
}) {
  const t = useTranslations('prompts.performance');
  if (count === 0 && !picked) return null;
  return (
    <button
      type="button"
      data-action="content.unsteadyOnly"
      aria-pressed={picked}
      title={t('unsteadyRule')}
      onClick={() => onPick(!picked)}
      className={cn(
        'rounded-4xl outline-none focus-visible:ring-2 focus-visible:ring-ring',
        picked && 'ring-2 ring-foreground/60',
      )}
    >
      <Badge variant="outline" className={cn('text-xs font-normal', AMBER)}>
        {t('unsteady')} · {count}
      </Badge>
    </button>
  );
}

/** In the panel: both shares, the days, and why it is worth doing now. */
export function SteadinessCard({ opportunity }: { opportunity: ContentOpportunity }) {
  const t = useTranslations('content.unsteady');
  const tRule = useTranslations('prompts.performance');
  const percent = usePercent();
  const { unsteady } = opportunity;
  if (opportunity.steady) {
    return (
      <div data-slot="steadiness-card" className="rounded-md border bg-muted/40 px-4 py-3 text-xs">
        <p className="font-medium">{t('steady')}</p>
        <p className="mt-0.5 text-muted-foreground">{t('steadyHint')}</p>
      </div>
    );
  }
  if (opportunity.status === 'archived' && opportunity.sourceData?.settled) {
    return (
      <p
        data-slot="steadiness-card"
        className="rounded-md border bg-muted/40 px-4 py-3 text-xs text-muted-foreground"
      >
        {t('settled')}
      </p>
    );
  }
  if (!unsteady) return null;
  const page = unsteadyPage(opportunity);
  return (
    <Card data-slot="steadiness-card">
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {tRule('unsteady')}
          <UnsteadyDays figures={unsteady} />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <dl className="flex gap-8">
          {(['week', 'month'] as const).map((key) => (
            <div key={key}>
              <dt className="text-xs text-muted-foreground">{t(key)}</dt>
              <dd className="text-lg font-semibold tabular-nums">{percent(unsteady[key])}</dd>
            </div>
          ))}
        </dl>
        <div>
          <p className="font-medium">{t('whyTitle')}</p>
          <p className="text-muted-foreground">
            {page ? t('whyPage') : t('whyNew')}
            {page && (
              <span dir="ltr" className="mt-0.5 block break-all text-foreground">
                {page}
              </span>
            )}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
