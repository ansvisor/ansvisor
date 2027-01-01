'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { trackingValue } from '@/lib/billing/tracking-value';
import { AlertCircle, CheckCircle2, Minus, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CONTACT_SALES_URL, PLANS, type PlanId } from '@/config/plans';
import { usePlanContext } from '@/components/providers/plan-provider';
import { platformLabel } from '@/config/platform-labels';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import { MAX_PACKS_PER_SIZE, packCart, type PackCounts } from '@/lib/billing/content-estimate';
import {
  applyAddOnChange,
  previewAddOnChange,
  readPlanAddOns,
  type AddOnChangePreview,
  type AddOnChangeRefusal,
  type PlanAddOnsRead,
  type PlanAddOnsView,
} from '@/lib/actions/plan-add-ons';
import {
  askedForPacks,
  MAX_PER_SIZE,
  PACKS_ANCHOR,
  packsFor,
  simulationCart,
  type SimulationCounts,
} from '@/lib/simulation/packs';
import { cn } from '@/lib/utils';
import {
  ContentPackOptions,
  ContentPackPromise,
  ContentPackTerms,
  usePackNames,
} from '@/components/ai-usage/content-pack';
import { formatDate, formatPackPrice } from './add-ons-card';
import { BackToSimulation, SimulationPacksCard } from './simulation-packs-card';
import {
  currentSlotUnits,
  PlanSlotsCard,
  slotDiscounts,
  slotUnitsChanged,
  type SlotUnits,
} from './plan-slots-section';

/** How long the cart waits after a change before asking Stripe what is due today. */
const DUE_TODAY_DELAY_MS = 600;

/** Waits between looks for packs just paid for: Stripe tells us of them a moment after Pay. */
const PACKS_LOOK_MS = [1500, 2000, 3000, 5000, 10_000, 20_000];

/** The tier a deep link asks for: `?add=tracking` preselects the next one up. */
function askedForMoreTracking(): boolean {
  return (
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('add') === 'tracking'
  );
}

/**
 * Settings › Billing › add-ons (00546, 00564; mockup E): tracking slots per
 * platform, simulation packs (00840), extra brands and content packs (AI usage top-ups), each in its own card, and one
 * cart below them (Your add-ons) that lists what the plan will have and
 * charges it once. Review and pay asks Stripe what is due today
 * (previewAddOnChange); Pay applies it (applyAddOnChange). Admins of an
 * active plan buy; everyone else sees why they can't. Enterprise buys only
 * tracking slots. Shown whatever Chat's flag is.
 */
export function PlanAddOnsCard({
  onRead,
  onPlans,
}: {
  /** Opens Billing's plans, for a plan that has to change first. */
  onPlans?: () => void;
  /** Told each read's view (null when it failed), e.g. for the plan's answers line. */
  onRead?: (addOns: PlanAddOnsView | null) => void;
} = {}) {
  const t = useTranslations('settings.planAddOns');
  const [read, setRead] = useState<PlanAddOnsRead | undefined>(undefined);
  const [version, setVersion] = useState(0);
  // Sent here by the simulation, short of some: what the cart opens with, once.
  const [asked] = useState(() =>
    askedForPacks(typeof window === 'undefined' ? '' : window.location.search),
  );
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // What the last Pay did, kept here so it stays after the reload that
  // shows the new add-ons (the body remounts on it).
  const [notice, setNotice] = useState<AddOnsNotice | null>(null);
  /** Simulation packs were paid for with this many left: looked for until there are more. */
  const [bought, setBought] = useState<{ over: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void readPlanAddOns().then((next) => {
      if (cancelled) return;
      setRead(next);
      onRead?.(next.ok ? next.addOns : null);
    });
    return () => {
      cancelled = true;
    };
  }, [version, onRead]);

  useEffect(() => {
    if (!bought) return;
    let cancelled = false;
    void (async () => {
      for (const ms of PACKS_LOOK_MS) {
        await new Promise((resolve) => setTimeout(resolve, ms));
        if (cancelled) return;
        const next = await readPlanAddOns().catch(() => null);
        if (cancelled) return;
        if (next?.ok && (next.addOns.simulations?.packs?.left ?? 0) > bought.over) {
          // The cart stays as it is: only what the cards say is new.
          setRead(next);
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bought]);

  // Nothing until it's read, and nothing off the cloud.
  if (!read || (!read.ok && read.failure === 'not_cloud')) return null;

  return (
    <div id="plan-add-ons" className="scroll-mt-6 space-y-6">
      {read.ok ? (
        <PlanAddOnsBody
          key={version}
          asked={version ? { ...asked, need: null } : asked}
          onPlans={onPlans}
          addOns={read.addOns}
          onChange={reload}
          onBought={(over) => setBought({ over })}
          notice={notice}
          onNotice={setNotice}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t('title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">{t('readFailed')}</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** What the cart says after Pay: what changed, or why nothing did. */
export interface AddOnsNotice {
  kind: 'success' | 'error';
  title: string;
  lines: string[];
  /** Simulation packs were bought: the way back to the simulation goes with it. */
  simulations?: boolean;
}

function PlanAddOnsBody({
  asked,
  onPlans,
  addOns,
  onChange,
  onBought,
  notice,
  onNotice,
}: {
  asked: ReturnType<typeof askedForPacks>;
  onPlans?: () => void;
  addOns: PlanAddOnsView;
  onChange: () => void;
  /** Simulation packs were paid for, with `left` of earlier ones. */
  onBought: (left: number) => void;
  notice: AddOnsNotice | null;
  onNotice: (notice: AddOnsNotice | null) => void;
}) {
  const t = useTranslations('settings.planAddOns');
  const tContract = useTranslations('contractPlans');
  const tPack = useTranslations('contentPack');
  const tSimulations = useTranslations('settings.planAddOns.simulations');
  const packNames = usePackNames();
  const { contractPlan } = usePlanContext();
  const locale = intlLocaleOf(useLocale());
  const router = useRouter();
  const open = addOns.state === 'open';
  const slotsView = addOns.slots;
  const slotsOpen = slotsView?.state === 'open';
  const enterprise = addOns.state === 'enterprise';
  // Enterprise buys slots, extra brands and AI top-ups (00566); not the retired tiers.
  const buyOpen = open || (enterprise && addOns.buyState === 'open');
  const money = (cents: number) => formatPackPrice(cents, addOns.currency);
  const interval = addOns.interval;
  const per = (cents: number) => t('perInterval', { price: money(cents), interval });
  // An agency contract plan (00618) by its name, as Billing's summary names it.
  const planName =
    contractPlan && addOns.planId === 'enterprise'
      ? tContract(contractPlan)
      : addOns.planId in PLANS
        ? PLANS[addOns.planId as PlanId].name
        : addOns.planId;

  const [units, setUnits] = useState(() => {
    const now = addOns.current.trackingUnits;
    // A link asking for more tracking picks the next tier, only for one who can buy it.
    if (!open || !askedForMoreTracking()) return now;
    return addOns.tiers.find((tier) => tier.units > now && !tier.contactSales)?.units ?? now;
  });
  const [brands, setBrands] = useState(addOns.current.extraBrands);
  const [packCounts, setPackCounts] = useState<PackCounts>({});
  const simulationsView = addOns.simulations;
  const [simulationCounts, setSimulationCounts] = useState<SimulationCounts>(() =>
    simulationsView?.mode === 'buy' && buyOpen ? packsFor(simulationsView.sizes, asked.need) : {},
  );
  const [slotUnits, setSlotUnits] = useState<SlotUnits>(() =>
    slotsView ? currentSlotUnits(slotsView) : {},
  );
  const [preview, setPreview] = useState<Extract<AddOnChangePreview, { ok: true }> | null>(null);
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);

  // Reached by a link to these cards (?add=tracking, or #plan-add-ons): they
  // render after their read, past the browser's own jump, so scroll here.
  useEffect(() => {
    const { hash } = window.location;
    if (!askedForMoreTracking() && hash !== '#plan-add-ons' && hash !== `#${PACKS_ANCHOR}`) return;
    const packsCard = hash === `#${PACKS_ANCHOR}` && document.getElementById(PACKS_ANCHOR);
    (packsCard || document.getElementById('plan-add-ons'))?.scrollIntoView?.({ block: 'start' });
  }, []);

  const slotsChanged = !!slotsView && slotUnitsChanged(slotsView, slotUnits);
  const packs = packCart(addOns.topUps, packCounts);
  const setPacks = (multiplier: number, count: number) =>
    setPackCounts((now) => ({
      ...now,
      [multiplier]: Math.min(MAX_PACKS_PER_SIZE, Math.max(0, count)),
    }));
  const simulations = simulationCart(simulationsView?.sizes ?? [], simulationCounts);
  const setSimulations = (units: number, count: number) =>
    setSimulationCounts((now) => ({
      ...now,
      [units]: Math.min(MAX_PER_SIZE, Math.max(0, count)),
    }));
  /** One-time packs of either kind: paid in full, nothing to ask Stripe about. */
  const hasPacks = packs.count > 0 || simulations.units > 0;
  // What is charged for the rest of this period, and each period from the next renewal on.
  const planChanged =
    units !== addOns.current.trackingUnits || brands !== addOns.current.extraBrands || slotsChanged;
  const changed = planChanged || hasPacks;
  const packsAlone = hasPacks && !planChanged;
  // Something the plan has now goes down: only that leaves a credit.
  const lowered =
    units < addOns.current.trackingUnits ||
    brands < addOns.current.extraBrands ||
    (slotsView?.platforms ?? []).some((p) => (slotUnits[p.id] ?? 0) < p.units);
  const limits = { prompts: addOns.base.prompts + units, brands: addOns.base.brands + brands };
  // Never past what this plan buys by itself (the server refuses more too).
  const slotsWithin = (platform: string, next: number) =>
    Math.min(slotsView?.platforms.find((p) => p.id === platform)?.maxUnits ?? 0, Math.max(0, next));
  const setSlots = (platform: string, next: number) =>
    setSlotUnits((u) => ({ ...u, [platform]: slotsWithin(platform, next) }));
  const stepSlots = (platform: string, delta: number) =>
    setSlotUnits((u) => ({ ...u, [platform]: slotsWithin(platform, (u[platform] ?? 0) + delta) }));

  function undoAll() {
    setUnits(addOns.current.trackingUnits);
    setBrands(addOns.current.extraBrands);
    setPackCounts({});
    setSimulationCounts({});
    if (slotsView) setSlotUnits(currentSlotUnits(slotsView));
  }

  function refusal(answer: AddOnChangeRefusal): string {
    if (answer.failure === 'below_usage' && answer.inUse && answer.limits) {
      return t('errors.below_usage', {
        prompts: formatNumber(answer.inUse.prompts),
        brands: answer.inUse.brands,
        limitPrompts: formatNumber(answer.limits.prompts),
        limitBrands: answer.limits.brands,
      });
    }
    const base = t(`errors.${answer.failure}`);
    return answer.message ? `${base} ${answer.message}` : base;
  }

  const input = {
    trackingUnits: units,
    extraBrands: brands,
    packs: Object.fromEntries(packs.lines.map((l) => [l.pack.multiplier, l.count])),
    ...(simulations.units > 0 && {
      simulations: Object.fromEntries(simulations.lines.map((l) => [l.size.units, l.count])),
    }),
    // Only what can be bought: slots once they are open.
    ...(slotsOpen ? { slots: { ...slotUnits } } : {}),
  };

  // What Pay will charge today for the cart as it stands: asked from Stripe a
  // moment after the last change, so the button can say it before Review.
  // Content packs alone are their price, with nothing to ask.
  const inputKey = JSON.stringify(input);
  const canPreview = (open || slotsOpen || buyOpen) && changed;
  const [due, setDue] = useState<{ key: string; cents: number } | null>(null);
  useEffect(() => {
    if (!canPreview || packsAlone) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const answer = await previewAddOnChange(JSON.parse(inputKey) as typeof input);
        if (!cancelled && answer.ok) {
          setDue({ key: inputKey, cents: Math.max(0, answer.dueTodayCents) });
        }
      } catch {
        // Review and pay asks again and says what went wrong.
      }
    }, DUE_TODAY_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inputKey, canPreview, packsAlone]);
  const dueToday = !canPreview
    ? null
    : packsAlone
      ? packs.cents + simulations.cents
      : due?.key === inputKey
        ? due.cents
        : null;

  // "Nothing was changed or charged" holds for every refusal but one:
  // unconfirmed, where Pay reached Stripe and its answer was lost, so it may
  // have charged. That one says so and sends to Billing before a retry.
  const failed = (answer: AddOnChangeRefusal) => {
    const text = refusal(answer);
    const title =
      answer.failure === 'unconfirmed' ? t('notice.unconfirmedTitle') : t('notice.failedTitle');
    const next: AddOnsNotice = { kind: 'error', title, lines: [text] };
    onNotice(next);
    toast.error(next.title, { description: text });
  };

  async function review() {
    onNotice(null);
    setBusy('preview');
    const answer = await previewAddOnChange(input);
    setBusy(null);
    if (answer.ok) setPreview(answer);
    else failed(answer);
  }

  /** What this cart adds and removes, in words, before it's paid. */
  function changeLines(dueTodayCents: number): AddOnsNotice {
    const added: string[] = [];
    const removed: string[] = [];
    for (const p of slotsView?.platforms ?? []) {
      const diff = ((slotUnits[p.id] ?? 0) - p.units) * p.unitSlots;
      if (!diff) continue;
      const item = t('notice.slots', {
        slots: formatNumber(Math.abs(diff)),
        platform: platformLabel(p.id),
      });
      (diff > 0 ? added : removed).push(item);
    }
    const brandDiff = brands - addOns.current.extraBrands;
    if (brandDiff) {
      (brandDiff > 0 ? added : removed).push(t('notice.brands', { count: Math.abs(brandDiff) }));
    }
    if (units !== addOns.current.trackingUnits) {
      (units > addOns.current.trackingUnits ? added : removed).push(t('tracking.title'));
    }
    added.push(...packs.lines.map((l) => packNames.counted(l.pack.multiplier, l.count)));
    added.push(
      ...simulations.lines.map((l) =>
        l.count > 1
          ? tSimulations('counted', { count: l.size.units, times: l.count })
          : tSimulations('size', { count: l.size.units }),
      ),
    );
    const lines = [
      ...(added.length ? [t('notice.added', { items: added.join(', ') })] : []),
      ...(removed.length ? [t('notice.removed', { items: removed.join(', ') })] : []),
      ...(dueTodayCents > 0 ? [t('notice.charged', { price: money(dueTodayCents) })] : []),
      ...(packs.count > 0 ? [t('notice.topUpNote')] : []),
      ...(simulations.units > 0 ? [tSimulations('note')] : []),
    ];
    return {
      kind: 'success',
      title:
        simulations.units > 0 && added.length === simulations.lines.length
          ? tSimulations('added', { count: simulations.units })
          : added.length
            ? t('notice.paidTitle')
            : t('notice.savedTitle'),
      lines,
      simulations: simulations.units > 0,
    };
  }

  async function pay() {
    if (!preview) return;
    const done = changeLines(Math.max(0, preview.dueTodayCents));
    setBusy('apply');
    const answer = await applyAddOnChange({ ...input, prorationDate: preview.prorationDate });
    setBusy(null);
    setPreview(null);
    if (!answer.ok) {
      failed(answer);
      // It may have gone through: read the add-ons and invoices again, so
      // what Stripe did shows (the notice stays across the reload).
      if (answer.failure === 'unconfirmed') {
        router.refresh();
        onChange();
      }
      return;
    }
    onNotice(done);
    toast.success(done.title, { description: done.lines.join(' ') });
    setPackCounts({});
    setSimulationCounts({});
    if (simulations.units > 0) onBought(simulationsView?.packs?.left ?? 0);
    router.refresh();
    onChange();
  }

  // Enterprise with no slots on sale: nothing here it can buy, so nothing shows.
  if (
    enterprise &&
    !slotsView &&
    !simulationsView &&
    addOns.brandPriceCents == null &&
    !addOns.topUps.length
  ) {
    return null;
  }

  const renews = addOns.renewsOn ? formatDate(addOns.renewsOn, locale) : null;
  const shownState = enterprise ? addOns.buyState : addOns.state;
  // Extra tracking tiers are retired (00564): shown only to a workspace that still holds one.
  const showTiers = !enterprise && (addOns.tiers.length > 0 || addOns.current.trackingUnits > 0);
  const discounts = slotsView ? slotDiscounts(slotsView, slotUnits, interval) : null;

  // The cart: what the plan will have, line by line, each with its price.
  const slotLines = (slotsView?.platforms ?? []).filter((p) => (slotUnits[p.id] ?? 0) > 0);
  const slotsCents = discounts ? discounts.picked.listCents - discounts.picked.discountCents : 0;
  const tier = addOns.tiers.find((x) => x.units === units);
  const totalCents =
    (addOns.planPriceCents ?? 0) +
    slotsCents +
    (tier?.priceCents ?? 0) +
    brands * (addOns.brandPriceCents ?? 0);
  const canBuy = open || slotsOpen || buyOpen;
  // What the slots picked give: shown once they change.
  const pickedValue = slotsChanged ? trackingValue(addOns, slotUnits) : null;

  return (
    <>
      {/* The cards on the left, the cart beside them on wide screens (under
          them, kept in view at the bottom, on narrower ones). */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
        <div className="min-w-0 space-y-6">
          {shownState !== 'open' && (
            <p
              className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
              data-slot="plan-add-ons-state"
            >
              {t(`states.${shownState}`)}
            </p>
          )}

          {slotsView && (
            <PlanSlotsCard
              view={slotsView}
              planName={planName}
              interval={interval}
              currency={addOns.currency}
              units={slotUnits}
              onUnits={setSlots}
              onStep={stepSlots}
              disabled={!slotsOpen}
            />
          )}

          {simulationsView && (
            <SimulationPacksCard
              view={simulationsView}
              planName={planName}
              currency={addOns.currency}
              counts={simulationCounts}
              onCount={setSimulations}
              onPlans={onPlans}
              disabled={!buyOpen}
              from={asked.from}
            />
          )}

          {/* Extra tracking: one tier, None to remove it (retired; held ones only). */}
          {showTiers && (
            <Card>
              <CardHeader>
                <CardTitle>{t('tracking.title')}</CardTitle>
                <CardDescription>{t('tracking.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <div
                  role="radiogroup"
                  aria-label={t('tracking.label')}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                >
                  {[{ units: 0, priceCents: 0, contactSales: false }, ...addOns.tiers].map(
                    (option) => {
                      const selected = units === option.units;
                      if (option.contactSales && option.units !== addOns.current.trackingUnits) {
                        return (
                          <a
                            key={option.units}
                            href={CONTACT_SALES_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm text-muted-foreground hover:bg-accent"
                          >
                            <span>{t('tracking.tier', { units: formatNumber(option.units) })}</span>
                            <span className="text-xs font-medium">
                              {t('tracking.contactSales')}
                            </span>
                          </a>
                        );
                      }
                      return (
                        <button
                          key={option.units}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={!open}
                          onClick={() => setUnits(option.units)}
                          className={cn(
                            'flex items-center justify-between rounded-lg border px-3 py-2 text-start text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                            selected ? 'border-foreground bg-accent' : 'hover:bg-accent',
                          )}
                        >
                          <span className="font-medium">
                            {option.units
                              ? t('tracking.tier', { units: formatNumber(option.units) })
                              : t('tracking.none')}
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {option.units
                              ? t('tracking.price', { price: money(option.priceCents), interval })
                              : money(0)}
                          </span>
                        </button>
                      );
                    },
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Content pack: an AI usage top-up, one payment for this billing month. */}
          {addOns.topUps.length > 0 && (
            <Card>
              <CardHeader>
                <ContentPackPromise title={<CardTitle>{tPack('title')}</CardTitle>} />
              </CardHeader>
              <CardContent className="space-y-4">
                <ContentPackOptions
                  topUps={addOns.topUps}
                  currency={addOns.currency}
                  // None is in the cart until asked for, as the cart is paid as one.
                  counts={packCounts}
                  disabled={!buyOpen}
                  onCount={setPacks}
                />
                <ContentPackTerms until={addOns.packsUntil} />
              </CardContent>
            </Card>
          )}

          {/* Extra brands: a count. */}
          {addOns.brandPriceCents != null && (
            <Card>
              <CardHeader>
                <CardTitle>{t('brands.title')}</CardTitle>
                <CardDescription>
                  {t('brands.description', { price: money(addOns.brandPriceCents), interval })}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm">
                  {t.rich('brands.limit', {
                    base: addOns.base.brands,
                    limit: limits.brands,
                    b: (chunks) => <b>{chunks}</b>,
                  })}
                </span>
                <div className="inline-flex items-center rounded-lg border">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('brands.fewer')}
                    disabled={!buyOpen || brands === 0}
                    onClick={() => setBrands((b) => Math.max(0, b - 1))}
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="min-w-16 px-2 text-center text-sm tabular-nums">
                    {t('brands.count', { count: brands })}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('brands.more')}
                    disabled={!buyOpen}
                    onClick={() => setBrands((b) => b + 1)}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Your add-ons: one cart, one charge, Review and pay once. */}
        <section
          data-slot="add-ons-cart"
          aria-label={t('cart.title')}
          className="sticky bottom-3 z-10 overflow-hidden rounded-xl border bg-card shadow-lg xl:top-4 xl:bottom-auto xl:shadow-sm"
        >
          <div className="flex items-center justify-between border-b px-4 py-3">
            <span className="font-semibold">{t('cart.title')}</span>
            <span className="text-xs text-muted-foreground">{t('cart.onePayment')}</span>
          </div>
          <div className="space-y-3 p-4">
            <ul className="max-h-[38vh] divide-y overflow-y-auto rounded-lg border text-sm">
              <CartLine
                label={t('cart.plan', { plan: planName })}
                sub={t('cart.planSub')}
                price={addOns.planPriceCents != null ? per(addOns.planPriceCents) : ''}
                muted
              />
              {slotLines.map((p) => {
                const picked = slotUnits[p.id] ?? 0;
                const label = platformLabel(p.id);
                const slots = formatNumber(picked * p.unitSlots);
                return (
                  <CartLine
                    key={p.id}
                    label={t('cart.slots', { platform: label })}
                    sub={
                      picked !== p.units && p.units > 0 ? (
                        <>
                          <s>{formatNumber(p.units * p.unitSlots)}</s> →{' '}
                          {t('cart.slotsCount', { slots })}
                        </>
                      ) : (
                        t('cart.slotsCount', { slots })
                      )
                    }
                    price={per(p.unitCents * picked)}
                    onFewer={slotsOpen ? () => stepSlots(p.id, -1) : undefined}
                    onMore={slotsOpen ? () => stepSlots(p.id, 1) : undefined}
                    moreDisabled={picked >= p.maxUnits}
                    onRemove={slotsOpen ? () => setSlots(p.id, 0) : undefined}
                    names={{
                      fewer: t('slots.fewer', { platform: label }),
                      more: t('slots.more', { platform: label }),
                      remove: t('cart.remove', { item: t('cart.slots', { platform: label }) }),
                    }}
                  />
                );
              })}
              {discounts &&
              slotLines.length > 0 &&
              discounts.picked.percentOff < discounts.now.percentOff ? (
                <li className="px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                  {t('cart.discountDrops', {
                    from: discounts.now.percentOff,
                    to: discounts.picked.percentOff,
                  })}
                </li>
              ) : discounts && slotLines.length > 0 && discounts.picked.percentOff > 0 ? (
                <CartLine
                  label={t('dialog.volumeDiscount', { percent: discounts.picked.percentOff })}
                  price={`−${per(discounts.picked.discountCents)}`}
                />
              ) : null}
              {showTiers && units > 0 && (
                <CartLine
                  label={t('tracking.title')}
                  sub={t('tracking.tier', { units: formatNumber(units) })}
                  price={tier ? per(tier.priceCents) : ''}
                  onRemove={open ? () => setUnits(0) : undefined}
                  names={{ remove: t('cart.remove', { item: t('tracking.title') }) }}
                />
              )}
              {brands > 0 && addOns.brandPriceCents != null && (
                <CartLine
                  label={t('brands.title')}
                  sub={t('cart.brands', { count: brands, price: per(addOns.brandPriceCents) })}
                  price={per(addOns.brandPriceCents * brands)}
                  onFewer={buyOpen ? () => setBrands((b) => Math.max(0, b - 1)) : undefined}
                  onMore={buyOpen ? () => setBrands((b) => b + 1) : undefined}
                  onRemove={buyOpen ? () => setBrands(0) : undefined}
                  names={{
                    fewer: t('brands.fewer'),
                    more: t('brands.more'),
                    remove: t('cart.remove', { item: t('brands.title') }),
                  }}
                />
              )}
              {packs.lines.map(({ pack, count, cents }) => {
                const name = packNames.full(pack.multiplier);
                const size = packNames.size(pack.multiplier);
                return (
                  <CartLine
                    key={pack.multiplier}
                    label={packNames.counted(pack.multiplier, count)}
                    sub={tPack('until', { date: formatDate(addOns.packsUntil, locale) })}
                    price={t('topUp.once', { price: money(cents) })}
                    onFewer={() => setPacks(pack.multiplier, count - 1)}
                    onMore={() => setPacks(pack.multiplier, count + 1)}
                    moreDisabled={count >= MAX_PACKS_PER_SIZE}
                    onRemove={() => setPacks(pack.multiplier, 0)}
                    names={{
                      fewer: tPack('fewer', { pack: size }),
                      more: tPack('more', { pack: size }),
                      remove: t('cart.remove', { item: name }),
                    }}
                  />
                );
              })}
              {simulations.lines.map(({ size: { units: each }, count, cents }) => (
                <CartLine
                  key={`simulations-${each}`}
                  label={
                    count > 1
                      ? tSimulations('counted', { count: each, times: count })
                      : tSimulations('size', { count: each })
                  }
                  sub={tSimulations('lineSub')}
                  price={t('topUp.once', { price: money(cents) })}
                  onFewer={() => setSimulations(each, count - 1)}
                  onMore={() => setSimulations(each, count + 1)}
                  moreDisabled={count >= MAX_PER_SIZE}
                  onRemove={() => setSimulations(each, 0)}
                  names={{
                    fewer: tSimulations('fewer', { count: each }),
                    more: tSimulations('more', { count: each }),
                    remove: t('cart.remove', { item: tSimulations('size', { count: each }) }),
                  }}
                />
              ))}
            </ul>
            <div className="flex flex-wrap items-end justify-between gap-3 xl:flex-col xl:items-stretch">
              <div className="space-y-0.5 text-sm">
                <div>
                  {t.rich('cart.total', {
                    price: per(totalCents),
                    interval,
                    b: (chunks) => <strong className="tabular-nums">{chunks}</strong>,
                  })}
                  {changed && (
                    <button
                      type="button"
                      onClick={undoAll}
                      className="ms-2 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    >
                      {t('cart.undoAll')}
                    </button>
                  )}
                </div>
                {pickedValue && (
                  <div className="text-muted-foreground tabular-nums">
                    {t('value.cart', {
                      answers: formatNumber(pickedValue.answersPerMonth),
                      price: money(pickedValue.centsPer1000),
                    })}
                  </div>
                )}
                <div className="text-muted-foreground">
                  {dueToday != null
                    ? t.rich(
                        packsAlone
                          ? 'cart.dueTodayPacks'
                          : hasPacks
                            ? 'cart.dueTodayMixed'
                            : renews
                              ? 'cart.dueTodayUntil'
                              : 'cart.dueTodayAmount',
                        {
                          price: money(dueToday),
                          date: renews ?? '',
                          interval,
                          b: (chunks) => (
                            <strong className="tabular-nums text-foreground">{chunks}</strong>
                          ),
                        },
                      )
                    : t('cart.dueToday')}
                </div>
              </div>
              <Button onClick={review} disabled={!canBuy || !changed || busy != null}>
                {busy === 'preview'
                  ? t('reviewing')
                  : dueToday != null
                    ? t('reviewPrice', { price: money(dueToday) })
                    : t('review')}
              </Button>
            </div>
            {notice && (
              <div
                role={notice.kind === 'error' ? 'alert' : 'status'}
                data-slot="add-ons-notice"
                className={cn(
                  'flex items-start gap-2 rounded-lg border px-3 py-2 text-sm',
                  notice.kind === 'success'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                    : 'border-red-500/30 bg-red-500/10 text-red-900 dark:text-red-200',
                )}
              >
                {notice.kind === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-medium">{notice.title}</p>
                  {notice.lines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  {notice.simulations && (
                    <div className="pt-1">
                      <BackToSimulation from={asked.from ?? 'people'} />
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={t('notice.dismiss')}
                  onClick={() => onNotice(null)}
                  className="rounded-md p-0.5 opacity-70 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      <Dialog open={preview != null} onOpenChange={(next) => !next && setPreview(null)}>
        {preview && (
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t('dialog.title')}</DialogTitle>
              {lowered && <DialogDescription>{t('dialog.credit')}</DialogDescription>}
            </DialogHeader>
            <ul className="divide-y rounded-lg border text-sm">
              {/* One-time packs alone change nothing of the plan. */}
              {slotsView?.platforms
                .filter((p) => !packsAlone && ((slotUnits[p.id] ?? 0) !== p.units || p.units > 0))
                .map((p) => (
                  <li key={p.id} className="flex justify-between gap-2 px-3 py-2">
                    <span>{t('dialog.slots', { platform: platformLabel(p.id) })}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {t('dialog.slotsValue', {
                        slots: formatNumber(preview.slots[p.id] ?? 0),
                        extra: formatNumber((slotUnits[p.id] ?? 0) * p.unitSlots),
                      })}
                    </span>
                  </li>
                ))}
              {preview.slotsPrice.discountCents > 0 && (
                <li className="flex justify-between gap-2 px-3 py-2">
                  <span>
                    {t('dialog.volumeDiscount', { percent: preview.slotsPrice.percentOff })}
                  </span>
                  <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    {t('dialog.discountValue', {
                      off: money(preview.slotsPrice.discountCents),
                      interval: preview.interval,
                    })}
                  </span>
                </li>
              )}
              {showTiers && !packsAlone && (
                <li className="flex justify-between gap-2 px-3 py-2">
                  <span>{t('dialog.tracking')}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {units
                      ? t('tracking.tier', { units: formatNumber(units) })
                      : t('dialog.trackingNone')}
                  </span>
                </li>
              )}
              {(addOns.brandPriceCents != null || !enterprise) && !packsAlone && (
                <li className="flex justify-between gap-2 px-3 py-2">
                  <span>{t('brands.title')}</span>
                  <span className="text-muted-foreground">
                    {t('dialog.brands', { count: brands })}
                  </span>
                </li>
              )}
              {packs.lines.map(({ pack, count, cents }) => (
                <li key={pack.multiplier} className="flex justify-between gap-2 px-3 py-2">
                  <span>{packNames.counted(pack.multiplier, count)}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {t('topUp.once', { price: money(cents) })}
                  </span>
                </li>
              ))}
              {simulations.lines.map(({ size, count, cents }) => (
                <li
                  key={`simulations-${size.units}`}
                  className="flex justify-between gap-2 px-3 py-2"
                >
                  <span>
                    {count > 1
                      ? tSimulations('counted', { count: size.units, times: count })
                      : tSimulations('size', { count: size.units })}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {t('topUp.once', { price: money(cents) })}
                  </span>
                </li>
              ))}
              {!enterprise && !packsAlone && (
                <li className="flex justify-between gap-2 px-3 py-2">
                  <span>{t('dialog.newLimits')}</span>
                  <span className="text-muted-foreground">
                    {t('summary', {
                      prompts: formatNumber(preview.limits.prompts),
                      brands: preview.limits.brands,
                    })}
                  </span>
                </li>
              )}
            </ul>
            {preview.slotsWaiting.length > 0 && (
              <div
                className="space-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                data-slot="slots-waiting"
              >
                {preview.slotsWaiting.map((w) => (
                  <p key={w.platform}>
                    {t('dialog.slotsWaiting', {
                      platform: platformLabel(w.platform),
                      count: formatNumber(w.inUse - w.limit),
                    })}
                  </p>
                ))}
              </div>
            )}
            <div className="space-y-1 text-sm">
              <div className="flex justify-between gap-2">
                <span>{t('dialog.dueToday')}</span>
                <strong className="tabular-nums">
                  {money(Math.max(0, preview.dueTodayCents))}
                </strong>
              </div>
              <p className="text-xs text-muted-foreground">
                {t(
                  packsAlone
                    ? 'dialog.dueTodayPacks'
                    : hasPacks
                      ? 'dialog.dueTodayNote'
                      : 'dialog.dueTodayPlan',
                )}
              </p>
              <div className="flex justify-between gap-2">
                <span>{t('dialog.total')}</span>
                <span className="tabular-nums">
                  {t('dialog.totalValue', {
                    price: money(preview.totalCents),
                    interval: preview.interval,
                  })}
                </span>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setPreview(null)} disabled={busy != null}>
                {t('dialog.cancel')}
              </Button>
              <Button onClick={pay} disabled={busy != null}>
                {busy === 'apply'
                  ? t('dialog.processing')
                  : preview.dueTodayCents > 0
                    ? t('dialog.pay', { price: money(preview.dueTodayCents) })
                    : t('dialog.confirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

/** One cart line: what the plan will have and its price, with − / + and × where it can change. */
function CartLine({
  label,
  sub,
  price,
  onFewer,
  onMore,
  moreDisabled,
  onRemove,
  names,
  muted,
}: {
  label: string;
  sub?: ReactNode;
  price: string;
  /** Shown for context only: already paid, not added by this cart. */
  muted?: boolean;
  onFewer?: () => void;
  onMore?: () => void;
  /** As many as one payment takes. */
  moreDisabled?: boolean;
  onRemove?: () => void;
  names?: { fewer?: string; more?: string; remove?: string };
}) {
  return (
    <li
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2',
        muted && 'bg-muted/40 text-muted-foreground',
      )}
    >
      <div className="min-w-0 flex-[1_1_8rem]">
        <div>{label}</div>
        {sub && <div className="text-xs tabular-nums text-muted-foreground">{sub}</div>}
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-2">
        {onFewer && onMore && (
          <span className="inline-flex items-center rounded-md border">
            <button
              type="button"
              aria-label={names?.fewer}
              onClick={onFewer}
              className="h-6 w-6 text-sm hover:bg-accent"
            >
              −
            </button>
            <button
              type="button"
              aria-label={names?.more}
              onClick={onMore}
              disabled={moreDisabled}
              className="h-6 w-6 text-sm hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              +
            </button>
          </span>
        )}
        <span className="min-w-[84px] text-end tabular-nums">{price}</span>
        {onRemove ? (
          <button
            type="button"
            aria-label={names?.remove}
            title={names?.remove}
            onClick={onRemove}
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <span className="w-6" />
        )}
      </div>
    </li>
  );
}
