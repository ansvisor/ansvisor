'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PLANS, firstMonthOfferOn } from '@/config/plans';
import { firstMonthPrice } from '@/lib/billing/plan-purchase';
import { cn } from '@/lib/utils';
import { Link } from '@/i18n/navigation';

/** Opens the start-plan dialog from anywhere on the page (a limit's window, say). */
export const START_PLAN_EVENT = 'aeo:no-card-start-plan';

type StartPlan = 'starter' | 'growth';
type StartInterval = 'month' | 'year';

/** What today's payment is: the first month at half price while the offer is on. */
export function chargeToday(planId: StartPlan, interval: StartInterval): number {
  const { pricing } = PLANS[planId];
  const full = interval === 'year' ? (pricing?.annual ?? 0) : (pricing?.monthly ?? 0);
  return interval === 'month' && firstMonthOfferOn() ? firstMonthPrice(full) : full;
}

/** Billing's Plans tab, where every plan's details are. */
const PLAN_DETAILS_HREF = '/dashboard/settings/billing?view=plans';

/** How much a year saves on twelve months, in whole percent; 0 without both prices. */
export function yearlySavingPercent(planId: StartPlan): number {
  const { pricing } = PLANS[planId];
  if (!pricing?.monthly || !pricing.annual) return 0;
  return Math.max(0, Math.round((1 - pricing.annual / (pricing.monthly * 12)) * 100));
}

/** Dollars after the messages' "$": whole dollars bare, anything else to the cent. */
export function dollars(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

/**
 * A free trial without a card (00582) starts its plan here
 * (api/stripe/add-card): Starter or Growth, monthly or yearly, paid today, and
 * the plan's own limits open. Or the card is just saved, the trial keeps its
 * limits, and the plan and period picked start on it at the trial's end. With
 * a card saved already, starting is charged on it with no Checkout.
 */
export function StartPlanDialog({
  open,
  onOpenChange,
  cardSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cardSaved: boolean;
}) {
  const t = useTranslations('noCardTrial');
  const [planId, setPlanId] = useState<StartPlan>('starter');
  const [interval, setInterval] = useState<StartInterval>('month');
  const [busy, setBusy] = useState<'now' | 'later' | null>(null);

  async function go(start: 'now' | 'later') {
    setBusy(start);
    try {
      const res = await fetch('/api/stripe/add-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId, interval, start }),
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; code?: string };
      if (res.ok && body.url) {
        window.location.href = body.url;
        return;
      }
      toast.error(body.code === 'payment_failed' ? t('paymentFailed') : t('failed'));
    } catch {
      toast.error(t('failed'));
    }
    setBusy(null);
  }

  const plans: StartPlan[] = ['starter', 'growth'];
  const intervals: StartInterval[] = ['month', 'year'];
  const amount = dollars(chargeToday(planId, interval));
  const planName = PLANS[planId].name;
  const saving = yearlySavingPercent(planId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('dialogTitle')}</DialogTitle>
          <DialogDescription>{t('dialogBody')}</DialogDescription>
        </DialogHeader>

        <div role="radiogroup" aria-label={t('planLabel')} className="grid grid-cols-2 gap-2">
          {plans.map((id) => {
            const limits = PLANS[id].limits;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={planId === id}
                onClick={() => setPlanId(id)}
                className={cn(
                  'rounded-lg border bg-card p-3 text-start text-sm transition-colors',
                  planId === id ? 'border-primary ring-1 ring-primary' : 'hover:bg-muted/50',
                )}
              >
                <span className="block font-medium">{PLANS[id].name}</span>
                <span className="mt-1 block text-lg font-semibold tabular-nums" data-plan-price>
                  {t.rich('planPrice', {
                    price: dollars(
                      (interval === 'year'
                        ? PLANS[id].pricing?.annual
                        : PLANS[id].pricing?.monthly) ?? 0,
                    ),
                    interval,
                    unit: (chunks) => (
                      <span className="text-xs font-normal text-muted-foreground">{chunks}</span>
                    ),
                  })}
                </span>
                {/* The three limits people compare plans by. */}
                <span className="mt-2 block space-y-0.5 text-muted-foreground">
                  {[
                    t('planPrompts', { count: limits.maxPrompts }),
                    t('planPlatforms', { count: limits.maxPlatforms }),
                    t('planBrands', { count: limits.maxBrands }),
                  ].map((line) => (
                    <span key={line} className="flex items-center gap-1.5">
                      <Check
                        className="size-3.5 shrink-0 text-green-600 dark:text-green-400"
                        aria-hidden
                      />
                      {line}
                    </span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        <div role="radiogroup" aria-label={t('intervalLabel')} className="flex items-center gap-2">
          {intervals.map((id) => (
            <Button
              key={id}
              type="button"
              role="radio"
              aria-checked={interval === id}
              size="sm"
              variant={interval === id ? 'secondary' : 'outline'}
              onClick={() => setInterval(id)}
            >
              {id === 'month' ? t('monthly') : t('yearly')}
            </Button>
          ))}
          {saving > 0 && (
            <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 dark:bg-green-950/40 dark:text-green-400">
              {t('yearlySave', { percent: saving })}
            </span>
          )}
        </div>

        <p className="text-sm text-muted-foreground">
          {interval === 'month' && firstMonthOfferOn()
            ? t('todayOffer', { amount, full: PLANS[planId].pricing?.monthly ?? 0 })
            : t('today', { amount })}
        </p>

        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <Button onClick={() => void go('now')} disabled={busy !== null}>
            {busy === 'now' ? t('working') : t('startNow', { plan: planName, amount })}
          </Button>
          {!cardSaved && (
            <Button variant="ghost" onClick={() => void go('later')} disabled={busy !== null}>
              {busy === 'later' ? t('working') : t('saveCard', { plan: planName })}
            </Button>
          )}
          {/* Every plan's details, on Billing's Plans tab; closes the dialog, so
              opened on that page it shows the plans under it. */}
          <Link
            href={PLAN_DETAILS_HREF}
            onClick={() => onOpenChange(false)}
            data-plan-details
            className="inline-flex items-center justify-center gap-1 self-center text-sm font-medium underline-offset-4 hover:underline"
          >
            {t('planDetails')}
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
