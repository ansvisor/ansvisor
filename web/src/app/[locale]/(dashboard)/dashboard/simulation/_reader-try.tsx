'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isBroken, mayPass, type SimulationReader } from '@/lib/simulation/reader';

/** An amount in dollars; one under a cent says so. */
export function useMoney() {
  const format = useFormatter();
  const t = useTranslations('simulation.reader');
  return (usd: number) => {
    const inDollars = (value: number, digits: number) =>
      format.number(value, {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
    if (usd > 0 && usd < 0.01) return t('underCent', { amount: inDollars(0.01, 2) });
    return inDollars(usd, Number.isInteger(usd) ? 0 : 2);
  };
}

const RED =
  'flex items-start gap-2.5 rounded-lg border border-red-300 bg-red-50 p-3 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200';

/**
 * The last step on the workspace's own key: one prompt goes first, then what
 * it used and what the others may cost, worked out from that.
 */
export function ReaderTry({
  reader,
  kind,
  count,
  estimate,
  onSee,
  onReader,
}: {
  reader: SimulationReader;
  kind: 'try' | 'rest' | 'all';
  /** How many prompts the estimate is of. */
  count: number;
  estimate: { from: number; to: number } | null;
  /** Opens the try's result. */
  onSee: () => void;
  /** Opens Reading model. */
  onReader: () => void;
}) {
  const t = useTranslations('simulation.reader.try');
  const format = useFormatter();
  const money = useMoney();
  const { last } = reader;
  const model = Object.values(reader.models)
    .flat()
    .find((m) => m.id === reader.model)?.label;
  if (isBroken(reader)) {
    return (
      <div role="alert" className={RED}>
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="space-y-2">
          <p className="font-medium">{t('broken')}</p>
          <p>{t('brokenText')}</p>
          <Button variant="outline" size="sm" onClick={onReader}>
            {t('fix')}
          </Button>
        </div>
      </div>
    );
  }
  const over = estimate && mayPass(reader, estimate.to);
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-[1_1_12rem] text-muted-foreground">
          {t('with', { model: model ?? '' })}
        </p>
        <Button variant="outline" size="sm" onClick={onReader}>
          {t('change')}
        </Button>
      </div>
      {kind === 'try' && (
        <div>
          <p className="font-medium">{t('title')}</p>
          <p className="text-muted-foreground">{t('text')}</p>
        </div>
      )}
      {kind === 'rest' && last && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="min-w-0 flex-[1_1_12rem] font-medium">{t('done')}</p>
            <Button variant="outline" size="sm" onClick={onSee}>
              {t('see')}
            </Button>
          </div>
          <dl className="flex flex-wrap gap-x-8 gap-y-2">
            {last.usd !== null && (
              <div>
                <dt className="text-xs text-muted-foreground">{t('spent')}</dt>
                <dd className="font-medium tabular-nums">{money(last.usd)}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted-foreground">{t('answers')}</dt>
              <dd className="font-medium tabular-nums">{format.number(last.answers)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('tokens')}</dt>
              <dd className="font-medium tabular-nums">{format.number(last.tokens)}</dd>
            </div>
          </dl>
        </>
      )}
      {estimate?.to === 0 && (
        <div>
          <p className="font-medium">{t('free')}</p>
          <p className="text-muted-foreground">{t('freeText')}</p>
        </div>
      )}
      {estimate && estimate.to > 0 && (
        <div>
          <p className="font-medium">
            {t(kind === 'rest' ? 'rest' : 'all', {
              count,
              from: money(estimate.from),
              to: money(estimate.to),
            })}
          </p>
          {over ? (
            <p className="text-red-700 dark:text-red-400">
              {t('over', { limit: money(reader.monthlyUsd!) })}
            </p>
          ) : (
            <p className="text-muted-foreground">{t('estimate')}</p>
          )}
        </div>
      )}
    </div>
  );
}
