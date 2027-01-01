'use client';

import { useTranslations } from 'next-intl';
import { Check, Mail } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { usePlanContext } from '@/components/providers/plan-provider';
import { usePlanFeatures } from '@/components/settings/plan-features';
import { Link } from '@/i18n/navigation';
import { CONTACT_SALES_URL, NO_CARD_TRIAL, PLANS } from '@/config/plans';
import { track } from '@/lib/analytics';
import { useUpgradeWallShown } from '@/lib/friction-events';
import { formatDate } from '@/lib/format';
import { MONTHLY_PROMPTS, plansFrom, type WritingUsage } from '@/lib/prompts/writing-limits';
import { cn } from '@/lib/utils';
import { OfferDialog } from './offer-dialog';
import { START_PLAN_EVENT, type StartPlanRequest } from './start-plan-dialog';

const PLAN_IDS = ['starter', 'growth'] as const;
const CUSTOM_LINES = ['prompts', 'platforms', 'access', 'export', 'agencies'] as const;

/**
 * The plans at the trial's prompt limit (owner, 2026-12-27): opened by the
 * "+" past it, never before. Starter and Growth with what each gives, as
 * Billing's cards list it, and sales for enterprises and agencies; under
 * them the trial's one-time extension while it's unused, and keeping the
 * trial as it is. Start opens the start-plan window on that plan, which says
 * what is paid today. For an admin in a trial without a card.
 *
 * With `writing`, the plans at the month's allowance of prompts AI writes
 * (owner, 2026-12-28) instead, for an admin on any plan: the workspace's own
 * plan and larger ones, each with its allowance first. A paid plan changes on
 * Billing.
 */
export function TrialPlansDialog({
  open,
  onOpenChange,
  max = 0,
  writing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The prompts the trial tracks: all of them picked. */
  max?: number;
  /** The month's allowance of prompts AI writes, when that is what ran out. */
  writing?: WritingUsage;
}) {
  const t = useTranslations('noCardTrial.plans');
  const tTrial = useTranslations('noCardTrial');
  const tCards = useTranslations('settings.planCards');
  const tPlans = useTranslations('readOnly.plans');
  const tWriting = useTranslations('prompts.suggestions.writing');
  const tFailure = useTranslations('apiFailure');
  const { trialExtended, noCardTrial, trialEndsAt, planId, offer } = usePlanContext();
  // Billing's own: the plan paid for is not offered again.
  const paidPlan = writing && !noCardTrial && !trialEndsAt ? planId : null;
  const planIds = paidPlan ? plansFrom(paidPlan) : PLAN_IDS;
  const features = usePlanFeatures();
  useUpgradeWallShown(
    open
      ? {
          reason: 'plan_limit',
          feature: writing ? 'prompt_writing' : 'max_prompts',
          source: 'trial_plans',
        }
      : null,
  );

  const start = (request: StartPlanRequest, choice: string) => {
    track('trial_plans_choice', { choice });
    onOpenChange(false);
    window.dispatchEvent(new CustomEvent(START_PLAN_EVENT, { detail: request }));
  };

  // An account staff offer its own plans sees those and no other.
  if (offer) return <OfferDialog open={open} onOpenChange={onOpenChange} offer={offer} />;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="trial-plans"
        className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto p-5 sm:max-w-[min(60rem,calc(100%-2rem))] sm:p-6"
      >
        <DialogHeader>
          <DialogTitle className="pe-8 text-xl leading-snug font-bold">
            {writing ? tWriting('planTitle', { limit: writing.limit }) : t('title', { max })}
          </DialogTitle>
          <DialogDescription>
            {writing ? tWriting('planBody', { date: formatDate(writing.resetsAt) }) : t('body')}
          </DialogDescription>
        </DialogHeader>

        <div
          className={cn(
            'grid gap-3',
            planIds.length === 2 && 'md:grid-cols-3',
            planIds.length === 1 && 'md:grid-cols-2',
          )}
        >
          {planIds.map((id) => {
            const growth = id === 'growth';
            return (
              <section
                key={id}
                data-plan={id}
                className={cn(
                  'flex flex-col gap-3 rounded-xl border p-4',
                  growth && 'border-foreground',
                )}
              >
                <h3 className="flex items-center justify-between gap-2 font-semibold">
                  {PLANS[id].name}
                  {growth && <Badge variant="secondary">{tCards('mostPopular')}</Badge>}
                </h3>
                <p className="text-2xl font-bold tabular-nums">
                  {tTrial.rich('planPrice', {
                    price: String(PLANS[id].pricing?.monthly ?? 0),
                    interval: 'month',
                    unit: (chunks) => (
                      <span className="text-sm font-normal text-muted-foreground">{chunks}</span>
                    ),
                  })}
                </p>
                <Lines
                  lines={[
                    ...(writing ? [tWriting('planLine', { count: MONTHLY_PROMPTS[id] })] : []),
                    ...features(id).map((f) => f.text),
                  ]}
                />
                {paidPlan === id ? (
                  <Button className="mt-auto w-full" variant="outline" disabled>
                    {tWriting('current')}
                  </Button>
                ) : writing && !noCardTrial ? (
                  <Link
                    href="/dashboard/settings/billing"
                    onClick={() => track('trial_plans_choice', { choice: id })}
                    className={cn(
                      buttonVariants({ variant: growth ? 'default' : 'outline' }),
                      'mt-auto w-full',
                    )}
                  >
                    {tFailure('upgrade')}
                  </Link>
                ) : (
                  <Button
                    className="mt-auto w-full"
                    variant={growth ? 'default' : 'outline'}
                    onClick={() => start({ way: 'now', plan: id }, id)}
                  >
                    {t('start', { plan: PLANS[id].name })}
                  </Button>
                )}
              </section>
            );
          })}
          <section data-plan="custom" className="flex flex-col gap-3 rounded-xl border p-4">
            <h3 className="font-semibold">{t('custom.name')}</h3>
            <p className="flex min-h-8 items-center text-lg font-semibold">{t('custom.price')}</p>
            <Lines
              lines={[
                ...(writing ? [tWriting('customLine')] : []),
                ...CUSTOM_LINES.map((line) => t(`custom.lines.${line}`)),
              ]}
            />
            <a
              href={CONTACT_SALES_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => track('trial_plans_choice', { choice: 'contact' })}
              className={cn(buttonVariants({ variant: 'outline' }), 'mt-auto w-full')}
            >
              <Mail aria-hidden />
              {tPlans('contactUs')}
            </a>
          </section>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted/60 px-4 py-3 text-sm">
          {/* Extending the trial writes no more prompts. */}
          {!trialExtended && !writing && (
            <>
              <p className="min-w-56 flex-1">
                <span className="font-semibold">{t('notReady')}</span>{' '}
                {tTrial('bannerOffer', {
                  days: NO_CARD_TRIAL.extension.days,
                  prompts: NO_CARD_TRIAL.extension.maxPrompts,
                })}
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => start({ way: 'extend' }, 'extend')}
              >
                {tTrial('addCard')}
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="ms-auto"
            onClick={() => {
              track('trial_plans_choice', { choice: 'keep' });
              onOpenChange(false);
            }}
          >
            {writing ? tWriting('notNow') : t('keep', { max })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="space-y-1.5 text-sm text-muted-foreground">
      {lines.map((line) => (
        <li key={line} className="flex items-start gap-1.5">
          <Check
            className="mt-0.5 size-3.5 shrink-0 text-green-600 dark:text-green-400"
            aria-hidden
          />
          {line}
        </li>
      ))}
    </ul>
  );
}
