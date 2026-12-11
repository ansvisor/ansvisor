'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { ArrowRight, Check, Info } from 'lucide-react';
import { getAIProviderDisplayName, resolveAIProvider } from '@/components/ai-provider-avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { NO_CARD_TRIAL, PLANS } from '@/config/plans';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { SETUP_BILLING_HREF } from '@/lib/onboarding/setup-after-purchase';
import { cn } from '@/lib/utils';

const subLine =
  'inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none';

const pill =
  'inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900';

/** The AI platforms a free trial without a card tracks, by name. */
function trialPlatformNames(plan: 'starter' | 'growth'): string[] {
  const ids =
    plan === 'growth' ? NO_CARD_TRIAL.growthScrapers : (PLANS.starter.limits.allowedScrapers ?? []);
  return ids.map((id) => getAIProviderDisplayName(resolveAIProvider(id, id)));
}

/**
 * The card's top right during setup after purchase: the plan it sets up on.
 * A free trial says so. One without a card opens its limits from the pill
 * itself, with an (i) in it, and no line under it (owner, 12 Dec 2026). The
 * admin's way to Billing first ("Manage your plan") sits under the pill, or in
 * the limits.
 */
export function OnboardingPlanBadge({
  trial,
  trialLimited,
  trialPlan,
  planName,
  onManagePlan,
}: {
  /** The plan is a free trial. */
  trial: boolean;
  /** A free trial without a card: NO_CARD_TRIAL's limits. */
  trialLimited: boolean;
  /** The plan a trial without a card was started from. */
  trialPlan: 'starter' | 'growth';
  /** The plan's name, for a plan that isn't a trial. */
  planName: string | null;
  /** Billing first, for the admin; null for anyone who can't change the plan. */
  onManagePlan: (() => void) | null;
}) {
  const t = useTranslations('onboarding.badge');
  const tOnboarding = useTranslations('onboarding');
  const tPlan = useTranslations('noCardTrial');
  const format = useFormatter();
  const label = trial
    ? t('trial', { days: TRIAL_DAYS })
    : planName
      ? t('plan', { plan: planName })
      : null;
  if (!label) return null;

  const manage = onManagePlan && (
    <a
      href={SETUP_BILLING_HREF}
      data-slot="manage-plan"
      onClick={(e) => {
        e.preventDefault();
        onManagePlan();
      }}
      className={subLine}
    >
      {tOnboarding('managePlan')}
      <ArrowRight className="size-3" aria-hidden />
    </a>
  );

  const dot = <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />;

  return (
    <div data-slot="plan-badge" className="flex flex-col items-end gap-1">
      {trialLimited ? (
        <Popover>
          <PopoverTrigger
            data-slot="trial-limits"
            aria-label={t('trialAria', { days: TRIAL_DAYS })}
            className={cn(
              pill,
              'cursor-pointer transition-colors hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none dark:hover:bg-amber-900/40 dark:focus-visible:ring-ring/50',
            )}
          >
            {dot}
            {label}
            <Info className="size-3.5" aria-hidden />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-2 text-sm">
            <p className="font-medium">{t('limitsTitle')}</p>
            <ul className="space-y-1 text-muted-foreground">
              {[
                tPlan('planPrompts', { count: NO_CARD_TRIAL.maxPrompts }),
                tPlan('planBrands', { count: NO_CARD_TRIAL.maxBrands }),
                format.list(trialPlatformNames(trialPlan), { type: 'conjunction' }),
              ].map((line) => (
                <li key={line} className="flex items-start gap-1.5">
                  <Check
                    className="mt-0.5 size-3.5 shrink-0 text-green-600 dark:text-green-400"
                    aria-hidden
                  />
                  {line}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">{t('fullLimits')}</p>
            {manage}
          </PopoverContent>
        </Popover>
      ) : (
        <>
          <span className={pill}>
            {dot}
            {label}
          </span>
          {manage}
        </>
      )}
    </div>
  );
}
