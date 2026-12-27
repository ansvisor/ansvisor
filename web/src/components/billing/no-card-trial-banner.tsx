'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Link } from '@/i18n/navigation';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUserRole } from '@/hooks/use-user-role';
import { isDemoSelected } from '@/lib/demo/demo-brand';
import { intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { NO_CARD_TRIAL, PLANS } from '@/config/plans';
import {
  START_PLAN_EVENT,
  StartPlanDialog,
  startRequestOf,
  type StartWay,
} from './start-plan-dialog';

/** Billing, where the card and the plan are managed. */
const BILLING_HREF = '/dashboard/settings/billing';

/** The last days of the trial, when the band turns to a warning. */
export const NO_CARD_WARN_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days left until `endsAt`, at least 0; a part day counts as one. */
export function daysLeft(endsAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / DAY_MS));
}

/**
 * The band across the top of the dashboard while the trial runs without a
 * card (00582): days left and its limits, and, for an admin, the hybrid
 * trial's offer (00655): add a card once for 7 more days and larger limits
 * (Unlock), next to Start your plan (StartPlanDialog). Amber in its last
 * days. With a card saved, it says when the plan starts. Extended, it turns
 * green with the days left, the new limits and the charge date, and amber
 * NO_CARD_WARN_DAYS before the charge; the offer is gone then. It doesn't
 * close: the trial's end is what it's for. Other members are told to ask an
 * admin; nothing on the demo brand.
 */
export function NoCardTrialBanner() {
  const t = useTranslations('noCardTrial');
  const locale = intlLocaleOf(useLocale());
  const {
    noCardTrial,
    trialCardSaved,
    trialExtended,
    trialPlan,
    trialEndsAt,
    subscriptionActive,
    promptPlatformIds,
  } = usePlanContext();
  const { canAdmin } = useUserRole();
  const brandsLoaded = useBrandStore((s) => s.loaded);
  const demoSelected = useBrandStore(isDemoSelected);
  const [open, setOpen] = useState(false);
  const [way, setWay] = useState<StartWay | null>(null);
  const [plan, setPlan] = useState<'starter' | 'growth' | null>(null);
  // The days are counted in the browser only: no server/client mismatch.
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock, read once after mount
    setNow(Date.now());
  }, []);

  useEffect(() => {
    if (!noCardTrial || !canAdmin) return;
    const openDialog = (event: Event) => {
      const asked = startRequestOf((event as CustomEvent<unknown>).detail);
      setWay(asked.way);
      setPlan(asked.plan);
      setOpen(true);
    };
    window.addEventListener(START_PLAN_EVENT, openDialog);
    return () => window.removeEventListener(START_PLAN_EVENT, openDialog);
  }, [noCardTrial, canAdmin]);

  if (!noCardTrial || !trialEndsAt || !subscriptionActive || now === null) return null;
  if (!brandsLoaded || demoSelected) return null;

  const days = daysLeft(trialEndsAt, now);
  const date = new Date(trialEndsAt).toLocaleDateString(locale, {
    month: 'long',
    day: 'numeric',
  });
  const openDialog = (next: StartWay) => {
    setWay(next);
    setPlan(null);
    setOpen(true);
  };

  if (trialExtended) {
    const plansOwn = trialPlan === 'growth' ? 'growth' : 'starter';
    const charging = days <= NO_CARD_WARN_DAYS;
    return (
      <>
        <div
          role="status"
          data-slot="no-card-trial-banner"
          data-tone={charging ? 'charge' : 'extended'}
          className={cn(
            'flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm',
            charging
              ? 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30'
              : 'border-green-200 bg-green-50 dark:border-green-900/50 dark:bg-green-950/30',
          )}
        >
          {charging ? (
            <AlertTriangle
              aria-hidden
              className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500"
            />
          ) : (
            <CheckCircle2
              aria-hidden
              className="h-4 w-4 shrink-0 text-green-600 dark:text-green-400"
            />
          )}
          <p
            className={cn(
              'min-w-0 flex-1',
              charging
                ? 'text-amber-900 dark:text-amber-200'
                : 'text-green-900 dark:text-green-200',
            )}
          >
            {charging
              ? t('bannerCharge', { plan: PLANS[plansOwn].name, days, date })
              : t('bannerExtended', {
                  days,
                  prompts: NO_CARD_TRIAL.extension.maxPrompts,
                  platforms: NO_CARD_TRIAL.extension.scrapers[plansOwn].length,
                  plan: PLANS[plansOwn].name,
                  date,
                })}
          </p>
          {canAdmin && (
            <Link
              href={BILLING_HREF}
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              {t('manage')}
            </Link>
          )}
        </div>
        {/* Start your plan, from a limit's window: the extension is used. */}
        {canAdmin && (
          <StartPlanDialog
            open={open}
            onOpenChange={setOpen}
            cardSaved={trialCardSaved}
            trialEndsAt={trialEndsAt}
            trialPlan={trialPlan}
            way="now"
            plan={plan}
          />
        )}
      </>
    );
  }

  const warn = !trialCardSaved && days <= NO_CARD_WARN_DAYS;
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
          {canAdmin ? (
            <>
              {' '}
              <span className="font-medium" data-slot="extend-offer">
                {t('bannerOffer', {
                  days: NO_CARD_TRIAL.extension.days,
                  prompts: NO_CARD_TRIAL.extension.maxPrompts,
                })}
              </span>
            </>
          ) : (
            <> {t('askAdmin')}</>
          )}
        </p>
        {canAdmin && (
          <>
            <Button size="sm" onClick={() => openDialog('extend')}>
              {t('unlock')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => openDialog('now')}>
              {t('startPlan')}
            </Button>
          </>
        )}
      </div>
      {canAdmin && (
        <StartPlanDialog
          open={open}
          onOpenChange={setOpen}
          cardSaved={trialCardSaved}
          extendable
          trialEndsAt={trialEndsAt}
          trialPlan={trialPlan}
          way={way}
          plan={plan}
        />
      )}
    </>
  );
}
