'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronDown, CircleAlert, CirclePlay, Loader2, Lock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePlanFeatures } from '@/components/settings/plan-features';
import { ExpandableMark } from '@/components/settings/plan-feature-mark';
import {
  FIRST_MONTH_OFFER,
  PLANS,
  SUBSCRIBABLE_PLANS,
  firstMonthOfferOn,
  type PlanId,
} from '@/config/plans';
import {
  FIRST_MONTH_CODE,
  annualSaving,
  choiceCaption,
  choiceMode,
  choicePeriod,
  dueToday,
  periodPrice,
  startChoices,
  type BillingInterval,
  type CheckoutMode,
  type StartChoice,
} from '@/lib/billing/plan-purchase';
import { discountedPrice, type PromoOffer } from '@/lib/billing/promo-code';
import { TRIAL_DAYS, trialEndDate } from '@/lib/billing/trial';
import { formatMonthDay, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * How a plan starts, the same on the plan dialog (ChoosePlanDialog), on
 * Settings › Billing while no plan is active, and on onboarding's plan step:
 * one choice above the cards, then on each card what is due today and one
 * button to Stripe Checkout, with a card either way.
 *
 * The choices (startChoices): a workspace that never had a plan picks the
 * free trial (its first paid month 50% off, the first-month offer) or a year
 * up front; once the trial is used, Monthly (with the offer for a customer
 * who never paid) or a year. Buying now gives the full plan from day one.
 */

/** Dollars as the cards show them: whole dollars bare, anything else to the cent. */
export function money(value: number): string {
  return `$${
    Number.isInteger(value)
      ? formatNumber(value)
      : value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }`;
}

/** What a code takes off, for its texts: "50%" or "$10". */
function discountOf(offer: PromoOffer): string {
  return offer.percentOff != null ? `${offer.percentOff}%` : money(offer.amountOff ?? 0);
}

/** The values every promo text reads. */
export function offerValues(offer: PromoOffer) {
  return {
    code: offer.code,
    discount: discountOf(offer),
    duration: offer.duration,
    months: offer.durationInMonths ?? 1,
  };
}

/**
 * A promotion code as Stripe has it now (POST /api/stripe/promo-code): what
 * it takes off, 'invalid' when it can't be redeemed, 'failed' when it
 * couldn't be checked.
 */
export async function checkPromoCode(code: string): Promise<PromoOffer | 'invalid' | 'failed'> {
  try {
    const res = await fetch('/api/stripe/promo-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) return 'failed';
    if (!data.valid) return 'invalid';
    return {
      code: data.code,
      percentOff: data.percentOff ?? null,
      amountOff: data.amountOff ?? null,
      duration: data.duration,
      durationInMonths: data.durationInMonths ?? null,
    };
  } catch {
    return 'failed';
  }
}

/** The first-month offer as configured (FIRST_MONTH_OFFER), as the pages show it. */
export const CONFIGURED_FIRST_MONTH_OFFER: PromoOffer = {
  code: FIRST_MONTH_CODE,
  percentOff: FIRST_MONTH_OFFER.percentOff,
  amountOff: null,
  duration: 'once',
  durationInMonths: null,
};

/**
 * How the caller's organization can start a plan, from GET
 * /api/stripe/trial: the free trial, and whether the first-month offer goes
 * with it (or with Monthly once the trial was used). 'failed' when it
 * couldn't be read.
 */
export async function fetchStartOffer(): Promise<
  { trialAvailable: boolean; trialDays: number; firstMonthOffer: boolean } | 'failed'
> {
  try {
    const res = await fetch('/api/stripe/trial');
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || typeof data.trialAvailable !== 'boolean') return 'failed';
    return {
      trialAvailable: data.trialAvailable,
      trialDays: typeof data.trialDays === 'number' ? data.trialDays : TRIAL_DAYS,
      firstMonthOffer: data.firstMonthOffer === true,
    };
  } catch {
    return 'failed';
  }
}

/**
 * The code a page's plan prices are shown with, and a way to change it.
 *
 * The first-month offer goes where the server says it does (GET
 * /api/stripe/trial, asked once `check` holds): a new workspace's trial, a
 * used trial never paid for, never a customer who paid before, and nowhere
 * while the offer is off (`applies` false) or its coupon couldn't be made
 * sure of. Until the server answers, `assumed` says whether the configured
 * offer shows meanwhile (a workspace that never had a plan, so no price
 * jumps from $49 to $24.50); an answer that can't be read takes it away: no
 * promise without the discount.
 *
 * `offer` is what the prices use: a code typed (`setOffer`), or the
 * automatic offer; `reset` goes back to the automatic one. `automatic`
 * says the shown offer is the automatic first-month offer, not a code typed.
 */
export function useFirstMonthOffer({
  applies,
  check = applies,
  assumed = true,
}: {
  applies: boolean;
  check?: boolean;
  assumed?: boolean;
}) {
  // Undefined until the server answered.
  const [server, setServer] = useState<boolean | undefined>(undefined);
  // A code typed or taken off; undefined while the automatic offer stands.
  const [override, setOverride] = useState<PromoOffer | null | undefined>(undefined);
  const tried = useRef(false);
  useEffect(() => {
    if (!applies || !check || tried.current) return;
    tried.current = true;
    void fetchStartOffer().then((found) => setServer(found !== 'failed' && found.firstMonthOffer));
  }, [applies, check]);
  const eligible = applies && (server ?? assumed);
  const automaticOffer = eligible ? CONFIGURED_FIRST_MONTH_OFFER : null;
  const offer = override !== undefined ? override : automaticOffer;
  const setOffer = useCallback((next: PromoOffer | null) => setOverride(next), []);
  const reset = useCallback(() => setOverride(undefined), []);
  return {
    offer,
    setOffer,
    reset,
    /** The first-month offer applies to this organization (as far as known). */
    eligible,
    automatic: override === undefined && automaticOffer != null,
  };
}

/** Whether a code is the first-month offer's own (shown with its Limited offer badge). */
export function isFirstMonthOffer(offer: PromoOffer | null | undefined): offer is PromoOffer {
  return Boolean(offer && firstMonthOfferOn() && offer.code.toUpperCase() === FIRST_MONTH_CODE);
}

/**
 * The start selector's choice: the first of startChoices at first (the free
 * trial where it is offered, Monthly otherwise). A choice no longer offered
 * (a trial found used, or Monthly once the trial shows) falls back to the
 * first.
 */
export function useStartChoice(trialOffered: boolean) {
  const [picked, setPicked] = useState<StartChoice | null>(null);
  const choices = startChoices(trialOffered);
  const choice: StartChoice = picked && choices.includes(picked) ? picked : choices[0];
  return [choice, setPicked] as const;
}

/** How long Checkout may take to open before the button gives up and says so. */
const CHECKOUT_TIMEOUT_MS = 30_000;

/**
 * Opens Stripe Checkout for a new subscription: a plan, in `period`, bought
 * now (with `promotionCode`, if any) or as the free trial. A canceled
 * Checkout comes back to Billing, or, without `returnTo`, to onboarding's
 * plan step. A code Stripe turned down since it was applied goes to
 * `onCodeRefused`, so the page can say so by its field; a trial found used
 * goes to `onTrialUsed`. Any failure, or no answer in time, ends the wait:
 * `failed` says why, by the plan's button. `checkout` is the plan whose
 * Checkout is opening, and how it starts. `start` may be handed the
 * organization when it was made just now (onboarding's choice), before the
 * page has it.
 */
export function useStartCheckout({
  organizationId,
  period,
  returnTo = 'billing',
  onCodeRefused,
  onTrialUsed,
}: {
  organizationId: string | null;
  period: BillingInterval;
  returnTo?: 'billing' | null;
  onCodeRefused?: (code: string) => void;
  onTrialUsed?: () => void;
}) {
  const tSettings = useTranslations('settings');
  const tOffer = useTranslations('planOffer');
  const [checkout, setCheckout] = useState<{ planId: PlanId; mode: CheckoutMode } | null>(null);
  const [failed, setFailed] = useState<{ planId: PlanId; message: string } | null>(null);

  async function start(
    planId: PlanId,
    mode: CheckoutMode,
    promotionCode?: string,
    forOrganization: string | null = organizationId,
  ) {
    if (!forOrganization || checkout) return;
    setCheckout({ planId, mode });
    setFailed(null);
    // Why it didn't open, in words for the person buying: a refusal the
    // route named (a trial used, a subscription there already), or that it
    // couldn't open at all (Stripe down or not set up, no answer in time).
    let message = tSettings('checkoutFailed');
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId,
          organizationId: forOrganization,
          interval: period,
          ...(returnTo ? { returnTo } : {}),
          mode,
          ...(promotionCode ? { promotionCode } : {}),
        }),
        signal:
          typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(CHECKOUT_TIMEOUT_MS)
            : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        window.location.href = data.url;
        // No reset: the page is leaving for Stripe.
        return;
      }
      if (data.code === 'invalid_promo_code' && promotionCode && onCodeRefused) {
        onCodeRefused(promotionCode);
        setCheckout(null);
        return;
      }
      if (data.code === 'trial_unavailable') {
        onTrialUsed?.();
        message = tOffer('trialUsed');
      } else if (res.status < 500 && data.code && data.error) {
        message = data.error;
      }
    } catch {
      // Offline, or no answer in time: the plain message.
    }
    setFailed({ planId, message });
    setCheckout(null);
  }

  return { checkout, failed, start };
}

/**
 * The one choice above the plan cards (startChoices): the free trial and a
 * year for a workspace that may have the trial, Monthly and a year once it's
 * used. Each is a two-line button, its name with a small line under it: what
 * the first-month offer does (`firstMonthOffer`), or the year's saving. The
 * cards' prices and buttons follow it. With `demo` (onboarding's plan step),
 * the demo brand comes after a thin line, as one more way in; while it is
 * chosen, none of the others is. The same control on onboarding, the plan
 * dialog and Billing.
 */
export function StartChoicePicker({
  choice,
  onChange,
  trialOffered,
  firstMonthOffer,
  centered = false,
  demo,
}: {
  choice: StartChoice;
  onChange: (choice: StartChoice) => void;
  trialOffered: boolean;
  /** The first-month offer goes with the trial or with Monthly. */
  firstMonthOffer: boolean;
  /** Centered in its row (onboarding), not at its start. */
  centered?: boolean;
  /** The demo brand as a choice of its own, and whether it is the one chosen. */
  demo?: { chosen: boolean; onChoose: () => void };
}) {
  const tSettings = useTranslations('settings');
  const tOffer = useTranslations('planOffer');
  const saving = Math.max(0, ...SUBSCRIBABLE_PLANS.map((id) => annualSaving(id) ?? 0));
  const choices = startChoices(trialOffered);
  const chosen = (value: StartChoice) => !demo?.chosen && choice === value;
  const choiceClass = (selected: boolean) =>
    cn(
      'inline-flex min-w-[7.5rem] flex-col items-center justify-center gap-px rounded-md px-4 py-1.5 text-sm leading-tight font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 @max-lg:min-w-0 @max-lg:px-2',
      // The chosen one filled, as the site's other toggles (date range,
      // market): dark on light, light on dark.
      selected
        ? 'bg-primary text-primary-foreground shadow-sm'
        : 'text-muted-foreground hover:text-foreground',
    );
  // The small line under a name: emerald, or on the chosen one's fill its own colour, softened.
  const captionClass = (selected: boolean, tone: 'offer' | 'muted' = 'offer') =>
    cn(
      // At least a line tall, empty or not: every button is as tall.
      'min-h-[1lh] text-[11px] leading-tight font-medium text-balance',
      selected
        ? 'text-primary-foreground/80'
        : tone === 'offer'
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-muted-foreground',
    );
  const caption = (value: StartChoice): string | null => {
    switch (choiceCaption(value, firstMonthOffer)) {
      case 'trialOffer':
        return tOffer('choice.trialCaption', { percent: FIRST_MONTH_OFFER.percentOff });
      case 'trial':
        return tOffer('choice.trialCaptionPlain');
      case 'monthOffer':
        return tOffer('choice.monthCaption', { percent: FIRST_MONTH_OFFER.percentOff });
      case 'year':
        return saving > 0 ? tSettings('savePercent', { percent: saving }) : null;
      default:
        return null;
    }
  };

  // In a narrow space (Billing beside the settings menu, a phone) the two
  // choices share one row, half each; the demo, if offered, takes a row of
  // its own under them.
  return (
    <div className={cn('@container min-w-0 flex-1', centered && 'text-center')}>
      <div
        role="group"
        aria-label={tOffer('choice.label')}
        data-slot="start-choice"
        className="inline-flex items-stretch gap-0.5 rounded-lg border bg-muted/40 p-0.5 @max-lg:grid @max-lg:w-full @max-lg:grid-cols-2"
      >
        {choices.map((value) => {
          const line = caption(value);
          return (
            <button
              key={value}
              type="button"
              data-choice={value}
              aria-pressed={chosen(value)}
              onClick={() => onChange(value)}
              className={choiceClass(chosen(value))}
            >
              <span>
                {value === 'trial'
                  ? tOffer('choice.trial', { days: TRIAL_DAYS })
                  : value === 'month'
                    ? tOffer('choice.month')
                    : tOffer('choice.year')}
              </span>
              {/* Monthly with no offer keeps the line's room: every button is as tall. */}
              <span data-slot="choice-caption" className={captionClass(chosen(value))}>
                {line}
              </span>
            </button>
          );
        })}
        {demo && (
          <>
            <span
              aria-hidden
              data-slot="start-choice-divider"
              className="mx-1 my-2 w-px bg-border @max-lg:col-span-full @max-lg:mx-1.5 @max-lg:my-0.5 @max-lg:h-px @max-lg:w-auto"
            />
            <button
              type="button"
              data-choice="demo"
              aria-pressed={demo.chosen}
              onClick={demo.onChoose}
              className={cn(
                choiceClass(demo.chosen),
                // Not chosen, it reads as plainly as a plan's name: a way in, not a setting.
                !demo.chosen && 'text-foreground',
                '@max-lg:col-span-full',
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                <CirclePlay className="size-3.5 shrink-0" aria-hidden />
                {tOffer('choice.demo')}
              </span>
              <span data-slot="choice-caption" className={captionClass(demo.chosen, 'muted')}>
                {tOffer('choice.demoCaption')}
              </span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** The Limited offer badge: neutral grey, beside the offer's emerald words. */
function LimitedOfferBadge() {
  const tOffer = useTranslations('planOffer');
  return (
    <Badge
      data-slot="limited-offer"
      variant="outline"
      className="h-5 border-border bg-muted px-1.5 text-[10px] text-muted-foreground"
    >
      {tOffer('limitedOffer')}
    </Badge>
  );
}

/**
 * A plan's price on its card: a year up front against twelve months; with a
 * code on a monthly plan (`discounted`), the first month's price, marked
 * Limited offer for the first-month offer's code; for the free trial with the
 * first-month offer (`trialOffer`), the offer's line over the monthly price;
 * otherwise its monthly price.
 */
export function PlanPrice({
  planId,
  period,
  discounted,
  trialOffer = null,
}: {
  planId: PlanId;
  period: BillingInterval;
  /** The code that lowers this period's price: a monthly plan, for an admin. */
  discounted: PromoOffer | null;
  /** The first-month offer the free trial carries into its first paid month. */
  trialOffer?: PromoOffer | null;
}) {
  const tSettings = useTranslations('settings');
  const tPlans = useTranslations('readOnly.plans');
  const tOffer = useTranslations('planOffer');
  const monthly = periodPrice(planId, 'month');
  const price = periodPrice(planId, period);
  const firstPrice = discounted && monthly != null ? discountedPrice(monthly, discounted) : null;
  // Room above and below, so the offer doesn't crowd the plan's name or its price.
  const offerLineClass =
    'mt-2 mb-2.5 inline-flex w-full flex-wrap items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400';

  return (
    // Tall enough for the offer's line with its room around it, so a choice never moves the button.
    <div
      data-slot="plan-price"
      className="flex flex-wrap content-end items-baseline gap-x-1.5 lg:min-h-[5.625rem]"
    >
      {period === 'year' && price != null && monthly != null ? (
        <>
          <span className="text-sm text-muted-foreground line-through">
            <span className="sr-only">{tSettings('regularPrice')} </span>
            {money(monthly * 12)}
          </span>
          <span className="text-3xl font-bold tracking-tight">{money(price)}</span>
          <span className="text-sm text-muted-foreground">/{tSettings('year')}</span>
          <span className="w-full text-xs text-muted-foreground">
            {tPlans('perMonthBilledYearly', {
              price: money(Math.round((price / 12) * 100) / 100),
            })}
          </span>
        </>
      ) : trialOffer && monthly != null ? (
        <>
          <span data-slot="offer-line" className={offerLineClass}>
            <LimitedOfferBadge />
            {tOffer('trialDeal', offerValues(trialOffer))}
          </span>
          <span className="text-3xl font-bold tracking-tight">{money(monthly)}</span>
          <span className="text-sm text-muted-foreground">/{tSettings('month')}</span>
        </>
      ) : discounted && firstPrice != null && monthly != null ? (
        <>
          <span data-slot="offer-line" className={offerLineClass}>
            {isFirstMonthOffer(discounted) ? (
              <LimitedOfferBadge />
            ) : (
              <Check className="size-3" aria-hidden />
            )}
            {tPlans('promo.deal', offerValues(discounted))}
          </span>
          <span className="text-sm text-muted-foreground line-through">
            <span className="sr-only">{tSettings('regularPrice')} </span>
            {money(monthly)}
          </span>
          <span className="text-3xl font-bold tracking-tight">{money(firstPrice)}</span>
          <span className="text-sm text-muted-foreground">
            {tPlans('promo.per', offerValues(discounted))}
          </span>
          {discounted.duration !== 'forever' && (
            <span className="w-full text-xs text-muted-foreground">
              {tPlans('promo.then', { price: money(monthly) })}
            </span>
          )}
        </>
      ) : (
        <>
          <span className="text-3xl font-bold tracking-tight">
            {price != null ? money(price) : '—'}
          </span>
          <span className="text-sm text-muted-foreground">/{tSettings('month')}</span>
        </>
      )}
    </div>
  );
}

/**
 * How a plan starts with the choice made above the cards, for an admin: what
 * is due today (nothing for the free trial, which says when it ends and what
 * it costs then, its first month with the first-month offer; the first month
 * with the code on a monthly plan), one button to Stripe Checkout, and a
 * word on that checkout beside it — or, once Checkout didn't open, why. The
 * trial's AI limit isn't named here: the card says what it costs.
 */
export function PlanStart({
  planId,
  choice,
  offer,
  trialOffered,
  opening,
  disabled,
  error = null,
  onStart,
}: {
  planId: PlanId;
  choice: StartChoice;
  /** The code a monthly plan is bought with, if any. */
  offer: PromoOffer | null;
  /** The workspace never had a plan: buying now says it's the full plan. */
  trialOffered: boolean;
  /** How this plan's Checkout is opening, if it is. */
  opening: CheckoutMode | null;
  disabled: boolean;
  /** Why this plan's Checkout didn't open, the last time it was tried. */
  error?: string | null;
  onStart: (mode: CheckoutMode) => void;
}) {
  const tSettings = useTranslations('settings');
  const tPlans = useTranslations('readOnly.plans');
  const tOffer = useTranslations('planOffer');
  const plan = PLANS[planId];
  const mode = choiceMode(choice);
  const due = dueToday(planId, choice, offer);
  const monthly = periodPrice(planId, 'month');
  // The trial carries the first-month offer only, never another code.
  const trialOffer = choice === 'trial' && isFirstMonthOffer(offer) ? offer : null;
  const trialFirst = trialOffer && monthly != null ? discountedPrice(monthly, trialOffer) : null;

  return (
    <div className="space-y-2">
      {/* Tall enough for the trial's terms, so a choice never moves the button. */}
      <div
        data-slot="due-today"
        className="min-h-[4.25rem] rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
      >
        <p className="flex items-baseline justify-between gap-2">
          <span>{tOffer('dueToday')}</span>
          <span data-slot="due-amount" className="text-sm font-semibold text-foreground">
            {due != null ? money(due) : '—'}
          </span>
        </p>
        {choice === 'trial' && trialFirst != null && monthly != null ? (
          <p data-slot="start-terms" className="mt-0.5">
            {tOffer.rich('freeUntilOffer', {
              date: formatMonthDay(trialEndDate().toISOString()),
              price: money(trialFirst),
              em: (chunks) => (
                <span className="font-medium text-emerald-700 dark:text-emerald-400">{chunks}</span>
              ),
            })}
            <span className="block">{tOffer('thenMonthly', { price: money(monthly) })}</span>
          </p>
        ) : choice === 'trial' ? (
          <p data-slot="start-terms" className="mt-0.5">
            {tOffer('freeUntil', {
              date: formatMonthDay(trialEndDate().toISOString()),
              price: monthly != null ? money(monthly) : '—',
            })}
          </p>
        ) : (
          trialOffered && (
            <p data-slot="start-terms" className="mt-0.5">
              {tOffer('fullPlan')}
            </p>
          )
        )}
      </div>
      <Button
        data-mode={mode}
        className="h-9 w-full"
        variant={plan.highlighted ? 'default' : 'outline'}
        disabled={disabled}
        onClick={() => onStart(mode)}
      >
        {opening ? (
          <>
            <Loader2 className="animate-spin" aria-hidden />
            {tPlans('openingCheckout')}
          </>
        ) : mode === 'trial' ? (
          tOffer('startTrial', { days: TRIAL_DAYS })
        ) : offer && choice === 'month' ? (
          tOffer('buyNow')
        ) : (
          tSettings('choosePlanFor', { plan: plan.name })
        )}
      </Button>
      {error ? (
        <p
          role="alert"
          data-slot="checkout-error"
          className="flex items-start justify-center gap-1 text-center text-xs text-destructive"
        >
          <CircleAlert className="mt-px size-3 shrink-0" aria-hidden />
          {error}
        </p>
      ) : (
        <p data-slot="trust-line" className="text-center text-xs text-muted-foreground">
          <Lock className="-mt-0.5 me-1 inline size-3" aria-hidden />
          {/* It breaks between its two parts, never inside one. */}
          {tOffer.rich('trustLine', {
            part: (chunks) => <span className="whitespace-nowrap">{chunks}</span>,
          })}
        </p>
      )}
    </div>
  );
}

/** "Show plan details" under the plan cards: what each plan is for and includes, in the cards. */
export function PlanDetailsToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const tOffer = useTranslations('planOffer');
  return (
    <button
      type="button"
      data-slot="plan-details-toggle"
      aria-expanded={open}
      onClick={onToggle}
      className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {open ? tOffer('hideDetails') : tOffer('showDetails')}
      <ChevronDown
        className={cn('size-3.5 transition-transform', open && 'rotate-180')}
        aria-hidden
      />
    </button>
  );
}

/**
 * A plan card's body with its details in the same place: the price and the
 * way to start (`children`), or, with `details`, what the plan is for and
 * includes (`info`). Both share one grid cell, the one not shown invisible,
 * so the card is as tall either way and nothing around it moves.
 */
export function PlanDetailsStack({
  details,
  info,
  children,
}: {
  details: boolean;
  info: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid flex-1">
      <div className={cn('col-start-1 row-start-1 flex flex-col gap-3', details && 'invisible')}>
        {children}
      </div>
      <div
        data-slot="plan-details"
        className={cn('col-start-1 row-start-1', !details && 'invisible')}
      >
        {info}
      </div>
    </div>
  );
}

/** What a plan is for and its points, small, as a card's details show them. */
export function PlanDetailsList({
  tagline,
  points,
}: {
  tagline: string;
  points: { text: string; hint?: string; expandable?: boolean }[];
}) {
  return (
    <div className="space-y-2 text-xs">
      <p className="text-muted-foreground">{tagline}</p>
      <ul className="space-y-1">
        {points.map((point) => (
          <li key={point.text} className="flex items-start gap-1.5">
            <Check className="mt-0.5 size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span
              title={point.hint}
              className={
                point.hint
                  ? 'cursor-help underline decoration-dotted underline-offset-4'
                  : undefined
              }
            >
              {point.text}
            </span>
            {point.expandable && <ExpandableMark />}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A plan's card where a plan starts (the plan dialog, Billing with no plan
 * active, onboarding's plan step): its name, then its price for the choice
 * made and how it starts (`children`: PlanStart for an admin, a word for
 * another member) — or, with `details`, what it is for and the features
 * Billing lists, in the same space.
 */
export function PlanStartCard({
  planId,
  choice,
  offer,
  details,
  children,
}: {
  planId: PlanId;
  choice: StartChoice;
  /** The code a monthly plan is bought with, if any. */
  offer: PromoOffer | null;
  /** The plan's details in place of its price and button. */
  details: boolean;
  children: ReactNode;
}) {
  const tSettings = useTranslations('settings');
  const tCards = useTranslations('settings.planCards');
  const planFeatures = usePlanFeatures();
  const headingId = useId();
  const plan = PLANS[planId];

  return (
    <section
      data-plan={planId}
      aria-labelledby={headingId}
      className={cn(
        'relative flex flex-col gap-3 rounded-xl border bg-card p-4',
        plan.highlighted && 'border-primary ring-1 ring-primary',
      )}
    >
      {plan.highlighted && (
        <Badge className="absolute -top-2.5 start-4">{tSettings('popular')}</Badge>
      )}
      <h3 id={headingId} className="text-base font-semibold">
        {plan.name}
      </h3>
      <PlanDetailsStack
        details={details}
        info={
          <PlanDetailsList tagline={tCards(`${planId}.tagline`)} points={planFeatures(planId)} />
        }
      >
        <PlanPrice
          planId={planId}
          period={choicePeriod(choice)}
          discounted={choice === 'month' ? offer : null}
          trialOffer={choice === 'trial' && isFirstMonthOffer(offer) ? offer : null}
        />
        {children}
      </PlanDetailsStack>
    </section>
  );
}

/**
 * During a trial that carries the first-month offer (its subscription has the
 * app's coupon): the first paid month is 50% off whether the plan starts now
 * or when the trial ends. Shown only when the coupon is really on it.
 */
export function FirstMonthEitherWay({ className }: { className?: string }) {
  const tOffer = useTranslations('planOffer');
  return (
    <p
      data-slot="first-month-either-way"
      className={cn(
        'rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200',
        className,
      )}
    >
      {tOffer('eitherWay', { percent: FIRST_MONTH_OFFER.percentOff })}
    </p>
  );
}
