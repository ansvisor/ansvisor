'use client';

import { CheckoutCanceledNote } from '@/components/billing/checkout-canceled-note';
import { AddCardResultNote } from '@/components/billing/add-card-result-note';
import { ContactUs, OfferPlans } from '@/components/billing/offer-plans';
import { AgencyPendingNote, OfferPendingNote } from '@/components/settings/agency-plan-cards';
import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PlanSwitcher } from '@/components/settings/plan-switcher';
import { InvoiceList } from '@/components/settings/invoice-list';
import { AiUsageCard } from '@/components/settings/ai-usage-card';
import { PLAN_STARTED_EVENT } from '@/lib/billing/plan-started';
import { AddOnsCard } from '@/components/settings/add-ons-card';
import { PlanAddOnsCard } from '@/components/settings/plan-add-ons-card';
import { TrackingValueLine } from '@/components/settings/tracking-value-line';
import type { PlanAddOnsView } from '@/lib/actions/plan-add-ons';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { createClient } from '@/lib/supabase/client';
import { PLANS, type PlanId } from '@/config/plans';
import { subscriptionEnded } from '@/lib/billing/plan-purchase';
import { intlLocaleOf } from '@/lib/format';
import { PACKS_ANCHOR } from '@/lib/simulation/packs';
import { CHECKOUT_CANCELED_PARAM, CHECKOUT_CANCELED_VALUE } from '@/lib/billing/checkout-canceled';
import { useBillingPortal } from './use-billing-portal';

interface SubscriptionData {
  planId: string;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  priceAmount: number | null;
  interval: string | null;
}

function statusVariant(status: string) {
  switch (status) {
    case 'active':
      return 'default' as const;
    case 'trialing':
      return 'secondary' as const;
    case 'past_due':
      return 'destructive' as const;
    case 'canceled':
      return 'destructive' as const;
    default:
      return 'outline' as const;
  }
}

/** The subscription's status in the interface language; an unknown one as Stripe names it. */
const STATUS_KEYS: Record<string, string> = {
  active: 'active',
  trialing: 'trialing',
  past_due: 'pastDue',
  canceled: 'canceled',
};

function statusLabel(status: string, t: (key: string) => string) {
  const key = STATUS_KEYS[status];
  return key ? t(`billingStatus.${key}`) : status;
}

/** Billing's views under the summary card. */
const BILLING_TABS = ['plans', 'addons', 'invoices'] as const;
type BillingTab = (typeof BILLING_TABS)[number];

/** The address's `?view=`, which keeps the view picked across a reload. */
const VIEW_PARAM = 'view';

/**
 * The view an address asks for: its own `?view=`, else the one a link means
 * (back from a checkout left without paying: Plans; the add-ons' links and
 * a pack paid for: Add-ons). Null when it names none.
 */
function linkedTab(): BillingTab | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const view = params.get(VIEW_PARAM);
  if (BILLING_TABS.includes(view as BillingTab)) return view as BillingTab;
  if (params.get(CHECKOUT_CANCELED_PARAM) === CHECKOUT_CANCELED_VALUE) return 'plans';
  const hash = window.location.hash;
  if (
    params.get('add') === 'tracking' ||
    params.get('add_on') === 'paid' ||
    hash === '#plan-add-ons' ||
    hash === `#${PACKS_ANCHOR}` ||
    hash === '#add-ons'
  ) {
    return 'addons';
  }
  return null;
}

export function BillingSection() {
  const t = useTranslations('settings');
  const tOffer = useTranslations('planOffer');
  const locale = useLocale();
  // Whether the workspace ever had a Stripe subscription, from the layout.
  const { neverSubscribed } = useDemoBrand();
  // The organization's own plan: the demo brand's Growth is only how it is shown.
  const { ownPlanId: contextPlanId, contractPlan, offer, boughtOffer, handOver } = usePlanContext();
  const tHandOver = useTranslations('handOver.offer');
  const tContract = useTranslations('contractPlans');
  const [subscription, setSubscription] = useState<SubscriptionData | null>(null);
  // For a new subscription's Checkout, once the old one has ended.
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Plan changes made on this page: each has the AI usage card read again,
  // since a trial bought starts a new period with its usage at 0.
  const [planChanges, setPlanChanges] = useState(0);
  // The add-ons card's read, for the plan's answers and price per 1,000.
  const [addOnsView, setAddOnsView] = useState<PlanAddOnsView | null>(null);
  // Manage billing: Stripe's billing page.
  const { handleOpenPortal, portalLoading } = useBillingPortal();
  // The view under the summary card: the one picked, else the one the address
  // asks for, else Plans, the first. All three stay mounted, so each reads as
  // it did on one page.
  const [linked, setLinked] = useState<BillingTab | null>(null);
  const [picked, setPicked] = useState<BillingTab | null>(null);
  const [invoiceCount, setInvoiceCount] = useState<number | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Read here, not while rendering: a link within the app renders this page
    // before the address is the new one.
    const asked = linkedTab();
    async function loadSubscription() {
      try {
        // First: load org data directly from Supabase (reliable, no API route auth issues)
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data: profile } = await supabase
          .from('profiles')
          .select('organization_id')
          .eq('id', user.id)
          .single();

        if (!profile?.organization_id) return;
        setOrganizationId(profile.organization_id);

        const { data: org } = await supabase
          .from('organizations')
          .select('plan, subscription_status, subscription_ends_at')
          .eq('id', profile.organization_id)
          .single();

        if (!org) return;

        const plan = PLANS[(org.plan as PlanId) ?? 'starter'] ?? PLANS.starter;

        setSubscription({
          planId: org.plan ?? 'starter',
          status: (org.subscription_status as string) ?? 'active',
          currentPeriodEnd: (org.subscription_ends_at as string) ?? null,
          cancelAtPeriodEnd: false,
          priceAmount: plan.pricing?.monthly ?? null,
          interval: 'month',
        });

        // Then: try to enrich with live Stripe data (cancel status etc.)
        const res = await fetch('/api/stripe/subscription');
        if (res.ok) {
          const stripeData = await res.json();
          if (stripeData && !stripeData.error) {
            setSubscription(stripeData);
          }
        }
      } catch {
        // If everything fails, use context planId as last resort
        const plan = PLANS[contextPlanId] ?? PLANS.starter;
        setSubscription({
          planId: contextPlanId,
          status: 'active',
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          priceAmount: plan.pricing?.monthly ?? null,
          interval: 'month',
        });
      } finally {
        setLinked((now) => asked ?? now);
        setLoading(false);
      }
    }

    loadSubscription();
  }, [contextPlanId]);

  // A trial's plan started from the AI usage band or card (Start my plan
  // now): the plan card shows it, and the AI usage card reads it again.
  useEffect(() => {
    const onStarted = (event: Event) => {
      const started = (event as CustomEvent<SubscriptionData>).detail;
      if (started?.planId) setSubscription(started);
      setPlanChanges((n) => n + 1);
    };
    window.addEventListener(PLAN_STARTED_EVENT, onStarted);
    return () => window.removeEventListener(PLAN_STARTED_EVENT, onStarted);
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-4 w-48" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!subscription) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('billing')}</CardTitle>
          <CardDescription>{t('billingDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{t('noSubscription')}</p>
        </CardContent>
      </Card>
    );
  }

  const plan = PLANS[subscription.planId as PlanId] ?? PLANS.starter;
  const ended = subscriptionEnded(subscription.status);
  // No plan was ever started: no plan to name, and the cards offer the free
  // trial beside Buy now. (An Enterprise plan set up without Stripe is active.)
  const noPlanYet = ended && neverSubscribed;
  const asked: BillingTab = picked ?? linked ?? 'plans';
  // An account staff offer its own plans adds to them with us.
  const tab: BillingTab = offer && asked === 'addons' ? 'plans' : asked;
  // Choosing a plan, or changing it.
  const planTitle = noPlanYet
    ? tOffer('chooseHowToStart')
    : ended
      ? t('choosePlanTitle')
      : t('changePlan');

  function showTab(next: BillingTab) {
    setPicked(next);
    // The view picked, in the address: a reload opens it again.
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(VIEW_PARAM, next);
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // The view still changes; only a reload would open the first one.
    }
  }

  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(intlLocaleOf(locale), {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

  return (
    <div className="space-y-6">
      {/* Back from adding a card to a trial without one: how it went. */}
      <AddCardResultNote />
      {/* Back from an agency plan's Checkout not confirmed yet (a bank debit). */}
      <AgencyPendingNote />
      <OfferPendingNote />
      {/* The plan, this period's AI usage and the two actions, in one card. */}
      <section
        aria-label={t('currentPlan')}
        data-slot="plan-summary"
        className="flex flex-wrap items-start gap-x-8 gap-y-6 rounded-xl border bg-card p-5"
      >
        <div className="min-w-[220px] flex-1 space-y-2">
          <h2 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
            {t('currentPlan')}
          </h2>
          {noPlanYet ? (
            <div className="space-y-1">
              <p className="text-xl font-semibold">{t('noPlanYet')}</p>
              <p className="text-sm text-muted-foreground">{t('noPlanYetHint')}</p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xl font-semibold">
                {/* An agency contract plan (00618) is named, not Enterprise. */}
                {contractPlan && subscription.planId === 'enterprise'
                  ? tContract(contractPlan)
                  : handOver?.access === 'trial'
                    ? tHandOver('trial')
                    : (boughtOffer?.name ?? plan.name)}
              </span>
              <Badge variant={statusVariant(subscription.status)}>
                {statusLabel(subscription.status, t)}
              </Badge>
            </div>
          )}

          {!noPlanYet &&
            (subscription.priceAmount != null || (subscription.currentPeriodEnd && !ended)) && (
              <p className="text-sm text-muted-foreground">
                {subscription.priceAmount != null && (
                  <span className="font-semibold text-foreground tabular-nums">
                    ${subscription.priceAmount}/
                    {subscription.interval === 'year' ? t('year') : t('month')}
                  </span>
                )}
                {subscription.priceAmount != null &&
                  subscription.currentPeriodEnd &&
                  !ended &&
                  ' · '}
                {subscription.currentPeriodEnd &&
                  !ended &&
                  (subscription.cancelAtPeriodEnd
                    ? t('cancelsOn', { date: date(subscription.currentPeriodEnd) })
                    : t(subscription.status === 'trialing' ? 'trialEndsOn' : 'renewsOn', {
                        date: date(subscription.currentPeriodEnd),
                      }))}
              </p>
            )}

          {addOnsView && !noPlanYet && !ended && <TrackingValueLine addOns={addOnsView} />}
        </div>

        <div className="min-w-[240px] flex-1">
          <AiUsageCard key={planChanges} />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              showTab('plans');
              tabsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
            }}
          >
            {offer && !ended ? tHandOver('see') : planTitle}
          </Button>
          <Button
            variant="outline"
            onClick={handleOpenPortal}
            disabled={portalLoading}
            title={t('manageBillingHint')}
          >
            {portalLoading ? t('processing') : t('manageBilling')}
            <ExternalLink className="ms-2 h-4 w-4" />
          </Button>
        </div>
      </section>

      <Tabs
        ref={tabsRef}
        value={tab}
        onValueChange={(next) => showTab(next as BillingTab)}
        className="scroll-mt-6 gap-5"
      >
        <TabsList variant="area" aria-label={t('billingTabs.label')}>
          <TabsTrigger value="plans">{t('billingTabs.plans')}</TabsTrigger>
          {!offer && <TabsTrigger value="addons">{t('billingTabs.addOns')}</TabsTrigger>}
          <TabsTrigger value="invoices">
            {t('billingTabs.invoices')}
            {invoiceCount != null && invoiceCount > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">{invoiceCount}</span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* Choosing a plan, or changing it, and cancelling. */}
        <TabsContent value="plans" keepMounted className="space-y-4">
          {ended && <h2 className="text-lg font-semibold">{planTitle}</h2>}
          <CheckoutCanceledNote />
          {offer ? (
            boughtOffer && !ended ? (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-5 text-sm">
                <p className="min-w-0 flex-1">{tHandOver('change')}</p>
                <ContactUs />
              </div>
            ) : (
              <OfferPlans offer={offer} />
            )
          ) : (
            <PlanSwitcher
              subscription={subscription}
              onUpdate={(data) => {
                setSubscription({ ...subscription, ...data });
                setPlanChanges((n) => n + 1);
              }}
              organizationId={organizationId}
              trialOffered={noPlanYet}
            />
          )}
        </TabsContent>

        {/* Growth's extra tracking, brands and AI top-ups (00546), one cart;
            then the AI credit and storage packs (CHAT-18): nothing while Chat is off. */}
        {!offer && (
          <TabsContent value="addons" keepMounted className="space-y-6">
            <PlanAddOnsCard
              key={`plan-add-ons-${planChanges}`}
              onRead={setAddOnsView}
              onPlans={() => {
                showTab('plans');
                tabsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
              }}
            />
            <AddOnsCard />
          </TabsContent>
        )}

        <TabsContent value="invoices" keepMounted>
          <Card>
            <CardHeader>
              <CardTitle>{t('invoices')}</CardTitle>
            </CardHeader>
            <CardContent>
              <InvoiceList onCount={setInvoiceCount} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
