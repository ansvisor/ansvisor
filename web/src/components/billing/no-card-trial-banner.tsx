'use client';

import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUserRole } from '@/hooks/use-user-role';
import { isDemoSelected } from '@/lib/demo/demo-brand';
import { intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { NO_CARD_TRIAL } from '@/config/plans';
import { START_PLAN_EVENT, StartPlanDialog } from './start-plan-dialog';

/** The last days of the trial, when the band turns to a warning. */
export const NO_CARD_WARN_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days left until `endsAt`, at least 0; a part day counts as one. */
export function daysLeft(endsAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / DAY_MS));
}

/**
 * The band across the top of the dashboard while the trial runs without a
 * card (00582): days left and its limits, and, for an admin, Start your plan
 * (StartPlanDialog). Amber in its last days. With a card saved, it says when
 * the plan starts. It doesn't close: the trial's end is what it's for. Other
 * members are told to ask an admin; nothing on the demo brand.
 */
export function NoCardTrialBanner() {
  const t = useTranslations('noCardTrial');
  const locale = intlLocaleOf(useLocale());
  const { noCardTrial, trialCardSaved, trialEndsAt, subscriptionActive, promptPlatformIds } =
    usePlanContext();
  const { canAdmin } = useUserRole();
  const brandsLoaded = useBrandStore((s) => s.loaded);
  const demoSelected = useBrandStore(isDemoSelected);
  const [open, setOpen] = useState(false);
  // The days are counted in the browser only: no server/client mismatch.
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock, read once after mount
    setNow(Date.now());
  }, []);

  useEffect(() => {
    if (!noCardTrial || !canAdmin) return;
    const openDialog = () => setOpen(true);
    window.addEventListener(START_PLAN_EVENT, openDialog);
    return () => window.removeEventListener(START_PLAN_EVENT, openDialog);
  }, [noCardTrial, canAdmin]);

  if (!noCardTrial || !trialEndsAt || !subscriptionActive || now === null) return null;
  if (!brandsLoaded || demoSelected) return null;

  const days = daysLeft(trialEndsAt, now);
  const warn = !trialCardSaved && days <= NO_CARD_WARN_DAYS;
  const date = new Date(trialEndsAt).toLocaleDateString(locale, {
    month: 'long',
    day: 'numeric',
  });
  const text = trialCardSaved
    ? t('bannerSaved', { date, prompts: NO_CARD_TRIAL.maxPrompts })
    : warn
      ? t('bannerWarn', { days, date })
      : t('banner', {
          days,
          prompts: NO_CARD_TRIAL.maxPrompts,
          engines: promptPlatformIds?.includes('google-aio') ? 'aio' : 'base',
        });

  return (
    <>
      <div
        role="status"
        data-slot="no-card-trial-banner"
        className={cn(
          'flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm',
          warn
            ? 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30'
            : 'bg-card',
        )}
      >
        <Sparkles
          aria-hidden
          className={cn(
            'h-4 w-4 shrink-0',
            warn ? 'text-amber-600 dark:text-amber-500' : 'text-muted-foreground',
          )}
        />
        <p
          className={cn(
            'min-w-0 flex-1',
            warn ? 'text-amber-900 dark:text-amber-200' : 'text-foreground',
          )}
        >
          {text}
          {!canAdmin && <> {t('askAdmin')}</>}
        </p>
        {canAdmin && (
          <Button size="sm" variant={warn ? 'default' : 'outline'} onClick={() => setOpen(true)}>
            {t('startPlan')}
          </Button>
        )}
      </div>
      {canAdmin && (
        <StartPlanDialog open={open} onOpenChange={setOpen} cardSaved={trialCardSaved} />
      )}
    </>
  );
}
