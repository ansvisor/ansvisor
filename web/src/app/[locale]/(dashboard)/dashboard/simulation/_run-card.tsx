'use client';

import { useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';
import { isCloud } from '@/config/plans';
import type { SimulationRun } from '@/lib/simulation/setup';

/** The failures with words of their own; the rest read as `failed`. */
const FAILURES = [
  'provider',
  'no_answers',
  'no_audience',
  'stopped',
  'own_key',
  'spending_limit',
  'busy',
] as const;
type Failure = (typeof FAILURES)[number] | 'failed';

const failureOf = (code: string | null): Failure =>
  FAILURES.find((known) => known === code) ?? 'failed';

/** A run under way, or why the latest one failed. */
export function RunCard({ run }: { run: SimulationRun }) {
  const t = useTranslations('simulation.run');
  if (run.status === 'failed') {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
      >
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div className="space-y-1">
          <p className="font-medium">{t('failedTitle')}</p>
          <p>{t(`failed.${failureOf(run.error)}`)}</p>
          {isCloud() && <p>{t('notCounted')}</p>}
        </div>
      </div>
    );
  }
  const { answersRead: read, answersTotal: total } = run;
  const line = run.inLine
    ? t('inLine')
    : !total
      ? t('preparing')
      : read < total
        ? t('reading', { read, total })
        : t('choosing');
  return (
    <div className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
      <p role="status" className="text-base font-medium">
        {line}
      </p>
      <div
        role="progressbar"
        aria-label={t('progress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={total ? Math.round((100 * read) / total) : undefined}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-gold transition-[width]"
          style={{ width: `${total ? Math.max(4, (100 * read) / total) : 4}%` }}
        />
      </div>
      {run.inLine && <p>{t('inLineHint')}</p>}
      <p className="text-muted-foreground">{t('leave')}</p>
    </div>
  );
}
