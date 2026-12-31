'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { platformLabel } from '@/config/platform-labels';
import type { Comparison, ResultRow } from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { cn } from '@/lib/utils';

/** How the results shown stand against the run before, in counts. */
export function CompareSummary({
  comparison: { finishedAt, results, platforms },
  rows,
}: {
  comparison: Comparison;
  rows: ResultRow[];
}) {
  const t = useTranslations('simulation.compare');
  const format = useFormatter();
  const changes = rows.flatMap((r) => (results[r.id] ? [results[r.id]!.change] : []));
  const count = (is: (change: number) => boolean) => format.number(changes.filter(is).length);
  const other = rows.flatMap((r) => (platforms[r.id] ? [platforms[r.id]] : []));
  const left = rows.length - changes.length - other.length;
  const day = format.dateTime(new Date(finishedAt), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return (
    <div
      role="status"
      className="space-y-1 rounded-xl bg-card px-4 py-3 text-sm ring-1 ring-foreground/10"
    >
      <p className="flex items-center gap-1.5">
        <span className="min-w-0">
          {t('with', { day })}{' '}
          {changes.length > 0 && (
            <span className="font-medium">
              {t('counts', {
                up: count((n) => n > 0),
                down: count((n) => n < 0),
                unclear: count((n) => n === 0),
              })}
            </span>
          )}
        </span>
        <InfoTip label={t('start')} text={t('help')} />
      </p>
      {other.length > 0 && (
        <p className="text-muted-foreground">
          {t('platforms', {
            count: format.number(other.length),
            platforms: orderPlatforms([...new Set(other.flat())])
              .map((id) => platformLabel(id))
              .join(', '),
          })}
        </p>
      )}
      {left > 0 && (
        <p className="text-muted-foreground">{t('left', { count: format.number(left) })}</p>
      )}
    </div>
  );
}

/** One result's change in points; nothing where it can't be compared. */
export function Change({ of }: { of: Comparison['results'][string] | undefined }) {
  const t = useTranslations('simulation.compare');
  const format = useFormatter();
  if (!of) return null;
  return (
    <span
      className={cn(
        'block text-[13px] tabular-nums',
        of.change > 0 && 'text-green-700 dark:text-green-400',
        of.change < 0 && 'text-red-700 dark:text-red-400',
        of.change === 0 && 'text-muted-foreground',
      )}
    >
      {of.change === 0 ? t('unclear') : format.number(of.change, { signDisplay: 'exceptZero' })}
    </span>
  );
}
