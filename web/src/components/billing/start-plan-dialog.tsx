'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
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
 * limits, and Starter starts on it at the trial's end. With a card saved
 * already, starting is charged on it with no Checkout.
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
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
                <span className="block text-muted-foreground">
                  {t('planLimits', {
                    prompts: limits.maxPrompts,
                    platforms: limits.maxPlatforms,
                  })}
                </span>
              </button>
            );
          })}
        </div>

        <div role="radiogroup" aria-label={t('intervalLabel')} className="flex gap-2">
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
              {busy === 'later' ? t('working') : t('saveCard')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
