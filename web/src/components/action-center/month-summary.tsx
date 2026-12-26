'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { CardImage } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { InfoTip } from '@/components/settings/info-tip';
import { ReadError } from '@/components/brand-visibility/read-error';
import { FeedRow } from '@/components/insights/this-month-feed';
import { SummaryScorecard } from '@/components/action-center/summary-scorecard';
import { getActionsSummary } from '@/lib/actions/actions-summary';
import {
  splitPercents,
  workSplit,
  type ActionsSummary as Summary,
  type ActionsSummaryResult,
} from '@/lib/action-center/summary';
import { monthSoFar } from '@/lib/insights-this-month';
import { localDay } from '@/lib/page-dots';

const TILES = ['came', 'accepted', 'completed', 'stuck'] as const;
type Tile = (typeof TILES)[number];

const SPLIT = [
  { key: 'agents', bar: 'bg-violet-500 dark:bg-violet-400' },
  { key: 'helped', bar: 'bg-sky-500 dark:bg-sky-400' },
  { key: 'team', bar: 'bg-slate-400 dark:bg-slate-500' },
] as const;

const tileValue = (summary: Summary, tile: Tile) =>
  tile === 'completed' ? summary.work.completed : summary[tile];

/**
 * Actions › Summary (unified work, PR 5): the month so far for an account
 * manager or an executive, read only. How many actions came in, were taken
 * on, were done and are stuck; who did the work (agents on their own, agents
 * with a person, the team); and the measured gains only. "Copy summary" puts
 * it in a few lines for a report or a chat. Below, History's Scorecard
 * (results by kind over 90 days) and a link to the KPIs (PR 6a).
 */
export function MonthSummary({
  brandId,
  read = getActionsSummary,
  now: nowProp,
}: {
  brandId: string;
  /** For tests. */
  read?: typeof getActionsSummary;
  now?: Date;
}) {
  const t = useTranslations('actionCenter.actionsPage.monthSummary');
  const [result, setResult] = useState<{
    brandId: string;
    attempt: number;
    value: ActionsSummaryResult;
  } | null>(null);
  const [now] = useState(() => nowProp ?? new Date());

  // Read on mount and for another brand; a retry reads again. The loading
  // state is "no answer for this brand yet", so nothing is reset in the effect.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    read(brandId, { ...monthSoFar(now), today: localDay(now) })
      .catch((): ActionsSummaryResult => ({ ok: false }))
      .then((value) => {
        if (live) setResult({ brandId, attempt, value });
      });
    return () => {
      live = false;
    };
  }, [brandId, now, read, attempt]);
  const retry = () => setAttempt((n) => n + 1);

  const shown = result?.brandId === brandId && result.attempt === attempt ? result.value : null;
  if (!shown) {
    return (
      <div data-slot="month-summary" aria-busy="true" aria-label={t('loading')} className="p-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {TILES.map((tile) => (
            <Skeleton key={tile} className="h-20" />
          ))}
        </div>
        <Skeleton className="mt-4 h-40" />
      </div>
    );
  }
  if (!shown.ok) {
    return (
      <div data-slot="month-summary" className="p-4">
        <ReadError title={t('readError')} onRetry={retry} compact />
      </div>
    );
  }

  const summary = shown.summary;
  const split = workSplit(summary.work);
  const percents = splitPercents(split);

  const copy = () => {
    const lines = [
      t('copyTitle'),
      ...TILES.map((tile) => `${t(`tiles.${tile}.label`)}: ${tileValue(summary, tile)}`),
      t('copyWho', split),
      ...summary.work.measured.map((item) =>
        item.result?.kind === 'rank'
          ? t('copyRank', { before: item.result.before, after: item.result.after })
          : item.result?.kind === 'citations'
            ? t('copyCitations', { before: item.result.before, after: item.result.after })
            : '',
      ),
    ].filter(Boolean);
    void navigator.clipboard
      .writeText(lines.join('\n'))
      .then(() => toast.success(t('copied')))
      .catch(() => toast.error(t('copyFailed')));
  };

  return (
    <div data-slot="month-summary" className="space-y-4 p-4">
      <div data-card="box" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 data-card-image="skip" className="text-sm font-semibold">
            {t('title')}
          </h3>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={copy}
              data-action="actions.summary.copy"
            >
              <Copy className="h-3.5 w-3.5" />
              {t('copy')}
            </Button>
            <CardImage card="actions-month" title={t('title')} range="" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {TILES.map((tile) => (
            <div key={tile} data-tile={tile} className="rounded-lg border bg-card p-3">
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                {t(`tiles.${tile}.label`)}
                <InfoTip label={t('tileInfoLabel')} text={t(`tiles.${tile}.info`)} />
              </div>
              <p
                className={
                  tile === 'stuck' && summary.stuck > 0
                    ? 'mt-1 text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400'
                    : 'mt-1 text-2xl font-semibold tabular-nums'
                }
              >
                {tileValue(summary, tile)}
              </p>
            </div>
          ))}
        </div>

        <section className="rounded-lg border bg-card p-3" data-slot="summary-who">
          <h4 className="text-sm font-medium">{t('who.title')}</h4>
          {summary.work.completed === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">{t('who.empty')}</p>
          ) : (
            <>
              <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-muted">
                {SPLIT.map(({ key, bar }) =>
                  percents[key] > 0 ? (
                    <span key={key} className={bar} style={{ width: `${percents[key]}%` }} />
                  ) : null,
                )}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {SPLIT.map(({ key, bar }) => (
                  <li key={key} data-split={key} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${bar}`} />
                    {t(`who.${key}`, { count: split[key] })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="rounded-lg border bg-card p-3" data-slot="summary-measured">
          <div className="flex items-center gap-1">
            <h4 className="text-sm font-medium">{t('measured.title')}</h4>
            <InfoTip label={t('tileInfoLabel')} text={t('measured.info')} />
          </div>
          {summary.work.measured.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">{t('measured.empty')}</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {summary.work.measured.map((item) => (
                <FeedRow key={item.id} item={item} now={now} />
              ))}
            </ul>
          )}
        </section>
      </div>

      <SummaryScorecard brandId={brandId} />
    </div>
  );
}
