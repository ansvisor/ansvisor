'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Eye } from 'lucide-react';
import { toast } from 'sonner';
import { OfferDialog } from '@/components/billing/offer-dialog';
import { PlatformChips } from '@/components/prompts/platform-chips';
import { useSimulationOn } from '@/components/providers/menu-access-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ENGINE_NAMES } from '@/config/platform-labels';
import { PLANS } from '@/config/plans';
import { STANDARD_SLOT_PLATFORMS } from '@/config/tracking-slots';
import { useRouter } from '@/i18n/navigation';
import { savePlanOffer } from '@/lib/actions/staff-plan-offer';
import { OFFER_PLANS, parseOffer, withoutSimulation, type PlanOffer } from '@/lib/plan-offer';
import { TRY_PROMPTS } from '@/lib/simulation/access';
import { PICKABLE_PLATFORMS } from '@/lib/staff-plan-overrides';

const DEAL_FIELDS = [
  'name',
  'monthlyUsd',
  'yearlyUsd',
  'prompts',
  'brands',
  'simulatedPrompts',
] as const;
type DealField = (typeof DEAL_FIELDS)[number];

/** A number typed with either separator; null when empty, NaN for anything else. */
const typed = (text: string) => (text.trim() === '' ? null : Number(text.trim().replace(',', '.')));

/**
 * The plans a handed-over account may buy (owner, 2026-12-31): a deal agreed
 * with it, Starter, Growth, or none. It sees no other plan or price; "See the
 * payment screen" shows what it gets.
 */
export function PlanOfferCard({ accountId, offer }: { accountId: string; offer: PlanOffer }) {
  const t = useTranslations('staffAccounts.offer');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const simulationOn = useSimulationOn();
  const dealFields = DEAL_FIELDS.filter((key) => key !== 'simulatedPrompts' || simulationOn);
  const [plans, setPlans] = useState(offer.plans);
  const [withDeal, setWithDeal] = useState(offer.deal !== null);
  const [fields, setFields] = useState<Record<DealField, string>>({
    name: offer.deal?.name ?? '',
    monthlyUsd: offer.deal?.monthlyUsd?.toString() ?? '',
    yearlyUsd: offer.deal?.yearlyUsd?.toString() ?? '',
    prompts: offer.deal?.prompts.toString() ?? '',
    brands: offer.deal?.brands.toString() ?? '1',
    simulatedPrompts: offer.deal?.simulatedPrompts?.toString() ?? '',
  });
  const [platforms, setPlatforms] = useState<string[]>(
    offer.deal?.platforms ?? [...STANDARD_SLOT_PLATFORMS],
  );
  const [startTracking, setStartTracking] = useState(offer.startTracking);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<PlanOffer | null>(null);

  /** The card as it stands, or null (said in a toast) when the deal isn't whole. */
  function read(): PlanOffer | null {
    const next = parseOffer({
      plans,
      startTracking,
      deal: withDeal
        ? {
            name: fields.name,
            monthlyUsd: typed(fields.monthlyUsd),
            yearlyUsd: typed(fields.yearlyUsd),
            prompts: typed(fields.prompts),
            brands: typed(fields.brands),
            platforms,
            // Kept as saved while its field doesn't show.
            simulatedPrompts: typed(fields.simulatedPrompts),
          }
        : null,
    });
    if (!next) toast.error(t('invalidDeal'));
    else if (simulationOn && next.deal && next.deal.simulatedPrompts === undefined) {
      toast.error(t('missingSimulated'));
      return null;
    }
    return next;
  }

  async function save() {
    const next = read();
    if (!next) return;
    setSaving(true);
    try {
      const result = await savePlanOffer(accountId, next);
      if (!result.ok) {
        toast.error(tErrors(result.reason));
        return;
      }
      toast.success(t('saved'));
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  }

  const none = plans.length === 0 && !withDeal;
  return (
    <Card data-slot="staff-plan-offer">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <Label className="font-normal">
            <Checkbox
              checked={withDeal}
              data-offer-plan="deal"
              onCheckedChange={(on) => setWithDeal(on === true)}
            />
            {t('deal')}
          </Label>
          {OFFER_PLANS.map((id) => (
            <Label key={id} className="font-normal">
              <Checkbox
                checked={plans.includes(id)}
                data-offer-plan={id}
                onCheckedChange={(on) =>
                  setPlans((current) =>
                    on === true ? [...current, id] : current.filter((other) => other !== id),
                  )
                }
              />
              {PLANS[id].name}
            </Label>
          ))}
        </div>
        {none && <p className="text-sm text-muted-foreground">{t('none')}</p>}

        {withDeal && (
          <div data-slot="staff-deal" className="space-y-4 rounded-lg border p-4">
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {dealFields.map((key) => (
                <div key={key} className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor={`staff-deal-${key}`} className="leading-snug">
                    {t(`fields.${key}`)}
                  </Label>
                  <Input
                    id={`staff-deal-${key}`}
                    inputMode={key === 'name' ? 'text' : 'decimal'}
                    value={fields[key]}
                    placeholder={
                      key === 'monthlyUsd' || key === 'yearlyUsd' ? t('notSold') : undefined
                    }
                    onChange={(event) =>
                      setFields((current) => ({ ...current, [key]: event.target.value }))
                    }
                    className="h-8 tabular-nums"
                  />
                </div>
              ))}
            </div>
            {simulationOn && <p className="text-xs text-muted-foreground">{t('simulatedHint')}</p>}
            {simulationOn && offer.deal && offer.deal.simulatedPrompts === undefined && (
              <p
                data-slot="deal-without-simulated"
                className="text-sm text-amber-700 dark:text-amber-400"
              >
                {t('withoutSimulated', { count: TRY_PROMPTS })}
              </p>
            )}
            <PlatformChips
              label={t('platforms')}
              choices={PICKABLE_PLATFORMS.map((id) => ({ id, label: ENGINE_NAMES[id] ?? id }))}
              picked={platforms}
              onChange={setPlatforms}
              disabled={saving}
            />
          </div>
        )}

        <Label className="font-normal">
          <Checkbox
            checked={startTracking}
            data-offer-tracking
            onCheckedChange={(on) => setStartTracking(on === true)}
          />
          {t('startTracking')}
        </Label>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            data-action="staff-offer.preview"
            onClick={() => {
              const next = read();
              setPreview(simulationOn ? next : withoutSimulation(next));
            }}
          >
            <Eye aria-hidden />
            {t('preview')}
          </Button>
          <Button
            size="sm"
            disabled={saving}
            data-action="staff-offer.save"
            onClick={() => void save()}
          >
            {t('save')}
          </Button>
        </div>
      </CardContent>
      {preview && (
        <OfferDialog open onOpenChange={() => setPreview(null)} offer={preview} preview />
      )}
    </Card>
  );
}
