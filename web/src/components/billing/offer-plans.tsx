'use client';

import { useId, useState } from 'react';
import { Check, Mail } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { usePlanFeatures } from '@/components/settings/plan-features';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { ENGINE_NAMES } from '@/config/platform-labels';
import { CONTACT_SALES_URL, PLANS } from '@/config/plans';
import type { OfferChoice, OfferInterval, PlanOffer } from '@/lib/plan-offer';
import { cn } from '@/lib/utils';

/** An offered plan as its card shows it. */
interface OfferCard {
  choice: OfferChoice;
  name: string;
  month: number | null;
  year: number | null;
  points: string[];
}

/** The way to us, for a plan or a question. */
export function ContactUs({ className }: { className?: string }) {
  const t = useTranslations('handOver.closed');
  return (
    <a
      href={CONTACT_SALES_URL}
      target="_blank"
      rel="noopener"
      data-action="offer.contact"
      className={buttonVariants({ variant: 'outline', size: 'sm', className })}
    >
      <Mail aria-hidden />
      {t('contact')}
    </a>
  );
}

/**
 * The plans staff offer a handed-over account (owner, 2026-12-31;
 * lib/plan-offer.ts), and no other: each with its price a month or a year,
 * what it holds, and a button to Stripe Checkout, then the way to us for
 * anything more. With none offered, only that. `preview` shows staff what the
 * customer sees, its buttons off.
 */
export function OfferPlans({ offer, preview = false }: { offer: PlanOffer; preview?: boolean }) {
  const t = useTranslations('handOver.offer');
  const tSettings = useTranslations('settings');
  const tCards = useTranslations('settings.planCards');
  const format = useFormatter();
  const features = usePlanFeatures();
  const headingId = useId();
  const { deal } = offer;

  const cards: OfferCard[] = [
    ...(deal
      ? [
          {
            choice: 'deal' as const,
            name: deal.name,
            month: deal.monthlyUsd,
            year: deal.yearlyUsd,
            points: [
              tCards('prompts', { count: deal.prompts }),
              tCards('brands', { count: deal.brands }),
              ...(deal.simulatedPrompts
                ? [t('simulatedPrompts', { count: deal.simulatedPrompts })]
                : []),
              deal.platforms.map((id) => ENGINE_NAMES[id] ?? id).join(', '),
            ],
          },
        ]
      : []),
    ...offer.plans.map((id) => ({
      choice: id,
      name: PLANS[id].name,
      month: PLANS[id].pricing?.monthly ?? null,
      year: PLANS[id].pricing?.annual ?? null,
      points: features(id).map((point) => point.text),
    })),
  ];
  const both = cards.some((c) => c.month !== null) && cards.some((c) => c.year !== null);
  const [picked, setPicked] = useState<OfferInterval>('month');
  const [opening, setOpening] = useState<OfferChoice | null>(null);
  const [failed, setFailed] = useState<{ choice: OfferChoice; message: string } | null>(null);

  const usd = (amount: number) =>
    format.number(amount, {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    });

  async function start(choice: OfferChoice, interval: OfferInterval) {
    setOpening(choice);
    setFailed(null);
    let message = tSettings('checkoutFailed');
    try {
      const res = await fetch('/api/stripe/offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice, interval }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        window.location.assign(data.url);
        // No reset: the page is leaving for Stripe.
        return;
      }
      if (data.code === 'subscription_exists') message = t('exists');
    } catch {
      // Offline: the plain message.
    }
    setFailed({ choice, message });
    setOpening(null);
  }

  if (cards.length === 0) {
    return (
      <div data-slot="offer-plans" className="space-y-3 text-center">
        <p className="text-sm text-muted-foreground">{t('none')}</p>
        <ContactUs />
      </div>
    );
  }
  return (
    <div data-slot="offer-plans" className="space-y-4">
      {both && (
        <div className="flex justify-center">
          <div
            role="group"
            aria-label={t('period')}
            className="inline-flex items-center gap-1 rounded-full bg-transparent p-0.5 dark:bg-muted/40"
          >
            {(['month', 'year'] as const).map((id) => (
              <button
                key={id}
                type="button"
                data-period={id}
                aria-pressed={picked === id}
                onClick={() => setPicked(id)}
                className={cn(
                  'h-8 rounded-full px-3 text-sm',
                  picked === id ? SEGMENT_ON : SEGMENT_OFF,
                )}
              >
                {tSettings(id === 'month' ? 'monthly' : 'annual')}
              </button>
            ))}
          </div>
        </div>
      )}
      <div
        className={cn(
          'mx-auto grid gap-4',
          cards.length === 1 && 'max-w-md',
          cards.length === 2 && 'max-w-3xl md:grid-cols-2',
          cards.length === 3 && 'lg:grid-cols-3',
        )}
      >
        {cards.map((card) => {
          // A plan sold one way only keeps its price whichever is picked.
          const interval: OfferInterval =
            picked === 'month'
              ? card.month !== null
                ? 'month'
                : 'year'
              : card.year !== null
                ? 'year'
                : 'month';
          const price = (interval === 'year' ? card.year : card.month) ?? 0;
          const saved = interval === 'year' && card.month !== null ? card.month * 12 - price : 0;
          return (
            <section
              key={card.choice}
              data-offer={card.choice}
              aria-labelledby={`${headingId}-${card.choice}`}
              className="flex flex-col gap-3 rounded-xl border bg-card p-5 text-start"
            >
              <h3 id={`${headingId}-${card.choice}`} className="text-base font-semibold">
                {card.name}
              </h3>
              <div>
                <p className="text-2xl font-semibold tabular-nums">
                  {usd(price)}
                  <span className="text-sm font-normal text-muted-foreground">
                    {' / '}
                    {tSettings(interval)}
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t(interval === 'year' ? 'paidYearly' : 'renewsMonthly')}
                  {saved > 0 && ` ${t('saved', { amount: usd(saved) })}`}
                </p>
              </div>
              <ul className="flex-1 space-y-1.5 text-sm">
                {card.points.map((point) => (
                  <li key={point} className="flex items-start gap-2">
                    <Check
                      className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
              <Button
                variant="outline"
                className={cn('w-full', GOLD_BUTTON)}
                data-action="offer.start"
                disabled={preview || opening !== null}
                onClick={() => void start(card.choice, interval)}
              >
                {opening === card.choice ? t('opening') : t('start')}
              </Button>
              {failed?.choice === card.choice && (
                <p role="alert" className="text-xs text-destructive">
                  {failed.message}
                </p>
              )}
            </section>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-muted-foreground">
        <span>{t('more')}</span>
        <ContactUs />
      </div>
    </div>
  );
}
