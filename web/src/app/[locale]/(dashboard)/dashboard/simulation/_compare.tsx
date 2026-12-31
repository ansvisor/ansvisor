'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { platformLabel } from '@/config/platform-labels';
import type { Comparison, ResultRow } from '@/lib/simulation/results';
import { orderPlatforms } from '@/lib/simulation/setup';
import { cn } from '@/lib/utils';

/** The days the results shown are compared with, the first one first. */
function useDays(results: Comparison['results'], rows: ResultRow[]) {
  const format = useFormatter();
  const times = rows.flatMap((r) => results[r.id]?.finishedAt ?? []).sort();
  return [
    ...new Set(
      times.map((time) =>
        format.dateTime(new Date(time), { day: 'numeric', month: 'long', year: 'numeric' }),
      ),
    ),
  ];
}

/** The results' changes for the rows; each with its day where the days differ. */
export function useChanges(comparison: Comparison | null, rows: ResultRow[]): Changes | undefined {
  const several = useDays(comparison?.results ?? {}, rows).length > 1;
  return comparison ? { results: comparison.results, dated: several } : undefined;
}

export interface Changes {
  results: Comparison['results'];
  dated: boolean;
}

/** How the results shown stand against the ones before, in counts. */
export function CompareSummary({
  comparison: { results, platforms, models = [] },
  rows,
}: {
  comparison: Comparison;
  rows: ResultRow[];
}) {
  const t = useTranslations('simulation.compare');
  const format = useFormatter();
  const changes = rows.flatMap((r) => results[r.id] ?? []);
  const count = (is: (c: (typeof changes)[number]) => boolean) =>
    format.number(changes.filter(is).length);
  const other = rows.flatMap((r) => (platforms[r.id] ? [platforms[r.id]] : []));
  const model = rows.filter((r) => models.includes(r.id)).length;
  const left = rows.length - changes.length - other.length - model;
  const days = useDays(results, rows);
  return (
    <div
      role="status"
      className="space-y-1 rounded-xl bg-card px-4 py-3 text-sm ring-1 ring-foreground/10"
    >
      <p className="flex items-center gap-1.5">
        <span className="min-w-0">
          {days.length > 1
            ? t('withSeveral', { from: days[0]!, to: days.at(-1)! })
            : days.length === 1 && t('with', { day: days[0]! })}{' '}
          {changes.length > 0 && (
            <span className="font-medium">
              {t('counts', {
                up: count((c) => c.change > 0),
                down: count((c) => c.change < 0),
                same: count((c) => c.same),
                unclear: count((c) => c.change === 0 && !c.same),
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
      {model > 0 && (
        <p className="text-muted-foreground">{t('models', { count: format.number(model) })}</p>
      )}
      {left > 0 && (
        <p className="text-muted-foreground">{t('left', { count: format.number(left) })}</p>
      )}
    </div>
  );
}

/** One result's change in points; nothing where it can't be compared. */
export function Change({ changes, id }: { changes: Changes | undefined; id: string }) {
  const t = useTranslations('simulation.compare');
  const format = useFormatter();
  const of = changes?.results[id];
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
      {of.change !== 0
        ? format.number(of.change, { signDisplay: 'exceptZero' })
        : t(of.same ? 'same' : 'unclear')}
      {changes.dated && (
        <span className="block text-xs font-normal text-muted-foreground">
          {t('since', {
            day: format.dateTime(new Date(of.finishedAt), { day: 'numeric', month: 'short' }),
          })}
        </span>
      )}
    </span>
  );
}
