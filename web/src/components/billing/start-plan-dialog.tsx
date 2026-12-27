'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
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
import { NO_CARD_TRIAL, PLANS, firstMonthOfferOn } from '@/config/plans';
import { firstMonthPrice } from '@/lib/billing/plan-purchase';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { cn } from '@/lib/utils';
import { Link } from '@/i18n/navigation';

/**
 * Opens the start-plan dialog from anywhere on the page (a limit's window,
 * say). A CustomEvent may name the way picked first (`detail`: a StartWay),
 * or the way and the plan (a StartPlanRequest).
 */
export const START_PLAN_EVENT = 'aeo:no-card-start-plan';

type StartPlan = 'starter' | 'growth';
type StartInterval = 'month' | 'year';

/**
 * The ways on from the trial (the hybrid trial, 00655): extend it once with
 * a card, start the plan today, or keep the free trial as it is.
 */
export type StartWay = 'extend' | 'now' | 'keep';

/** The way and the plan the dialog opens on: a plan card's Start. */
export interface StartPlanRequest {
  way: StartWay;
  plan?: StartPlan;
}

/** What a START_PLAN_EVENT asks for; the way is null for the dialog's own first. */
export function startRequestOf(detail: unknown): { way: StartWay | null; plan: StartPlan | null } {
  const asked = (typeof detail === 'object' && detail !== null ? detail : { way: detail }) as {
    way?: unknown;
    plan?: unknown;
  };
  return {
    way: asked.way === 'extend' || asked.way === 'now' ? asked.way : null,
    plan: asked.plan === 'starter' || asked.plan === 'growth' ? asked.plan : null,
  };
}

/** The ways the dialog offers: extending only while it's unused. */
export function startWays(extendable: boolean): StartWay[] {
  return extendable ? ['extend', 'now', 'keep'] : ['now'];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When an extended trial would end: the extension's days after `trialEndsAt`. */
export function extendedEnd(trialEndsAt: string): Date {
  return new Date(new Date(trialEndsAt).getTime() + NO_CARD_TRIAL.extension.days * DAY_MS);
}

/** What the plan costs when the extended trial ends: full price, the extension is the offer. */
export function chargeLater(planId: StartPlan, interval: StartInterval): number {
  const { pricing } = PLANS[planId];
  return interval === 'year' ? (pricing?.annual ?? 0) : (pricing?.monthly ?? 0);
}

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
 * A free trial without a card (00582) goes on here (api/stripe/add-card),
 * Starter or Growth, monthly or yearly, one of three ways (the hybrid
 * trial, 00655), extending first while it's unused:
 *
 * - extend: a card in Stripe Checkout, the trial runs 7 more days with
 *   larger limits, $0 today; the plan is charged at its end (once only);
 * - now: the plan starts today, paid, its own limits open; with a card
 *   saved already it's charged with no Checkout;
 * - keep: nothing changes; the dialog closes.
 */
export function StartPlanDialog({
  open,
  onOpenChange,
  cardSaved,
  extendable = false,
  trialEndsAt = null,
  trialPlan = null,
  plan: initialPlan = null,
  way: initialWay,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cardSaved: boolean;
  /** Whether the one-time extension is unused: offered first then. */
  extendable?: boolean;
  /** The trial's end, for the dates the ways name. */
  trialEndsAt?: string | null;
  /** The plan the trial is for: picked first (else Growth). */
  trialPlan?: StartPlan | null;
  /** The plan it was opened on (a plan card's Start); else the trial's. */
  plan?: StartPlan | null;
  /** The way picked first; else extending while it's offered. */
  way?: StartWay | null;
}) {
  const t = useTranslations('noCardTrial');
  const format = useFormatter();
  const [planId, setPlanId] = useState<StartPlan>(trialPlan ?? 'growth');
  const [interval, setInterval] = useState<StartInterval>('month');
  const ways = startWays(extendable);
  const [picked, setPicked] = useState<StartWay | null>(null);
  const way: StartWay =
    picked && ways.includes(picked)
      ? picked
      : initialWay && ways.includes(initialWay)
        ? initialWay
        : ways[0];
  const [busy, setBusy] = useState<StartWay | null>(null);

  // Opened again: the way it was opened for, not the last one picked.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset on open
    if (open) setPicked(null);
    if (open && initialPlan) setPlanId(initialPlan);
  }, [open, initialWay, initialPlan]);

  async function go() {
    if (way === 'keep') {
      onOpenChange(false);
      return;
    }
    setBusy(way);
    try {
      const res = await fetch('/api/stripe/add-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId, interval, start: way }),
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; code?: string };
      if (res.ok && body.url) {
        window.location.href = body.url;
        return;
      }
      toast.error(
        body.code === 'payment_failed'
          ? t('paymentFailed')
          : body.code === 'extension_used'
            ? t('extensionUsed')
            : t('failed'),
      );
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
  const day = (date: Date | string) =>
    format.dateTime(new Date(date), { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const trialEnd = trialEndsAt ? day(trialEndsAt) : null;
  const newEnd = trialEndsAt ? day(extendedEnd(trialEndsAt)) : null;
  const offer = interval === 'month' && firstMonthOfferOn();

  const wayText: Record<StartWay, { title: string; body: string; price: string }> = {
    extend: {
      title: t('extendTitle', { total: TRIAL_DAYS + NO_CARD_TRIAL.extension.days }),
      body: t('extendBody', {
        days: NO_CARD_TRIAL.extension.days,
        prompts: NO_CARD_TRIAL.extension.maxPrompts,
        platforms: NO_CARD_TRIAL.extension.scrapers[planId].length,
        price: dollars(chargeLater(planId, interval)),
        date: newEnd ?? '',
      }),
      price: t('extendPrice'),
    },
    now: {
      title: t('nowTitle', { plan: planName }),
      body: offer ? t('nowBodyOffer') : t('nowBody'),
      price: `$${amount}`,
    },
    keep: {
      title: t('keepTitle'),
      body: t(cardSaved ? 'keepBodySaved' : 'keepBody', {
        prompts: NO_CARD_TRIAL.maxPrompts,
        date: trialEnd ?? '',
      }),
      price: t('keepPrice'),
    },
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{extendable ? t('dialogTitleKeep') : t('dialogTitle')}</DialogTitle>
          <DialogDescription>
            {extendable ? t('dialogBodyKeep') : t('dialogBody')}
          </DialogDescription>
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

        {ways.length > 1 ? (
          <div role="radiogroup" aria-label={t('waysLabel')} className="flex flex-col gap-2">
            {ways.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={way === id}
                data-way={id}
                onClick={() => setPicked(id)}
                className={cn(
                  'flex items-start gap-3 rounded-lg border bg-card p-3 text-start text-sm transition-colors',
                  way === id ? 'border-primary ring-1 ring-primary' : 'hover:bg-muted/50',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {wayText[id].title}
                    {id === 'extend' && (
                      <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 dark:bg-green-950/40 dark:text-green-400">
                        {t('extendOnce')}
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-muted-foreground">{wayText[id].body}</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{wayText[id].price}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {offer
              ? t('todayOffer', { amount, full: PLANS[planId].pricing?.monthly ?? 0 })
              : t('today', { amount })}
          </p>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <Button onClick={() => void go()} disabled={busy !== null} data-start-way={way}>
            {busy
              ? t('working')
              : way === 'extend'
                ? t('addCard')
                : way === 'keep'
                  ? t('keepTrial')
                  : t('startNow', { plan: planName, amount })}
          </Button>
          {way === 'extend' && newEnd && (
            <p className="text-center text-xs text-muted-foreground">
              {t('extendNote', { date: newEnd })}
            </p>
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
