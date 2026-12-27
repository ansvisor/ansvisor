'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';
import { getActionResult } from '@/lib/actions/action-history';
import { FINAL_READING_DAY, type ActionResult } from '@/lib/action-center/history';
import { isPassClosedReason } from '@/lib/action-center/registry';
import { cn } from '@/lib/utils';

/**
 * One metric an action moved, as before → after.
 *
 * Both halves are shown rather than only the delta: a jump of seven means
 * something different at a base of ten than at a base of a thousand, and the
 * reader deciding whether the work paid off needs the base.
 */
function ResultMetricCard({
  label,
  before,
  after,
  delta,
  unit,
}: {
  label: string;
  before: number;
  after: number;
  delta: number;
  unit: string;
}) {
  const suffix = unit === 'percent' ? '%' : '';
  const rose = delta > 0;
  return (
    <div className="rounded-md border p-3" data-slot="result-metric">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-1 text-lg font-semibold tabular-nums',
          rose
            ? 'text-emerald-600 dark:text-emerald-400'
            : delta < 0
              ? 'text-red-600 dark:text-red-400'
              : '',
        )}
      >
        {rose ? '↑' : delta < 0 ? '↓' : ''}
        {Math.abs(delta)}
        {suffix}
      </p>
      <p className="text-[11px] tabular-nums text-muted-foreground">
        {before}
        {suffix} → {after}
        {suffix}
      </p>
    </div>
  );
}

/**
 * A closed action's result in the Actions drawer, as History's drawer showed
 * it: its readings a week, two weeks and a month after it closed, the metrics
 * before → after, the brand-wide line, its net of the prompts it didn't touch,
 * what its signals did, and why it was dismissed. Read once it opens; a failed
 * read shows nothing rather than a wrong result.
 */
export function ActionResultSection({ brandId, actionId }: { brandId: string; actionId: string }) {
  const t = useTranslations('actionCenter.historyPage');
  const tRegistry = useTranslations('actionCenter.registry');
  const tDismiss = useTranslations('actionCenter.dismissReason');
  const tOutcome = useTranslations('actionCenter.actionOutcome');
  const [read, setRead] = useState<{ id: string; result: ActionResult | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getActionResult(brandId, actionId).then(
      (result) => {
        if (!cancelled) setRead({ id: actionId, result });
      },
      (err: unknown) => {
        console.error('[action-result] read failed', err);
        if (!cancelled) setRead({ id: actionId, result: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, actionId]);

  if (!read || read.id !== actionId) {
    return (
      <section aria-busy data-testid="action-result-loading">
        <p className="text-xs font-medium text-muted-foreground">{t('drawer.result')}</p>
        <Skeleton className="mt-1.5 h-16 w-full" />
      </section>
    );
  }
  const item = read.result;
  if (!item) return null;

  const measured = item.results.length > 0;
  // Its net of the brand's prompts it didn't touch (learning B2), in the metrics it can name.
  const controlNet = item.controlNet?.net.filter((m) => tRegistry.has(`${m.metric}.name`)) ?? [];

  return (
    <section data-slot="action-result">
      <p className="text-xs font-medium text-muted-foreground">{t('drawer.result')}</p>
      {item.status === 'dismissed' && item.dismissReason === 'replaced' && (
        <p className="mt-1 text-xs">{t('drawer.replaced')}</p>
      )}
      {item.status === 'dismissed' && item.dismissReason === 'signals_resolved' && (
        <p className="mt-1 text-xs">{t('drawer.signalsResolved')}</p>
      )}
      {item.status === 'dismissed' &&
        item.dismissReason &&
        !isPassClosedReason(item.dismissReason) && (
          <p className="mt-1 text-xs">
            {t('drawer.dismissedBecause', { reason: tDismiss(`${item.dismissReason}.label`) })}
          </p>
        )}
      {!!item.readings?.length && (
        <p className="mt-1 text-xs" data-slot="action-result-readings">
          {t('drawer.readings', {
            list: item.readings
              .map((r) => t('drawer.reading', { day: r.day, outcome: tOutcome(r.outcome) }))
              .join(' · '),
          })}
          {!item.outcomeFinal && (
            <span className="text-muted-foreground">
              {' '}
              {t('drawer.finalOn', { day: FINAL_READING_DAY })}
            </span>
          )}
        </p>
      )}
      {item.primaryMetric && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t('drawer.primary', { metric: tRegistry(`${item.primaryMetric}.name`) })}
        </p>
      )}
      {item.measuredOn && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t('drawer.measuredOn', { ...item.measuredOn })}
        </p>
      )}
      {item.dataGaps && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          {t(item.dataGaps.tooMany ? 'drawer.gapsTooMany' : 'drawer.gaps', {
            before: item.dataGaps.before,
            after: item.dataGaps.after,
          })}
        </p>
      )}
      {item.auditAfter && (
        // A fix's own aim: does the page pass when audited again?
        <p className="mt-1 text-xs">
          {item.auditAfter.audited
            ? t('drawer.auditAfter', { ...item.auditAfter })
            : t('drawer.auditNotYet', { pages: item.auditAfter.pages })}
        </p>
      )}
      {item.signalsAfter && (
        // The closest measure to the action's own aim: did what raised it end?
        <p className="mt-1 text-xs">{t('drawer.signalsAfter', { ...item.signalsAfter })}</p>
      )}
      {!measured && (
        <p className="mt-1 text-xs text-muted-foreground">
          {item.status === 'dismissed'
            ? t('dismissedResult.explain')
            : t(`outcomeExplain.${item.outcome}`)}
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        {item.results.map((metric) => (
          <ResultMetricCard
            key={metric.id}
            label={tRegistry(`${metric.metric}.name`)}
            before={metric.before ?? 0}
            after={metric.after ?? 0}
            delta={metric.delta ?? 0}
            unit={metric.unit}
          />
        ))}
        <div className="rounded-md border p-3">
          <p className="text-[11px] text-muted-foreground">{t('drawer.timeToClose')}</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">
            {item.timeToCloseDays != null ? t('drawer.days', { n: item.timeToCloseDays }) : '—'}
          </p>
          <p className="text-[11px] text-muted-foreground">{t('drawer.fromStart')}</p>
        </div>
      </div>
      {!!item.brandWideResults?.length && (
        // The second line: the whole brand over the same windows.
        <p className="mt-2 text-xs text-muted-foreground">
          {t('drawer.brandWide', {
            list: item.brandWideResults
              .map((m) => `${tRegistry(`${m.metric}.name`)} ${m.before} → ${m.after}`)
              .join(' · '),
          })}
        </p>
      )}
      {item.controlNet && controlNet.length > 0 && (
        // Net of the brand's prompts it didn't touch (learning B2).
        <p className="mt-1 text-xs text-muted-foreground" data-slot="action-result-net">
          {t('drawer.controlNet', {
            basis: item.controlNet.basis,
            prompts: item.controlNet.prompts,
            list: controlNet
              .map((m) =>
                t(m.unit === 'points' ? 'drawer.netPoints' : 'drawer.netPercent', {
                  metric: tRegistry(`${m.metric}.name`),
                  value: `${m.net > 0 ? '+' : m.net < 0 ? '−' : ''}${Math.abs(m.net)}`,
                }),
              )
              .join(' · '),
          })}
        </p>
      )}
    </section>
  );
}
