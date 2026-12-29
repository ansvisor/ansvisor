'use client';

import { useTranslations } from 'next-intl';
import { ExternalLink, Info, Undo2 } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { platformLabel } from '@/config/platform-labels';
import { CONTACT_SALES_URL } from '@/config/plans';
import { SELF_SERVE_MAX_SLOTS, STANDARD_SLOT_PLATFORMS } from '@/config/tracking-slots';
import { formatNumber } from '@/lib/format';
import { SLOT_DISCOUNT_STEPS, slotDiscount } from '@/lib/billing/slot-discount';
import type { PlanSlotsView } from '@/lib/actions/plan-add-ons';
import { cn } from '@/lib/utils';
import { formatPackPrice } from './add-ons-card';
import { InfoTip, sentencesOf } from './info-tip';

/** Units of 100 slots picked per platform. */
export type SlotUnits = Readonly<Record<string, number>>;

/** The units the subscription holds now, per platform. */
export function currentSlotUnits(view: PlanSlotsView): Record<string, number> {
  return Object.fromEntries(view.platforms.map((p) => [p.id, p.units]));
}

/** Whether the pick differs from what the subscription holds. */
export function slotUnitsChanged(view: PlanSlotsView, units: SlotUnits): boolean {
  return view.platforms.some((p) => (units[p.id] ?? 0) !== p.units);
}

/** The slots' list price per period for a pick, in cents. */
export function slotListCents(view: PlanSlotsView, units: SlotUnits): number {
  return view.platforms.reduce((sum, p) => sum + p.unitCents * (units[p.id] ?? 0), 0);
}

/** The volume discount on a pick, and on what the subscription holds now. */
export function slotDiscounts(view: PlanSlotsView, units: SlotUnits, interval: 'month' | 'year') {
  return {
    now: slotDiscount(slotListCents(view, currentSlotUnits(view)), interval),
    picked: slotDiscount(slotListCents(view, units), interval),
  };
}

/**
 * How far the step bar under "Buy extra slots" is filled, 0–100, for a
 * monthly slots list price in cents. Each stretch between two steps ($0,
 * $1k, $3k, $6k, and as far again past the last) takes an equal part of
 * the bar, so the steps sit at even marks. Display only: the discount itself
 * is slotDiscount's.
 */
export function stepBarFill(monthlyCents: number): number {
  const steps = SLOT_DISCOUNT_STEPS.map((step) => step.fromCents);
  const edges = [...steps, steps[steps.length - 1] * 2];
  const part = 100 / (edges.length - 1);
  for (let i = 0; i < edges.length - 1; i++) {
    if (monthlyCents < edges[i + 1]) {
      return i * part + (Math.max(0, monthlyCents - edges[i]) / (edges[i + 1] - edges[i])) * part;
    }
  }
  return 100;
}

/**
 * Settings › Billing › Buy extra tracking credits (00564, mockup E): extra
 * slots per platform, in units of 100, on the plan's period. Above the
 * table, the marginal volume discount the pick reaches and what the next
 * step needs; rows show list prices, and the cart (Your add-ons) takes the
 * discount off. Picking moves nothing: the columns are fixed, Undo has its
 * place in the row, and the discount's sentence keeps two lines. Enterprise's slots come
 * with its contract: no prices, a way to reach us, and only the slots it
 * holds, to lower.
 */
export function PlanSlotsCard({
  view,
  planName,
  interval,
  currency,
  units,
  onUnits,
  onStep,
  disabled,
}: {
  view: PlanSlotsView;
  planName: string;
  interval: 'month' | 'year';
  currency: string;
  units: SlotUnits;
  /** Sets a platform's units (the box, Undo). */
  onUnits: (platform: string, units: number) => void;
  /** Adds to a platform's units (− / +), from what they are when it runs. */
  onStep: (platform: string, delta: number) => void;
  disabled: boolean;
}) {
  const t = useTranslations('settings.planAddOns.slots');
  const money = (cents: number) => formatPackPrice(cents, currency);
  const { now, picked } = slotDiscounts(view, units, interval);
  const months = interval === 'year' ? 10 : 1;
  const included = view.platforms.find((p) => STANDARD_SLOT_PLATFORMS.includes(p.id))?.included;

  // The description's first sentence shows; the rest, with what a slot is, on hover.
  const [lead, ...rest] = sentencesOf(
    included != null && included > 0
      ? t('description', { plan: planName, included: formatNumber(included) })
      : t('descriptionNone'),
  );
  const fill = stepBarFill(picked.listCents / months);
  const marks = SLOT_DISCOUNT_STEPS.filter((step) => step.percent > 0);
  const markAt = (i: number) => `${((i + 1) * 100) / (marks.length + 1)}%`;
  // Included in the plan (with a number or no limit), then the platforms to add.
  const shown = view.contactSales ? view.platforms.filter((p) => p.units > 0) : view.platforms;
  const groups = [
    { key: 'included', platforms: shown.filter((p) => p.included !== 0) },
    { key: 'add', platforms: shown.filter((p) => p.included === 0) },
  ].filter((group) => group.platforms.length > 0);

  return (
    <Card data-slot="plan-slots">
      <CardHeader>
        <CardTitle>{t(view.contactSales ? 'contactTitle' : 'title')}</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-1.5">
          <span>{lead}</span>
          <InfoTip
            label={t('unitInfo')}
            text={[...(view.contactSales ? [] : rest), t.markup('unit', { b: (chunks) => chunks })]}
          />
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* The discount the pick reaches, and what the next step needs. */}
        {!view.contactSales && (
          <div
            data-slot="slots-discount"
            className={cn(
              'space-y-3 rounded-lg border px-3 py-3 text-sm',
              picked.percentOff > 0
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                : 'bg-muted/40',
            )}
          >
            <p className="min-h-10 tabular-nums">
              {picked.percentOff > 0
                ? t.rich('discount.reached', {
                    percent: picked.percentOff,
                    off: money(picked.discountCents),
                    list: money(picked.listCents),
                    interval,
                    b: (chunks) => <strong>{chunks}</strong>,
                  })
                : t('discount.list', { list: money(picked.listCents), interval })}{' '}
              <span className="inline-flex items-center gap-1.5">
                <span>
                  {picked.percentOff < now.percentOff
                    ? t('discount.drops', { from: now.percentOff, to: picked.percentOff })
                    : picked.next
                      ? t.rich('discount.next', {
                          more: money(picked.next.remainingCents),
                          percent: picked.next.step.percent,
                          from: money(picked.next.step.fromCents * months),
                          interval,
                          b: (chunks) => <strong>{chunks}</strong>,
                        })
                      : t('discount.top')}
                </span>
                <InfoTip
                  label={t('discount.how')}
                  text={[
                    t('discount.stepsLead'),
                    ...marks.map(
                      (step) =>
                        `${t('discount.step', {
                          percent: step.percent,
                          from: money(step.fromCents * months),
                          interval,
                        })}.`,
                    ),
                  ]}
                />
              </span>
            </p>

            {/* The steps as a bar, filled to the extra tracking picked. Each
              step's rate applies to the part of the price above it. */}
            <div data-slot="slots-step-bar" className="pb-7">
              <div className="relative h-2 rounded-full bg-foreground/10" aria-hidden>
                <div
                  data-slot="slots-step-fill"
                  className="absolute inset-y-0 start-0 rounded-full bg-emerald-500 transition-[width] duration-200 dark:bg-emerald-400"
                  style={{ width: `${fill.toFixed(1)}%` }}
                />
                {marks.map((step, i) => (
                  <span
                    key={step.percent}
                    className={cn(
                      // Centred on its step by a logical margin (half its width): right to left as well.
                      'absolute top-1/2 -ms-1.5 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-card',
                      picked.step.percent >= step.percent
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : 'bg-muted-foreground/40',
                    )}
                    style={{ insetInlineStart: markAt(i) }}
                  />
                ))}
              </div>
              <ol
                aria-label={t('discount.steps')}
                className="relative mt-1.5 text-[11px] leading-tight"
              >
                <li className="absolute start-0 text-muted-foreground">
                  {money(0)}
                  <br />
                  {t('discount.base')}
                </li>
                {marks.map((step, i) => {
                  const reached = picked.step.percent >= step.percent;
                  return (
                    <li
                      key={step.percent}
                      aria-current={picked.step.percent === step.percent ? 'step' : undefined}
                      // A zero-wide box at the step, its label centred on it either way
                      // the text runs (no physical translate).
                      className={cn(
                        'absolute flex w-0 justify-center tabular-nums',
                        reached ? 'font-semibold' : 'text-muted-foreground',
                      )}
                      style={{ insetInlineStart: markAt(i) }}
                    >
                      <span className="text-center whitespace-nowrap">
                        {money(step.fromCents * months)}
                        <br />
                        {t('discount.markPercent', { percent: step.percent })}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        )}

        {groups.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] table-fixed text-sm">
              <colgroup>
                <col />
                <col className="w-24" />
                <col className="w-48" />
                <col className="w-28" />
                <col className="w-28" />
              </colgroup>
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pe-2 text-start font-medium">{t('columns.platform')}</th>
                  <th className="py-2 pe-2 text-start font-medium">{t('columns.included')}</th>
                  <th className="py-2 pe-2 text-start font-medium">
                    <span className="inline-flex items-center gap-1">
                      {t('columns.extra')}
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <button
                              type="button"
                              aria-label={t('unitInfo')}
                              className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <Info className="h-3.5 w-3.5" />
                            </button>
                          }
                        />
                        <TooltipContent>
                          {t.rich('unit', {
                            b: (chunks) => <b className="font-medium">{chunks}</b>,
                          })}
                        </TooltipContent>
                      </Tooltip>
                    </span>
                  </th>
                  <th className="py-2 pe-2 text-end font-medium">
                    {t('columns.price', { interval })}
                  </th>
                  <th className="py-2 text-end font-medium">{t('columns.cost', { interval })}</th>
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.key} className="divide-y" data-slot={`slots-${group.key}`}>
                  <tr>
                    <th
                      scope="colgroup"
                      colSpan={5}
                      className="pt-4 pb-1 text-start text-[11px] font-medium tracking-wider text-muted-foreground uppercase"
                    >
                      {t(group.key === 'included' ? 'groupIncluded' : 'groupAdd')}
                    </th>
                  </tr>
                  {group.platforms.map((platform) => {
                    const pickedUnits = units[platform.id] ?? 0;
                    const extra = pickedUnits * platform.unitSlots;
                    const changed = pickedUnits !== platform.units;
                    const label = platformLabel(platform.id);
                    return (
                      <tr key={platform.id} data-platform={platform.id}>
                        <td className="py-2 pe-2 font-medium">{label}</td>
                        <td className="py-2 pe-2 tabular-nums text-muted-foreground">
                          {platform.included < 0
                            ? t('unlimited')
                            : platform.included > 0
                              ? formatNumber(platform.included)
                              : '—'}
                        </td>
                        <td className="py-2 pe-2 whitespace-nowrap">
                          <div
                            className={cn(
                              'inline-flex items-center rounded-lg border',
                              changed && 'border-foreground',
                            )}
                          >
                            <button
                              type="button"
                              aria-label={t('fewer', { platform: label })}
                              disabled={disabled || pickedUnits === 0}
                              onClick={() => onStep(platform.id, -1)}
                              className="h-8 w-7 text-muted-foreground hover:bg-accent disabled:opacity-40"
                            >
                              −
                            </button>
                            <input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              max={platform.maxUnits * platform.unitSlots}
                              step={platform.unitSlots}
                              value={extra}
                              disabled={disabled}
                              aria-label={t('extraOn', { platform: label })}
                              onChange={(e) =>
                                onUnits(
                                  platform.id,
                                  Math.max(
                                    0,
                                    Math.round((Number(e.target.value) || 0) / platform.unitSlots),
                                  ),
                                )
                              }
                              className="h-8 w-20 border-x bg-transparent px-2 text-end tabular-nums outline-none focus:bg-accent disabled:opacity-60"
                            />
                            <button
                              type="button"
                              aria-label={t('more', { platform: label })}
                              disabled={disabled || pickedUnits >= platform.maxUnits}
                              onClick={() => onStep(platform.id, 1)}
                              className="h-8 w-7 hover:bg-accent disabled:opacity-40"
                            >
                              +
                            </button>
                          </div>
                          {/* Always in its place, seen once there is something to undo. */}
                          <button
                            type="button"
                            aria-label={`${t('undo')} (${t('was', {
                              slots: formatNumber(platform.units * platform.unitSlots),
                            })})`}
                            title={`${t('undo')} (${t('was', {
                              slots: formatNumber(platform.units * platform.unitSlots),
                            })})`}
                            onClick={() => onUnits(platform.id, platform.units)}
                            className={cn(
                              'ms-1 inline-flex h-7 w-7 items-center justify-center rounded-md align-middle text-muted-foreground hover:bg-accent hover:text-foreground',
                              !changed && 'invisible',
                            )}
                          >
                            <Undo2 className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
                          </button>
                        </td>
                        <td className="py-2 pe-2 text-end tabular-nums">
                          {money(platform.unitCents)}
                        </td>
                        <td className="py-2 text-end tabular-nums">
                          {pickedUnits ? money(platform.unitCents * pickedUnits) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </div>
        )}
        {!view.contactSales && <p className="text-xs text-muted-foreground">{t('footer')}</p>}
        <div
          data-slot="slots-contact"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border bg-muted/40 px-3 py-3 text-sm"
        >
          <p className="min-w-0 flex-1 basis-60">
            {view.contactSales
              ? t('contact')
              : t('max', { max: formatNumber(SELF_SERVE_MAX_SLOTS) })}
          </p>
          <a
            href={CONTACT_SALES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({
              size: 'sm',
              variant: view.contactSales ? 'default' : 'outline',
            })}
          >
            {t('contactUs')}
            <ExternalLink />
          </a>
        </div>
      </CardContent>
    </Card>
  );
}
