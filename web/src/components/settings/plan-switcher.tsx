'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { refusalError } from '@/lib/server-error';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { Check, ArrowUp, ArrowDown, Mail, ExternalLink, Repeat, ShoppingCart } from 'lucide-react';
import {
  PlanDetailsToggle,
  PlanStart,
  PlanStartCard,
  StartChoicePicker,
  useFirstMonthOffer,
  useStartChoice,
  useStartCheckout,
} from '@/components/billing/plan-start';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  CONTACT_SALES_URL,
  PLAN_ORDER,
  PLANS,
  PRICING_URL,
  SUBSCRIBABLE_PLANS,
  firstMonthOfferOn,
  type PlanId,
  CUSTOM_PLAN_STARTING_PRICE,
} from '@/config/plans';
import {
  FIRST_MONTH_CODE,
  annualSaving,
  checkoutCode,
  choicePeriod,
  periodPrice,
  subscriptionEnded,
  type BillingInterval,
} from '@/lib/billing/plan-purchase';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUserRole } from '@/hooks/use-user-role';
import { useRouter } from '@/i18n/navigation';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { CancelSubscriptionDialog } from './cancel-subscription-dialog';
import { ExpandableMark } from './plan-feature-mark';
import { HoverDetail } from './info-tip';
import { useBillingPortal } from './use-billing-portal';
import { trackCancelOpened, trackReactivated } from '@/lib/billing/cancel-events';
import {
  CUSTOM_PLAN_LINES,
  CUSTOM_PLAN_LINES_CHAT,
  aiUsageMultiple,
  usePlanCardsChatMetered,
  usePlanFeatures,
  usePlanLines,
  type PlanFeature,
} from './plan-features';
import { SEGMENT_ON, SEGMENT_OFF } from '@/components/ui/segmented';
import type { ContractPlanId } from '@/lib/agency-plans';
import type { AgencyOffer } from '@/lib/billing/agency-purchase';
import { AgencyPlanCards, type AgencyBuyMode } from './agency-plan-cards';

interface SubscriptionData {
  planId: string;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  priceAmount: number | null;
  interval: string | null;
  /** What the subscription adds (Growth's extra tracking and brands, 00546). */
  addOns?: { prompts: number; brands: number };
  /** The workspace's agency contract plan (00618), while its plan is Enterprise. */
  contractPlan?: ContractPlanId | null;
  /** The agency plan was bought in Billing (its Stripe price is an agency one): changed and canceled here. */
  selfServe?: boolean;
  /** The agency plans and periods Billing offers (agency PR 1); null when staff haven't turned them on. */
  agencyOffer?: AgencyOffer | null;
}

interface PlanSwitcherProps {
  subscription: SubscriptionData;
  onUpdate: (data: SubscriptionData) => void;
  /** The organization a new subscription is for, once the old one has ended. */
  organizationId?: string | null;
  /**
   * The workspace never had a plan: with no plan active, its cards offer the
   * free trial beside Buy now, as the plan dialog does.
   */
  trialOffered?: boolean;
}

export function PlanSwitcher({
  subscription,
  onUpdate,
  organizationId = null,
  trialOffered = false,
}: PlanSwitcherProps) {
  const t = useTranslations('settings');
  const tCards = useTranslations('settings.planCards');
  const tPlans = useTranslations('readOnly.plans');
  const tContract = useTranslations('contractPlans');
  const locale = intlLocaleOf(useLocale());
  const caughtError = useCaughtErrorText();
  const planFeatures = usePlanFeatures();
  const planLines = usePlanLines();
  // Buying or changing the plan charges the organization's card: admins only,
  // as the subscription route checks.
  const { canAdmin } = useUserRole();
  // A change can unlock a read-only workspace: the layout reads the plan again.
  const router = useRouter();
  // A trial bought starts a new period, its AI usage from 0: the header meter
  // and its banners read it again rather than show the trial's.
  const { refresh: refreshAiUsage } = useAiUsage();
  const chatMetered = usePlanCardsChatMetered();
  const [loading, setLoading] = useState(false);
  // Stripe's billing page, for Update card when a payment fails. Manage
  // billing itself is on Billing's summary card, with the same handler.
  const { handleOpenPortal } = useBillingPortal();
  const [cancelOpen, setCancelOpen] = useState(false);
  // The plan a card's button asked for: bought now during a trial, or changed to.
  const [pending, setPending] = useState<{ planId: PlanId; buy: boolean } | null>(null);
  const [promoCode, setPromoCode] = useState(FIRST_MONTH_CODE);

  const currentPlanId = subscription.planId as PlanId;
  const currentInterval: BillingInterval = subscription.interval === 'year' ? 'year' : 'month';
  const [periodPicked, setPeriod] = useState<BillingInterval>(currentInterval);
  // A trial is bought outright: any plan, either period, paid today.
  const trialing = subscription.status === 'trialing';
  // A canceled or never-started plan: no subscription to change, so a card
  // starts a new one through Stripe Checkout (the workspace is read-only
  // until then).
  const ended = subscriptionEnded(subscription.status);
  // A plan the app doesn't sell (Enterprise, a custom contract): it changes
  // or ends through us, never from a card (owner, 2026-11-30). The cards
  // show the other plans for reference, with a way to contact us.
  // An agency contract plan (00618): Enterprise billed by contract with
  // Growth's features. Named in the note; the Custom card isn't it.
  const { contractPlan: ownContractPlan, noCardTrial, trialCardSaved } = usePlanContext();
  const contractPlan =
    currentPlanId === 'enterprise' ? (subscription.contractPlan ?? ownContractPlan) : null;
  // One bought in Billing (agency PR 1) is the customer's to change or cancel,
  // like Growth; any other changes through us.
  const selfServeAgency = contractPlan != null && subscription.selfServe === true;
  const managed = !ended && !SUBSCRIBABLE_PLANS.includes(currentPlanId) && !selfServeAgency;
  const onCustom = currentPlanId === 'enterprise' && !contractPlan;
  // With no plan active, a plan starts as the plan dialog does: one choice
  // above the cards (the free trial for a workspace that never had a plan,
  // monthly with the first-month offer, or a year), then a card's button.
  // Otherwise the cards change the plan or its period.
  const [choice, setChoice] = useStartChoice(trialOffered && canAdmin);
  const period = ended ? choicePeriod(choice) : periodPicked;
  const saving = Math.max(0, ...SUBSCRIBABLE_PLANS.map((id) => annualSaving(id) ?? 0));
  // The first-month offer, from the first frame, for an admin choosing a plan.
  const [offer, setOffer] = useFirstMonthOffer(ended && canAdmin && firstMonthOfferOn());
  // The plans' details, in the cards, while a plan is being chosen.
  const [details, setDetails] = useState(false);
  const { checkout, failed, start } = useStartCheckout({
    organizationId,
    period,
    // Stripe turned the code down since it was checked: the plain prices.
    onCodeRefused: (code) => {
      setOffer(null);
      toast.error(tPlans('promo.invalid', { code: code.toUpperCase() }));
    },
  });

  async function handleConfirm() {
    if (!pending) return;
    setLoading(true);
    try {
      const res = await fetch('/api/stripe/subscription', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newPlanId: pending.planId,
          interval: period,
          ...(pending.buy
            ? { buyNow: true, ...(period === 'month' ? { promoCode: promoCode.trim() } : {}) }
            : {}),
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        // A declined card, or one its bank wants confirmed: the trial carries
        // on, and Stripe's billing page is where the card is changed.
        if (err.code === 'payment_failed') {
          toast.error(err.error || t('paymentFailed'), {
            description: t('paymentFailedHint'),
            action: { label: t('updateCard'), onClick: handleOpenPortal },
          });
          return;
        }
        throw refusalError(err, t('changePlanFailed'), res.status);
      }
      const data = await res.json();
      onUpdate(data);
      router.refresh();
      refreshAiUsage();
      toast.success(
        pending.buy ? t('planBought', { plan: PLANS[pending.planId].name }) : t('planChanged'),
      );
      setPending(null);
    } catch (err) {
      toast.error(caughtError(err, t('changePlanFailed')));
    } finally {
      setLoading(false);
    }
  }

  /** How buying an agency plan goes: Stripe's checkout, a trial paid now, or a switch. */
  const agencyMode: AgencyBuyMode =
    ended || (noCardTrial && !trialCardSaved) ? 'checkout' : trialing ? 'trial' : 'switch';

  /** After an agency plan was bought: the subscription and the plan read again. */
  async function handleAgencyChanged() {
    try {
      const res = await fetch('/api/stripe/subscription');
      if (res.ok) {
        const data = await res.json();
        if (data && !data.error) onUpdate(data);
      }
    } catch {
      // The page still refreshes below; Billing reads it again on its next load.
    }
    router.refresh();
    refreshAiUsage();
  }

  async function handleCancel() {
    try {
      const res = await fetch('/api/stripe/subscription', { method: 'DELETE' });
      if (!res.ok) {
        const err = await res.json();
        throw refusalError(err, t('cancelFailed'), res.status);
      }
      const data = await res.json();
      onUpdate({
        ...subscription,
        cancelAtPeriodEnd: data.cancelAtPeriodEnd,
        currentPeriodEnd: data.currentPeriodEnd,
      });
      // The layout reads the plan again: every page says when it ends.
      router.refresh();
      toast.success(t('subscriptionCanceled'));
      return true;
    } catch (err) {
      toast.error(caughtError(err, t('cancelFailed')));
      return false;
    }
  }

  async function handleReactivate() {
    setLoading(true);
    try {
      const res = await fetch('/api/stripe/subscription', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reactivate: true }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw refusalError(err, t('reactivateFailed'), res.status);
      }
      const data = await res.json();
      onUpdate({
        ...subscription,
        cancelAtPeriodEnd: false,
        status: data.status,
        currentPeriodEnd: data.currentPeriodEnd,
      });
      router.refresh();
      trackReactivated({ plan: currentPlanId, interval: currentInterval });
      toast.success(t('subscriptionReactivated'));
    } catch (err) {
      toast.error(caughtError(err, t('reactivateFailed')));
    } finally {
      setLoading(false);
    }
  }

  /**
   * The custom plan's points: its AI usage first, set per customer above
   * Enterprise's floor (2026-10-27), then the pricing page's points. With the
   * new Chat on (chatMetered), its hint says Chat and agents draw on it, and
   * its Chat points come right after it.
   */
  function customPlanPoints(): PlanFeature[] {
    const aiUsage = aiUsageMultiple('enterprise');
    const hint = chatMetered ? 'aiUsageCustomHintChat' : 'aiUsageCustomHint';
    return [
      ...(aiUsage
        ? [{ text: tCards('aiUsageCustom', { count: aiUsage }), hint: tCards(hint) }]
        : []),
      ...planLines(chatMetered ? CUSTOM_PLAN_LINES_CHAT : []),
      ...planLines(CUSTOM_PLAN_LINES),
    ];
  }

  /**
   * Whether a plan is above the current one. A plan missing from the order
   * is never taken as below the others, so it never makes every plan an upgrade.
   */
  function isUpgrade(targetPlan: PlanId): boolean {
    const from = PLAN_ORDER.indexOf(currentPlanId);
    const to = PLAN_ORDER.indexOf(targetPlan);
    return from !== -1 && to > from;
  }

  /**
   * The cards' lists, as the pricing page puts them: the first plan's in
   * full ("This includes"), each next one's "Everything in {plan}, plus" what
   * the plan before it doesn't list (the same worded line, else the same
   * words). The custom plan's follow the last paid plan's. Nothing is left
   * out: a line both plans have is in the one before.
   */
  function featureList(planId: PlanId | 'custom') {
    const at = planId === 'custom' ? SUBSCRIBABLE_PLANS.length : SUBSCRIBABLE_PLANS.indexOf(planId);
    const before = at > 0 ? SUBSCRIBABLE_PLANS[at - 1] : null;
    const lineOf = (f: PlanFeature) => f.id ?? f.text;
    const shown = new Set(before ? planFeatures(before).map(lineOf) : []);
    const list = planId === 'custom' ? customPlanPoints() : planFeatures(planId);
    return {
      heading: before ? tCards('everythingIn', { plan: PLANS[before].name }) : tCards('includes'),
      items: list.filter((f) => !shown.has(lineOf(f))),
    };
  }

  /** One card's list: a check, the line, its full wording on hover where it has more. */
  function renderFeatureList(planId: PlanId | 'custom') {
    const { heading, items } = featureList(planId);
    return (
      <div className="space-y-2 border-t pt-4">
        <p className="text-xs font-medium text-muted-foreground">{heading}</p>
        <ul className="space-y-1.5 text-sm">
          {items.map((feature) => (
            <li key={feature.text} className="flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {feature.hint ? (
                <HoverDetail hint={feature.hint}>{feature.text}</HoverDetail>
              ) : (
                <span>{feature.text}</span>
              )}
              {feature.expandable && <ExpandableMark />}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* A contract plan changes through us, whoever asks: the way to reach us. */}
      {managed ? (
        <div
          data-slot="plan-managed"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-4 py-3"
        >
          <p className="text-sm">
            {contractPlan
              ? t('planManagedContract', { plan: tContract(contractPlan) })
              : t('planManaged')}
          </p>
          <a
            href={CONTACT_SALES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            <Mail />
            {t('contactUs')}
          </a>
        </div>
      ) : (
        !canAdmin && <p className="text-sm text-muted-foreground">{t('planAdminOnly')}</p>
      )}
      {ended && canAdmin && (
        <p className="text-sm text-muted-foreground">
          {trialOffered ? t('planNotStarted', { days: TRIAL_DAYS }) : t('planEnded')}
        </p>
      )}
      {/* How a plan starts, or the billing period (a year up front saves 20%),
          and every feature on the pricing page. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* The start choice sizes itself to its room (@container), so its own
            width counts as nothing: the row gives it one. 32rem fits it on one
            line; with less beside the links, it takes a row of its own. */}
        <div
          data-slot="plan-choice"
          className={cn('flex flex-wrap items-center gap-3', ended && 'min-w-0 flex-[1_1_32rem]')}
        >
          {ended ? (
            <StartChoicePicker
              choice={choice}
              onChange={setChoice}
              trialOffered={trialOffered && canAdmin}
              monthOffer={offer}
            />
          ) : (
            <div
              role="group"
              aria-label={t('billingPeriod')}
              className="inline-flex rounded-lg border p-0.5 bg-transparent dark:bg-muted/40"
            >
              {(['month', 'year'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={period === value}
                  onClick={() => setPeriod(value)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-sm font-medium transition-colors',
                    // Filled, as the start choice above a new plan's cards.
                    period === value ? SEGMENT_ON : SEGMENT_OFF,
                  )}
                >
                  {value === 'month' ? t('monthly') : t('annual')}
                  {value === 'year' && saving > 0 && (
                    <span
                      className={cn(
                        'rounded-full bg-emerald-100 px-1.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400',
                        period === value && 'dark:bg-emerald-950',
                      )}
                    >
                      {t('savePercent', { percent: saving })}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {trialing && !managed && period === 'month' && (
            <p className="text-xs text-muted-foreground">
              {t('firstMonthOffer', { code: FIRST_MONTH_CODE })}
            </p>
          )}
        </div>
        {/* The cards list the highlights; the pricing page has every feature */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {ended && (
            <PlanDetailsToggle open={details} onToggle={() => setDetails((open) => !open)} />
          )}
          <a
            href={PRICING_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            {t('seeAllPlanFeatures')}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Plan cards, then the custom plan's */}
      <div data-guide="plan-cards" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SUBSCRIBABLE_PLANS.map((planId) => {
          const plan = PLANS[planId];
          // Once the plan has ended, a card starts a new one as the plan
          // dialog's do: its price and one button, the details on request.
          if (ended) {
            return (
              <PlanStartCard
                key={planId}
                planId={planId}
                choice={choice}
                offer={offer}
                details={details}
              >
                {canAdmin && (
                  <PlanStart
                    planId={planId}
                    choice={choice}
                    offer={offer}
                    trialOffered={trialOffered}
                    onPickMonth={() => setChoice('month')}
                    opening={checkout?.planId === planId ? checkout.mode : null}
                    disabled={
                      periodPrice(planId, period) == null || !organizationId || checkout != null
                    }
                    error={failed?.planId === planId ? failed.message : null}
                    // A code goes with buying monthly; the trial takes the first-month offer only.
                    onStart={(mode) => void start(planId, mode, checkoutCode(choice, offer))}
                  />
                )}
              </PlanStartCard>
            );
          }
          const isCurrent = planId === currentPlanId;
          const upgrade = isUpgrade(planId);
          const price = periodPrice(planId, period);
          const fullYear = plan.pricing ? plan.pricing.monthly * 12 : null;
          const planSaving = annualSaving(planId);
          // What its button does: buy it now during a trial; otherwise switch
          // the period of the current plan, or change to this one. None on a
          // contract plan: the note above the cards says to contact us.
          const action = managed
            ? null
            : trialing
              ? 'buy'
              : isCurrent
                ? period === currentInterval
                  ? null
                  : 'period'
                : 'change';

          return (
            <Card
              key={planId}
              data-plan-card={planId}
              className={cn(
                'gap-4',
                isCurrent ? 'ring-2 ring-primary' : plan.highlighted && 'ring-primary/40',
              )}
            >
              <CardHeader className="gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg">{plan.name}</CardTitle>
                  {plan.highlighted && <Badge variant="secondary">{tCards('mostPopular')}</Badge>}
                  {isCurrent && (
                    <Badge variant="default">
                      <Check className="me-1 h-3 w-3" />
                      {tCards('yourPlan')}
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">{tCards(`${planId}.tagline`)}</p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  {period === 'year' && fullYear != null && price != null && (
                    <span className="text-base text-muted-foreground line-through">
                      <span className="sr-only">{t('regularPrice')} </span>${formatNumber(fullYear)}
                    </span>
                  )}
                  <span>
                    <span className="text-3xl font-bold tracking-tight tabular-nums">
                      {price != null ? `$${formatNumber(price)}` : '—'}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      /{period === 'year' ? t('year') : t('month')}
                    </span>
                  </span>
                  {period === 'year' && planSaving != null && (
                    <Badge
                      variant="outline"
                      className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400"
                    >
                      {t('savePercent', { percent: planSaving })}
                    </Badge>
                  )}
                </div>

                {action && canAdmin && (
                  <Button
                    className="w-full"
                    variant={
                      action === 'buy'
                        ? isCurrent
                          ? 'default'
                          : 'outline'
                        : upgrade
                          ? 'default'
                          : 'outline'
                    }
                    disabled={price == null}
                    onClick={() => {
                      setPromoCode(FIRST_MONTH_CODE);
                      setPending({ planId, buy: action === 'buy' });
                    }}
                  >
                    {action === 'buy' ? (
                      <>
                        <ShoppingCart className="me-1 h-4 w-4" />
                        {t('buyPlanNow', { plan: plan.name })}
                      </>
                    ) : action === 'period' ? (
                      <>
                        <Repeat className="me-1 h-4 w-4" />
                        {period === 'year' ? t('switchToAnnual') : t('switchToMonthly')}
                      </>
                    ) : upgrade ? (
                      <>
                        <ArrowUp className="me-1 h-4 w-4" />
                        {t('upgradeTo', { plan: plan.name })}
                      </>
                    ) : (
                      <>
                        <ArrowDown className="me-1 h-4 w-4" />
                        {t('downgradeTo', { plan: plan.name })}
                      </>
                    )}
                  </Button>
                )}

                {renderFeatureList(planId)}
              </CardContent>
            </Card>
          );
        })}

        {/* Agency 10 and Agency 25 (agency PR 1): only where staff turned
            them on, each period with a Stripe price. */}
        <AgencyPlanCards
          offer={subscription.agencyOffer}
          period={period}
          current={
            selfServeAgency && contractPlan
              ? { preset: contractPlan, interval: currentInterval }
              : null
          }
          mode={agencyMode}
          canBuy={canAdmin && !managed}
          onChanged={() => void handleAgencyChanged()}
        />

        {/* Custom plan: what it adds, from the pricing page */}
        <Card data-plan-card="custom" className={cn('gap-4', onCustom && 'ring-2 ring-primary')}>
          <CardHeader className="gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-lg">{tCards('customName')}</CardTitle>
              {onCustom && (
                <Badge variant="default">
                  <Check className="me-1 h-3 w-3" />
                  {tCards('yourPlan')}
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{tCards('customTagline')}</p>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4">
            <div className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-sm text-muted-foreground">{tCards('customFrom')}</span>
              <span className="text-3xl font-bold tracking-tight tabular-nums">
                ${formatNumber(CUSTOM_PLAN_STARTING_PRICE)}
              </span>
              <span className="text-sm text-muted-foreground">/{t('month')}</span>
            </div>
            <a
              href={CONTACT_SALES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center rounded-md border bg-background px-5 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <Mail className="me-2 h-4 w-4" />
              {t('contactUs')}
            </a>
            {renderFeatureList('custom')}
          </CardContent>
        </Card>
      </div>

      {/* Buy now / change confirmation */}
      <Dialog open={pending != null} onOpenChange={(open) => !open && setPending(null)}>
        {pending && (
          <DialogContent className="max-w-md">
            {(() => {
              const plan = PLANS[pending.planId];
              const price = periodPrice(pending.planId, period) ?? 0;
              const halfPrice = price / 2;
              const offer =
                pending.buy &&
                period === 'month' &&
                promoCode.trim().toUpperCase() === FIRST_MONTH_CODE;
              return (
                <>
                  <DialogHeader>
                    <DialogTitle>
                      {pending.buy
                        ? t('buyNowTitle', { plan: plan.name })
                        : pending.planId === currentPlanId
                          ? t('changePeriodTitle', { interval: period })
                          : t('changePlanConfirmTitle', { plan: plan.name })}
                    </DialogTitle>
                    <DialogDescription>
                      {pending.buy
                        ? t('buyNowDescription', {
                            price: formatNumber(price),
                            interval: period,
                          })
                        : pending.planId === currentPlanId
                          ? t('changePeriodDescription', {
                              plan: plan.name,
                              price: formatNumber(price),
                              interval: period,
                            })
                          : t('changePlanConfirmDescription', {
                              plan: plan.name,
                              price: formatNumber(price),
                              interval: period,
                            })}
                    </DialogDescription>
                  </DialogHeader>
                  {!pending.buy &&
                    currentPlanId === 'growth' &&
                    !!(subscription.addOns?.prompts || subscription.addOns?.brands) && (
                      <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                        {pending.planId === 'growth'
                          ? t('addOnsMove', { interval: period })
                          : t('addOnsEnd', {
                              prompts: subscription.addOns?.prompts ?? 0,
                              brands: subscription.addOns?.brands ?? 0,
                            })}
                      </p>
                    )}
                  {pending.buy && period === 'month' && (
                    <div className="space-y-1.5">
                      <label htmlFor="promo-code" className="text-sm font-medium">
                        {t('promoCode')}
                      </label>
                      <Input
                        id="promo-code"
                        value={promoCode}
                        onChange={(e) => setPromoCode(e.target.value)}
                        autoComplete="off"
                        className="uppercase"
                      />
                      {offer && (
                        <p className="text-xs text-emerald-700 dark:text-emerald-400">
                          {t('firstMonthWithCode', {
                            code: FIRST_MONTH_CODE,
                            price: Number.isInteger(halfPrice)
                              ? formatNumber(halfPrice)
                              : halfPrice.toFixed(2),
                          })}
                        </p>
                      )}
                    </div>
                  )}
                  <DialogFooter>
                    <Button onClick={handleConfirm} disabled={loading}>
                      {loading
                        ? t('processing')
                        : pending.buy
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

      {/* Cancel / Reactivate. An ended plan has neither: a card above starts a
          new one. Manage billing (Stripe's billing page) is on the summary card. */}
      {subscription.cancelAtPeriodEnd && !ended && (
        <div className="flex items-center justify-between rounded-lg border border-destructive/20 bg-destructive/5 p-4">
          <div>
            <p className="text-sm font-medium">
              {t('cancelsOn', {
                date: subscription.currentPeriodEnd
                  ? new Date(subscription.currentPeriodEnd).toLocaleDateString(locale, {
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })
                  : '',
              })}
            </p>
          </div>
          {canAdmin && (
            <Button variant="outline" size="sm" onClick={handleReactivate} disabled={loading}>
              {t('reactivate')}
            </Button>
          )}
        </div>
      )}
      {/* Cancelling is the admins', as changing the plan is: a quiet word at
          the bottom. A contract plan ends through us: the word says to contact us. */}
      {!(subscription.cancelAtPeriodEnd || !canAdmin || ended) && (
        <div className="flex justify-center border-t pt-4">
          {managed ? (
            <a
              href={CONTACT_SALES_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-slot="contact-to-cancel"
              className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Mail className="h-3.5 w-3.5" />
              {t('contactToChangeOrCancel')}
            </a>
          ) : (
            <button
              type="button"
              data-slot="cancel-subscription"
              className="rounded-sm text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-destructive hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              onClick={() => {
                trackCancelOpened(
                  { plan: currentPlanId, interval: currentInterval },
                  subscription.currentPeriodEnd,
                );
                setCancelOpen(true);
              }}
            >
              {t('cancelSubscription')}
            </button>
          )}
        </div>
      )}
      {/* Mounted outside the button's branch: it still sends the answer once
          the plan is cancelled. Admins only, as the button is. */}
      {canAdmin && (
        <CancelSubscriptionDialog
          open={cancelOpen}
          onOpenChange={setCancelOpen}
          currentPeriodEnd={subscription.currentPeriodEnd}
          onCancel={handleCancel}
        />
      )}
    </div>
  );
}
