'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CardImage } from '@/components/card-image';
import { Skeleton } from '@/components/ui/skeleton';
import { InfoTip } from '@/components/settings/info-tip';
import { ReadError } from '@/components/brand-visibility/read-error';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { ScorecardTable } from '@/components/action-center/scorecard-table';
import { getActionScorecard } from '@/lib/actions/action-scorecard';
import { SCORECARD_BY, type ScorecardBy, type ScorecardRow } from '@/lib/action-center/scorecard';
import { ACTION_CENTER_KPIS } from '@/lib/action-center/tabs';
import { cn } from '@/lib/utils';

/**
 * The days Summary's scorecard reads back: an action's final reading comes
 * 30 days after it closed (learning B1), so a month alone would hold mostly
 * readings so far. History's Scorecard started on the same 90 days.
 */
export const SCORECARD_DAYS = 90;

/**
 * Actions › Summary's "Results by kind" (unified work, PR 6a): History's
 * Scorecard, what each kind of action (or play) did over the past 90 days,
 * and a link to the brand's KPIs. Read when shown, as the person (RLS).
 */
export function SummaryScorecard({
  brandId,
  read = getActionScorecard,
}: {
  brandId: string;
  /** For tests. */
  read?: typeof getActionScorecard;
}) {
  const t = useTranslations('actionCenter.actionsPage.monthSummary.scorecard');
  const tHistory = useTranslations('actionCenter.historyPage');
  const [by, setBy] = useState<ScorecardBy>('kind');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    rows: ScorecardRow[] | null;
  } | null>(null);
  const key = `${brandId}:${by}:${attempt}`;

  useEffect(() => {
    let live = true;
    const from = new Date(Date.now() - SCORECARD_DAYS * 86_400_000).toISOString();
    read(brandId, { from, by })
      .then(
        (rows) => rows,
        () => null,
      )
      .then((rows) => {
        if (live) setResult({ key, rows });
      });
    return () => {
      live = false;
    };
  }, [brandId, by, read, key]);

  const shown = result?.key === key ? result : null;

  return (
    <section
      data-card="box"
      className="rounded-lg border bg-card p-3"
      data-slot="summary-scorecard"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h4 data-card-image="skip" className="text-sm font-medium">
            {t('title', { days: SCORECARD_DAYS })}
          </h4>
          <InfoTip label={t('infoLabel')} text={tHistory('scorecard.note')} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={tHistory('scorecard.by.label')}
            className="flex h-8 items-center gap-0.5 rounded-md border p-0.5 dark:bg-muted/40"
          >
            {SCORECARD_BY.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={by === option}
                data-action={`actions.summary.scorecard.${option}`}
                onClick={() => setBy(option)}
                className={cn(
                  'flex h-full items-center rounded-[5px] px-2.5 text-xs font-medium transition-colors',
                  by === option ? SEGMENT_ON : SEGMENT_OFF,
                )}
              >
                {tHistory(`scorecard.by.${option}`)}
              </button>
            ))}
          </div>
          <Link
            href={ACTION_CENTER_KPIS}
            data-action="actions.summary.kpis"
            data-card-image="skip"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {t('kpis')}
            <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
          </Link>
          {!!shown?.rows?.length && (
            <CardImage
              card="actions-results"
              title={t('title', { days: SCORECARD_DAYS })}
              range=""
            />
          )}
        </div>
      </div>
      <div className="mt-3">
        {!shown ? (
          <Skeleton className="h-32" aria-label={t('loading')} />
        ) : shown.rows === null ? (
          <ReadError
            title={tHistory('scorecard.error')}
            onRetry={() => setAttempt((n) => n + 1)}
            compact
          />
        ) : (
          <ScorecardTable rows={shown.rows} by={by} />
        )}
      </div>
    </section>
  );
}
