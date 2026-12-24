'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import {
  BarChart3,
  CheckCircle2,
  FileText,
  Info,
  Loader2,
  Megaphone,
  PencilRuler,
} from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { getKpiDefinitions, saveKpiFramework } from '@/lib/actions/kpis';
import {
  KPI_KEYS,
  KPI_REGISTRY,
  KPI_TEMPLATES,
  TIMEFRAME_DAYS,
  isValidKpiTarget,
  type KpiKey,
  type KpiTemplateKey,
  type KpiTimeframe,
} from '@/lib/kpis/registry';
import { scaleTargetToWindow } from '@/lib/kpis/status';
import { cn } from '@/lib/utils';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';

const TEMPLATE_ICONS: Record<KpiTemplateKey, React.ComponentType<{ className?: string }>> = {
  ai_search_visibility: BarChart3,
  content_performance: FileText,
  brand_monitoring: Megaphone,
  custom: PencilRuler,
};

const TEMPLATE_ORDER: KpiTemplateKey[] = [
  'ai_search_visibility',
  'content_performance',
  'brand_monitoring',
  'custom',
];

const TIMEFRAMES: KpiTimeframe[] = ['weekly', 'monthly', 'quarterly'];

// Money has no suffix: the GA property's currency isn't stored, so none is guessed.
const UNIT_SUFFIX: Record<string, string> = {
  percent: '%',
  count: '#',
  sessions: '#',
  currency: '',
};

interface DraftEntry {
  enabled: boolean;
  /** Kept as the raw input string so a half-typed number isn't clobbered. */
  target: string;
}

type Draft = Record<KpiKey, DraftEntry>;

function templateDraft(template: KpiTemplateKey, previous?: Draft): Draft {
  const inTemplate = new Set(KPI_TEMPLATES[template]);
  return Object.fromEntries(
    KPI_KEYS.map((key) => [
      key,
      {
        enabled: template === 'custom' ? (previous?.[key]?.enabled ?? false) : inTemplate.has(key),
        // A target someone already typed survives switching templates —
        // presets decide what is checked, not what was written.
        target: previous?.[key]?.target ?? String(KPI_REGISTRY[key].defaultTarget),
      },
    ]),
  ) as Draft;
}

/**
 * Configure KPI Framework: pick a template, set targets and a time period,
 * Save & Apply. Two steps, not the mockup's three — frameworks are
 * brand-scoped and the brand is already selected in the app shell, so there
 * is nothing to assign.
 *
 * State resets on every open by refetching the brand's definitions, so a
 * cancelled edit leaves nothing behind.
 */
export function KpiFrameworkDrawer({
  brandId,
  open,
  onOpenChange,
  onSaved,
  focusKpi,
}: {
  brandId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  /** Set when opened from a row's Edit action: that KPI's target input is
   *  scrolled into view and focused once the prefill lands. */
  focusKpi?: KpiKey | null;
}) {
  const t = useTranslations('actionCenter.drawer');
  const tRegistry = useTranslations('actionCenter.registry');
  // Staff turned sentiment off for the brand (00622): no Positive sentiment to pick.
  const sentimentShown = useSentimentShown();
  // A read-only workspace (plan not active): Save & Apply opens the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const serverError = useServerErrorText();

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [template, setTemplate] = useState<KpiTemplateKey>('ai_search_visibility');
  const [timeframe, setTimeframe] = useState<KpiTimeframe>('monthly');
  const [draft, setDraft] = useState<Draft>(() => templateDraft('ai_search_visibility'));

  const prefill = useCallback(async () => {
    setIsLoading(true);
    try {
      const definitions = await getKpiDefinitions(brandId);
      if (definitions.length === 0) {
        setTemplate('ai_search_visibility');
        setTimeframe('monthly');
        setDraft(templateDraft('ai_search_visibility'));
        return;
      }
      // An existing framework opens as what it is — the user's own set —
      // rather than snapping back to a template's checkboxes.
      const byKey = new Map(definitions.map((d) => [d.kpiKey, d]));
      setTemplate('custom');
      setTimeframe(definitions.find((d) => d.isActive)?.timeframe ?? 'monthly');
      setDraft(
        Object.fromEntries(
          KPI_KEYS.map((key) => {
            const existing = byKey.get(key);
            return [
              key,
              {
                enabled: existing?.isActive ?? false,
                target: String(existing?.target ?? KPI_REGISTRY[key].defaultTarget),
              },
            ];
          }),
        ) as Draft,
      );
    } catch (err) {
      toast.error(serverError(err, t('loadFailed')));
      onOpenChange(false);
    } finally {
      setIsLoading(false);
    }
  }, [brandId, onOpenChange, t, serverError]);

  useEffect(() => {
    if (open) void prefill();
  }, [open, prefill]);

  useEffect(() => {
    if (!open || isLoading || !focusKpi) return;
    const input = document.getElementById(`kpi-target-${focusKpi}`);
    if (input instanceof HTMLInputElement) {
      input.scrollIntoView({ block: 'center' });
      input.focus();
      input.select();
    }
  }, [open, isLoading, focusKpi]);

  const entries = useMemo(
    () =>
      KPI_KEYS.filter((key) => draft[key]?.enabled).map((key) => ({
        key,
        target: Number(draft[key].target),
      })),
    [draft],
  );
  const invalidKeys = useMemo(
    () => new Set(entries.filter((e) => !isValidKpiTarget(e.key, e.target)).map((e) => e.key)),
    [entries],
  );
  const canSave = !isLoading && !isSaving && entries.length > 0 && invalidKeys.size === 0;

  // Switching the period rescales flow targets to the new cadence (weekly
  // 23 citations becomes monthly ~99) so the numbers keep meaning the same
  // goal; percent and score targets are levels and stay as typed. A non-numeric
  // half-typed value is left alone rather than clobbered.
  const handleTimeframeChange = (next: KpiTimeframe) => {
    setDraft((prev) => {
      const fromDays = TIMEFRAME_DAYS[timeframe];
      const toDays = TIMEFRAME_DAYS[next];
      return Object.fromEntries(
        KPI_KEYS.map((key) => {
          const entry = prev[key];
          const num = Number(entry.target);
          const scaled =
            Number.isFinite(num) && num > 0
              ? scaleTargetToWindow(num, KPI_REGISTRY[key].unit, toDays, fromDays)
              : null;
          return [key, scaled === null ? entry : { ...entry, target: String(scaled) }];
        }),
      ) as Draft;
    });
    setTimeframe(next);
  };

  const handleSave = guard(
    async () => {
      setIsSaving(true);
      try {
        await saveKpiFramework(brandId, timeframe, entries);
        onOpenChange(false);
        onSaved();
        toast.success(t('saved'));
      } catch (err) {
        toast.error(serverError(err, t('saveFailed')));
      } finally {
        setIsSaving(false);
      }
    },
    { action: tActions('editKpis') },
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle>{t('title')}</SheetTitle>
          <SheetDescription>{t('description')}</SheetDescription>
        </SheetHeader>

        {isLoading ? (
          <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : (
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-4">
            <section>
              <h3 className="text-sm font-semibold">{t('steps.template.title')}</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t('steps.template.description')}
              </p>
              <div className="mt-3 space-y-2">
                {TEMPLATE_ORDER.map((key) => {
                  const Icon = TEMPLATE_ICONS[key];
                  const isAvailable = key === 'custom' || KPI_TEMPLATES[key].length > 0;
                  const isSelected = template === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!isAvailable}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setTemplate(key);
                        setDraft((prev) => templateDraft(key, prev));
                      }}
                      className={cn(
                        'flex w-full items-start gap-3 rounded-lg border p-3 text-start transition-colors',
                        isSelected
                          ? 'border-foreground bg-muted/60 ring-1 ring-foreground'
                          : 'hover:bg-muted/40 disabled:cursor-not-allowed disabled:opacity-50',
                      )}
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-background">
                        <Icon className="h-4 w-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{t(`templates.${key}.name`)}</p>
                        <p className="text-xs text-muted-foreground">
                          {isAvailable
                            ? t(`templates.${key}.description`)
                            : t('templates.notAvailable')}
                        </p>
                      </div>
                      {isSelected && (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            <section>
              <h3 className="text-sm font-semibold">{t('steps.goals.title')}</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('steps.goals.description')}</p>

              <div className="mt-3">
                <Label htmlFor="kpi-timeframe" className="text-xs text-muted-foreground">
                  {t('timePeriod')}
                </Label>
                <Select
                  value={timeframe}
                  onValueChange={(v) => handleTimeframeChange(v as KpiTimeframe)}
                  items={TIMEFRAMES.map((tf) => ({ value: tf, label: t(`timeframes.${tf}`) }))}
                >
                  <SelectTrigger id="kpi-timeframe" className="mt-1 h-9 w-full text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEFRAMES.map((tf) => (
                      <SelectItem key={tf} value={tf}>
                        {t(`timeframes.${tf}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <p className="mt-4 text-xs font-medium text-muted-foreground">{t('targets')}</p>
              {/* Every registry KPI is always listed: picking a template must
                  visibly toggle checkmarks, not make rows silently vanish.
                  Positive sentiment only while the brand has sentiment on. */}
              <div className="mt-2 space-y-2">
                {KPI_KEYS.filter((key) => sentimentShown || key !== 'positive_sentiment').map(
                  (key) => {
                    const entry = draft[key];
                    const isInvalid = entry.enabled && invalidKeys.has(key);
                    return (
                      <div key={key} className="flex items-center gap-3">
                        <Checkbox
                          id={`kpi-enable-${key}`}
                          checked={entry.enabled}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({
                              ...prev,
                              [key]: { ...prev[key], enabled: checked === true },
                            }))
                          }
                        />
                        <Label
                          htmlFor={`kpi-enable-${key}`}
                          className="min-w-0 flex-1 flex-col items-start gap-1 text-sm font-normal"
                        >
                          <span className="w-full truncate">{tRegistry(`${key}.name`)}</span>
                          {/* Read from Google Analytics alone: without it the KPI isn't shown. */}
                          {KPI_REGISTRY[key].source === 'ga' && (
                            <span className="w-full truncate text-xs text-muted-foreground">
                              {t('needsGa')}
                            </span>
                          )}
                        </Label>
                        <div className="relative w-28">
                          <Input
                            id={`kpi-target-${key}`}
                            type="number"
                            inputMode="decimal"
                            value={entry.target}
                            disabled={!entry.enabled}
                            aria-label={t('targetAria', { name: tRegistry(`${key}.name`) })}
                            aria-invalid={isInvalid || undefined}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                [key]: { ...prev[key], target: e.target.value },
                              }))
                            }
                            className={cn(
                              'h-9 text-sm',
                              KPI_REGISTRY[key].unit === 'points' ? 'pe-11' : 'pe-7',
                              isInvalid && 'border-destructive',
                            )}
                          />
                          {/* The Visibility score is out of 100, never a % (D2). */}
                          <span className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-xs text-muted-foreground">
                            {KPI_REGISTRY[key].unit === 'points'
                              ? t('scoreSuffix')
                              : UNIT_SUFFIX[KPI_REGISTRY[key].unit]}
                          </span>
                        </div>
                      </div>
                    );
                  },
                )}
              </div>
              {invalidKeys.size > 0 && (
                <p className="mt-2 text-xs text-destructive">{t('invalidTarget')}</p>
              )}
            </section>

            <div className="flex gap-2.5 rounded-lg border bg-muted/40 p-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="text-xs font-medium">{t('callout.title')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t('callout.description')}</p>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            {t('cancel')}
          </Button>
          <Button onClick={() => void handleSave()} disabled={!canSave}>
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('save')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
