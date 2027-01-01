'use client';

import type { ReactNode } from 'react';
import { ChevronLeft, Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Link } from '@/i18n/navigation';
import type { PlanSimulationsView } from '@/lib/billing/simulation-packs';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import { MONTHLY_SIMULATED_PROMPTS } from '@/lib/simulation/allowance';
import {
  backHref,
  MAX_PER_SIZE,
  PACKS_ANCHOR,
  type PackReturn,
  type SimulationCounts,
} from '@/lib/simulation/packs';
import { cn } from '@/lib/utils';
import { formatDate, formatPackPrice } from './add-ons-card';

/** Back to the step of the simulation someone came from. */
export function BackToSimulation({ from }: { from: PackReturn }) {
  const t = useTranslations('settings.planAddOns.simulations');
  return (
    <Link
      href={backHref(from)}
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'bg-card')}
    >
      <ChevronLeft className="rtl:rotate-180" aria-hidden />
      {t('back')}
    </Link>
  );
}

/**
 * Simulation packs (00837) among Billing's add-ons: what is left of the plan's
 * own number and of the packs, and the sizes to put in the cart. Starter sees
 * what Growth has instead of the sizes.
 */
export function SimulationPacksCard({
  view,
  planName,
  currency,
  counts,
  onCount,
  onPlans,
  disabled,
  from,
}: {
  view: PlanSimulationsView;
  planName: string;
  currency: string;
  counts: SimulationCounts;
  onCount: (units: number, count: number) => void;
  /** Opens the plans, for Starter. */
  onPlans?: () => void;
  disabled: boolean;
  /** Where in the simulation someone came from; null for no one's. */
  from: PackReturn | null;
}) {
  const t = useTranslations('settings.planAddOns.simulations');
  const locale = intlLocaleOf(useLocale());
  const { month, packs, sizes } = view;
  const growth = view.mode === 'growth';
  return (
    <div id={PACKS_ANCHOR} className="scroll-mt-6 space-y-3">
      {from && <BackToSimulation from={from} />}
      <Card>
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>
            {t(growth ? 'starterText' : 'text')} <InfoTip label={t('info')} text={t('infoText')} />
          </CardDescription>
        </CardHeader>
        <CardContent className="@container space-y-4">
          <dl className="grid gap-2 @md:grid-cols-2">
            <Figure
              name={t('month')}
              note={t('monthNote', { plan: planName, date: formatDate(month.resetsAt, locale) })}
            >
              <bdi>
                {formatNumber(month.left)} / {formatNumber(month.limit)}
              </bdi>
            </Figure>
            <Figure
              name={t('packs')}
              note={packs ? t('packsNote', { date: formatDate(packs.until, locale) }) : t('none')}
            >
              {formatNumber(packs?.left ?? 0)}
            </Figure>
          </dl>
          {growth ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2 text-sm">
              <p className="min-w-0 flex-[1_1_14rem]">
                <span className="block font-medium">
                  {t('growthTitle', { count: MONTHLY_SIMULATED_PROMPTS.growth })}
                </span>
                <span className="block text-[13px] text-muted-foreground">{t('growthText')}</span>
              </p>
              {onPlans && <Button onClick={onPlans}>{t('growthGo')}</Button>}
            </div>
          ) : (
            <div role="group" aria-label={t('label')} className="grid gap-3 @lg:grid-cols-3">
              {sizes.map(({ units, priceCents }) => {
                const count = counts[units] ?? 0;
                return (
                  <div
                    key={units}
                    role="group"
                    aria-label={t('size', { count: units })}
                    data-slot="simulation-pack-size"
                    className={cn(
                      'flex min-w-0 flex-col rounded-xl border p-4 text-sm transition-colors',
                      count > 0 ? 'border-foreground bg-accent' : 'bg-card',
                      disabled && 'opacity-60',
                    )}
                  >
                    <span className="font-semibold">{t('size', { count: units })}</span>
                    <span className="mt-1 text-2xl font-bold tabular-nums">
                      {formatPackPrice(priceCents, currency)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t('each', {
                        price: formatPackPrice(Math.round(priceCents / units), currency),
                      })}
                    </span>
                    <div className="mt-3 flex items-center justify-between rounded-lg border bg-card">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('fewer', { count: units })}
                        disabled={disabled || count <= 0}
                        onClick={() => onCount(units, count - 1)}
                      >
                        <Minus className="h-4 w-4" />
                      </Button>
                      <span aria-live="polite" className="font-medium tabular-nums">
                        {count}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('more', { count: units })}
                        disabled={disabled || count >= MAX_PER_SIZE}
                        onClick={() => onCount(units, count + 1)}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {!growth && <p className="text-xs text-muted-foreground">{t('lineSub')}</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function Figure({ name, note, children }: { name: string; note: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <dt className="text-[13px] text-muted-foreground">{name}</dt>
      <dd>
        <span className="block text-lg font-semibold tabular-nums">{children}</span>
        <span className="block text-[13px] text-muted-foreground">{note}</span>
      </dd>
    </div>
  );
}
