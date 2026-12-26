'use client';

import { useLocale, useTranslations } from 'next-intl';
import { AddPackButton } from '@/components/ai-usage/add-pack';
import { InfoTip } from '@/components/settings/info-tip';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { isNoPlan } from '@/lib/billing/no-plan';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  counterTone,
  hasContentQuota,
  usagePercent,
  usageTone,
  type ContentUsage,
  type UsageCounter,
  type UsageTone,
} from '@/lib/content-usage';

const BAR_CLASS: Record<UsageTone, string> = {
  normal: 'bg-emerald-500',
  warning: 'bg-amber-500',
  exhausted: 'bg-red-500',
  unlimited: 'bg-muted-foreground/30',
};

const LEFT_CLASS: Record<UsageTone, string> = {
  normal: 'text-muted-foreground',
  warning: 'text-amber-600 dark:text-amber-400',
  exhausted: 'text-red-600 dark:text-red-400',
  unlimited: 'text-muted-foreground',
};

/**
 * This billing period's content usage (CONTENT-001): new opportunities and
 * briefs against the plan's two monthly limits, when they renew, and Add pack
 * for more, where the plan sells content packs (#3872). Renders nothing on
 * plans that limit neither (self-hosted, unlimited Enterprise).
 */
export function ContentUsageCard({
  usage,
  onBought,
  className,
}: {
  usage: ContentUsage | null;
  /** A content pack was paid and counts: read the usage again. */
  onBought?: () => void;
  className?: string;
}) {
  const t = useTranslations('content.usage');
  const tReadOnly = useTranslations('readOnly');
  const locale = useLocale();
  const { isLocked } = useUpgradeGate();

  if (!hasContentQuota(usage)) return null;

  // Without an active plan the limits read 0: what was used, and that there's
  // no plan, rather than "limit reached" and the old plan's name.
  const noPlan = isNoPlan(usage, isLocked);

  const resets = usage.periodEnd
    ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
        new Date(usage.periodEnd),
      )
    : null;
  const exhausted =
    !noPlan &&
    (usageTone(usage.opportunities) === 'exhausted' || usageTone(usage.briefs) === 'exhausted');
  const per = usage.opportunities.faqPagesPerContent;
  const counts = per ? `${t('tooltip')} ${t('tooltipFaqs', { per })}` : t('tooltip');
  // Without an active plan there's no renewal to reset them on.
  const tooltip = noPlan ? counts : `${counts} ${t('tooltipResets', { date: resets ?? '' })}`;

  return (
    <Card className={className}>
      <CardContent className="@container space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 basis-60 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <CardTitle>{t('title')}</CardTitle>
              <InfoTip label={t('info')} text={tooltip} />
            </div>
            <p className="text-xs text-muted-foreground">
              {noPlan
                ? tReadOnly('noPlan')
                : [
                    usage.planName && t('plan', { plan: usage.planName }),
                    resets && t('resets', { date: resets }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
              {exhausted && usage.plan === 'starter' && (
                <>
                  {' · '}
                  <Link
                    href="/dashboard/settings?tab=billing"
                    className="font-medium text-foreground underline underline-offset-2"
                  >
                    {t('upgrade')}
                  </Link>
                </>
              )}
            </p>
          </div>
          {!noPlan && <AddPackButton onBought={onBought} />}
        </div>
        <div className="grid gap-4 @md:grid-cols-2 @md:gap-6">
          <div className="min-w-0">
            <Counter label={t('opportunities')} counter={usage.opportunities} noPlan={noPlan} />
            {usage.opportunities.faqs && (
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {t('faqs', usage.opportunities.faqs)}
              </p>
            )}
          </div>
          <Counter label={t('briefs')} counter={usage.briefs} noPlan={noPlan} />
        </div>
      </CardContent>
    </Card>
  );
}

function Counter({
  label,
  counter,
  noPlan,
}: {
  label: string;
  counter: UsageCounter;
  noPlan: boolean;
}) {
  const t = useTranslations('content.usage');
  const tone = counterTone(counter, noPlan);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">{label}</span>
        {tone === 'unlimited' ? (
          <span className="text-muted-foreground">{t('unlimited')}</span>
        ) : tone === 'noPlan' ? (
          // What was used; there's no limit to count it against.
          <span className="text-sm font-semibold tabular-nums">{counter.used}</span>
        ) : (
          <span className="tabular-nums">
            <span className="text-sm font-semibold">{counter.used}</span>
            <span className="text-muted-foreground"> / {counter.limit}</span>
          </span>
        )}
      </div>
      {tone !== 'unlimited' && tone !== 'noPlan' && (
        <>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn('h-full rounded-full', BAR_CLASS[tone])}
              style={{ width: `${usagePercent(counter)}%` }}
            />
          </div>
          <p className={cn('mt-0.5 text-[11px] tabular-nums', LEFT_CLASS[tone])}>
            {tone === 'exhausted'
              ? t('limitReached')
              : t('remaining', { count: counter.remaining })}
          </p>
        </>
      )}
    </div>
  );
}
