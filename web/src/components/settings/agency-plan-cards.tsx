'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Check, Clock, Repeat, ShoppingCart } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PLANS } from '@/config/plans';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  CONTRACT_PLAN_IDS,
  agencyPricing,
  contractPlanOverrides,
  type ContractPlanId,
} from '@/lib/agency-plans';
import { AGENCY_PENDING_PARAM, OFFER_PENDING_PARAM } from '@/lib/billing/agency-pending';
import type { AgencyOffer } from '@/lib/billing/agency-purchase';
import type { BillingInterval } from '@/lib/billing/plan-purchase';
import { formatNumber } from '@/lib/format';
import { refusalError } from '@/lib/server-error';
import { cn } from '@/lib/utils';
import { useSimulatedPromptsLine } from './plan-features';
import { useBillingPortal } from './use-billing-portal';

/**
 * How buying an agency plan goes from where the workspace is: `checkout`
 * (no plan running, or a trial without a card: Stripe takes the card and the
 * payment), `trial` (a trial with a card: it ends today, paid at once) or
 * `switch` (a paid plan: the difference is settled today).
 */
export type AgencyBuyMode = 'checkout' | 'trial' | 'switch';

/** AI usage as the plan cards say it: a multiple of Starter's allowance. */
const aiMultiple = (usd: number) => Math.round(usd / PLANS.starter.limits.improveMonthlyBudgetUsd);

/** A dollar amount as the cards write it: whole dollars, cents only when there are some. */
const dollars = (value: number) =>
  Number.isInteger(value) ? formatNumber(value) : value.toFixed(2);

interface AgencyPlanCardsProps {
  /** The agency plans and periods Billing offers (api/stripe/subscription); none when null. */
  offer: AgencyOffer | null | undefined;
  /** The billing period the cards show. */
  period: BillingInterval;
  /** The agency plan bought in Billing that the workspace is on, and its period. */
  current: { preset: ContractPlanId; interval: BillingInterval } | null;
  mode: AgencyBuyMode;
  /** Who may buy: admins, on a plan they can change themselves. */
  canBuy: boolean;
  /** After a purchase opened the plan or waits for the payment: Billing reads it again. */
  onChanged: () => void;
}

/**
 * Agency 10 and Agency 25 beside Growth in Billing (agency PR 1), for a
 * workspace whose agency plans staff turned on: each period that has a
 * Stripe price gets a card. Buying asks first, then goes to Stripe
 * (api/stripe/agency); the plan opens only once Stripe confirms the payment.
 * No promotion code and no free trial on these prices.
 */
export function AgencyPlanCards({
  offer,
  period,
  current,
  mode,
  canBuy,
  onChanged,
}: AgencyPlanCardsProps) {
  const t = useTranslations('settings');
  const tCards = useTranslations('settings.planCards');
  const tAgency = useTranslations('settings.agencyPlans');
  const tContract = useTranslations('contractPlans');
  const simulated = useSimulatedPromptsLine();
  const caughtError = useCaughtErrorText();
  const { handleOpenPortal } = useBillingPortal();
  const [pending, setPending] = useState<ContractPlanId | null>(null);
  const [busy, setBusy] = useState(false);

  const shown = CONTRACT_PLAN_IDS.filter((preset) => offer?.[preset]?.includes(period));
  if (shown.length === 0) return null;

  const priceOf = (preset: ContractPlanId) =>
    period === 'year' ? agencyPricing(preset).annual : agencyPricing(preset).monthly;
  const brandsOf = (preset: ContractPlanId) => contractPlanOverrides(preset).maxBrands;
  const isUp = (preset: ContractPlanId) => !current || brandsOf(preset) > brandsOf(current.preset);

  async function buy() {
    if (!pending) return;
    const plan = tContract(pending);
    setBusy(true);
    try {
      const res = await fetch('/api/stripe/agency', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset: pending, interval: period }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // The last payment is still being confirmed: nothing to buy again.
        if (body.code === 'payment_pending') {
          toast(tAgency('pending'));
          setPending(null);
          return;
        }
        // A declined card, or one its bank wants confirmed: nothing changed.
        if (body.code === 'payment_failed') {
          toast.error(t('paymentFailed'), {
            description: tAgency('paymentFailedHint'),
            action: { label: t('updateCard'), onClick: handleOpenPortal },
          });
          return;
        }
        throw refusalError(body, t('changePlanFailed'), res.status);
      }
      if (typeof body.url === 'string') {
        // Stripe's page: the card and the payment. Busy until the page leaves.
        window.location.assign(body.url);
        return;
      }
      if (body.status === 'opened') toast.success(t('planBought', { plan }));
      else toast(tAgency('pending'));
      setPending(null);
      onChanged();
    } catch (err) {
      toast.error(caughtError(err, t('changePlanFailed')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {shown.map((preset) => {
        const limits = contractPlanOverrides(preset);
        const pricing = agencyPricing(preset);
        const price = priceOf(preset);
        const isCurrent = current?.preset === preset;
        const action = isCurrent ? (current.interval === period ? null : 'period') : 'buy';
        const monthly = period === 'year' ? pricing.annual / 12 : pricing.monthly;
        const saving = Math.round((1 - pricing.annual / (pricing.monthly * 12)) * 100);
        return (
          <Card
            key={preset}
            data-plan-card={preset}
            className={cn('gap-4', isCurrent && 'ring-2 ring-primary')}
          >
            <CardHeader className="gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-lg">{tContract(preset)}</CardTitle>
                {isCurrent && (
                  <Badge variant="default">
                    <Check className="me-1 h-3 w-3" />
                    {tCards('yourPlan')}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {tAgency('tagline', { count: limits.maxBrands })}
              </p>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  {period === 'year' && (
                    <span className="text-base text-muted-foreground line-through">
                      <span className="sr-only">{t('regularPrice')} </span>$
                      {formatNumber(pricing.monthly * 12)}
                    </span>
                  )}
                  <span>
                    <span className="text-3xl font-bold tracking-tight tabular-nums">
                      ${formatNumber(price)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      /{period === 'year' ? t('year') : t('month')}
                    </span>
                  </span>
                  {period === 'year' && saving > 0 && (
                    <Badge
                      variant="outline"
                      className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400"
                    >
                      {t('savePercent', { percent: saving })}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {tAgency('perBrand', {
                    price: formatNumber(Math.round(monthly / limits.maxBrands)),
                  })}
                  {period === 'month' &&
                    ` · ${tAgency('yearlyMonthly', { price: dollars(pricing.annual / 12) })}`}
                </p>
              </div>

              {action && canBuy && (
                <Button
                  className="w-full"
                  variant={action === 'buy' && isUp(preset) ? 'default' : 'outline'}
                  data-agency-buy={preset}
                  onClick={() => setPending(preset)}
                >
                  {action === 'period' ? (
                    <>
                      <Repeat className="me-1 h-4 w-4" />
                      {period === 'year' ? t('switchToAnnual') : t('switchToMonthly')}
                    </>
                  ) : mode !== 'switch' ? (
                    <>
                      <ShoppingCart className="me-1 h-4 w-4" />
                      {t('buyPlanNow', { plan: tContract(preset) })}
                    </>
                  ) : isUp(preset) ? (
                    <>
                      <ArrowUp className="me-1 h-4 w-4" />
                      {t('upgradeTo', { plan: tContract(preset) })}
                    </>
                  ) : (
                    <>
                      <ArrowDown className="me-1 h-4 w-4" />
                      {t('downgradeTo', { plan: tContract(preset) })}
                    </>
                  )}
                </Button>
              )}

              <div className="space-y-2 border-t pt-4">
                <p className="text-xs font-medium text-muted-foreground">
                  {tCards('everythingIn', { plan: PLANS.growth.name })}
                </p>
                <ul className="space-y-1.5 text-sm">
                  {[
                    tCards('brands', { count: limits.maxBrands }),
                    tCards('prompts', { count: limits.maxPrompts }),
                    tCards('aiUsage', { count: aiMultiple(limits.improveMonthlyBudgetUsd) }),
                    tCards('briefs', { count: limits.maxBriefGenerations }),
                    tCards('audits', { count: limits.maxSiteAudits }),
                    ...simulated(preset),
                    tCards('lines.activityLog'),
                  ].map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>
        );
      })}

      <Dialog open={pending != null} onOpenChange={(open) => !open && !busy && setPending(null)}>
        {pending && (
          <DialogContent className="max-w-md" data-slot="agency-buy-dialog">
            {(() => {
              const plan = tContract(pending);
              const price = formatNumber(priceOf(pending));
              const periodSwitch = current?.preset === pending;
              return (
                <>
                  <DialogHeader>
                    <DialogTitle>
                      {mode !== 'switch'
                        ? t('buyNowTitle', { plan })
                        : periodSwitch
                          ? t('changePeriodTitle', { interval: period })
                          : t('changePlanConfirmTitle', { plan })}
                    </DialogTitle>
                    <DialogDescription>
                      {mode === 'checkout'
                        ? tAgency('checkout', { plan, price, interval: period })
                        : mode === 'trial'
                          ? tAgency('chargeNow', { plan, price, interval: period })
                          : tAgency('chargeDifference', { plan, price, interval: period })}
                    </DialogDescription>
                  </DialogHeader>
                  <p className="text-sm text-muted-foreground">
                    {tAgency('opensAfterPayment', { plan })}
                  </p>
                  <DialogFooter>
                    <Button onClick={() => void buy()} disabled={busy}>
                      {busy
                        ? t('processing')
                        : mode === 'checkout'
                          ? tAgency('continueToPayment')
                          : mode === 'trial'
                            ? t('buyNowConfirm')
                            : t('changePlanConfirm')}
                    </Button>
                  </DialogFooter>
                </>
              );
            })()}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

/**
 * Said once on Billing, back from an agency plan's Checkout whose payment
 * Stripe hasn't confirmed yet (a bank debit): the plan opens once it does.
 * The mark comes off the address, so a reload doesn't say it again.
 */
export function AgencyPendingNote() {
  const t = useTranslations('settings.agencyPlans');
  return <PendingNote param={AGENCY_PENDING_PARAM}>{t('pending')}</PendingNote>;
}

/** The same for a plan staff offered a handed-over account (lib/billing/offer-purchase.ts). */
export function OfferPendingNote() {
  const t = useTranslations('handOver.offer');
  return <PendingNote param={OFFER_PENDING_PARAM}>{t('pending')}</PendingNote>;
}

function PendingNote({ param, children }: { param: string; children: string }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search ?? '');
    if (!params.has(param)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setShown(true);
    params.delete(param);
    const search = params.toString();
    const { pathname, hash } = window.location;
    try {
      window.history.replaceState(
        window.history.state,
        '',
        `${pathname}${search ? `?${search}` : ''}${hash}`,
      );
    } catch {
      // The note still shows; only a reload would say it again.
    }
  }, [param]);

  if (!shown) return null;
  return (
    <div
      role="status"
      data-slot="agency-pending"
      className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
    >
      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <p>{children}</p>
    </div>
  );
}
