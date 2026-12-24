'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { InfoTip } from '@/components/settings/info-tip';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { getChangeAlerts, saveChangeAlerts } from '@/lib/actions/change-alerts';
import {
  CHANGE_METRICS,
  DEFAULT_CHANGE_ALERTS,
  MIN_ANSWERS_MAX,
  MIN_ANSWERS_MIN,
  THRESHOLD_MAX,
  parseChangeThreshold,
  parseMinAnswers,
  type BrandChangeAlerts,
  type ChangeAlertSettings,
  type ChangeMetric,
} from '@/lib/change-alerts';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Settings › Notifications, "Change alerts" (00691), for Admins and
 * Managers: per brand, how far each metric must move (the last 3 or 7 days
 * against the 28 days before) before the brand's people hear of it, the
 * competitors too, and the fewest answers compared. On by default with the
 * suggested thresholds. Each person can turn the e-mail off in "Your
 * e-mails" (Change alerts).
 */

/** A brand's form as typed: the thresholds and the answers as text. */
interface Draft {
  enabled: boolean;
  competitors: boolean;
  /** Ticked metrics; an unticked one is saved as off (null). */
  on: Record<ChangeMetric, boolean>;
  values: Record<ChangeMetric, string>;
  minAnswers: string;
}

function draftOf(settings: ChangeAlertSettings): Draft {
  const on = {} as Record<ChangeMetric, boolean>;
  const values = {} as Record<ChangeMetric, string>;
  for (const metric of CHANGE_METRICS) {
    const value = settings.thresholds[metric];
    on[metric] = value !== null;
    values[metric] = String(value ?? DEFAULT_CHANGE_ALERTS.thresholds[metric]);
  }
  return {
    enabled: settings.enabled,
    competitors: settings.competitors,
    on,
    values,
    minAnswers: String(settings.minAnswers),
  };
}

/** The draft as settings; undefined when a ticked threshold or the answers are invalid. */
function settingsOf(draft: Draft): ChangeAlertSettings | undefined {
  const minAnswers = parseMinAnswers(draft.minAnswers);
  if (minAnswers === undefined) return undefined;
  const thresholds = {} as Record<ChangeMetric, number | null>;
  for (const metric of CHANGE_METRICS) {
    if (!draft.on[metric]) {
      thresholds[metric] = null;
      continue;
    }
    const value = parseChangeThreshold(metric, draft.values[metric]);
    if (value === undefined || value === null) return undefined;
    thresholds[metric] = value;
  }
  return { enabled: draft.enabled, competitors: draft.competitors, thresholds, minAnswers };
}

export function ChangeAlertsCard() {
  const t = useTranslations('settings.changeAlerts');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const [brands, setBrands] = useState<BrandChangeAlerts[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState(false);
  const [savingBrand, setSavingBrand] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const state = await getChangeAlerts();
      setBrands(state.brands);
      setCanEdit(state.canEdit);
      setDrafts(
        Object.fromEntries(state.brands.map((brand) => [brand.brandId, draftOf(brand.settings)])),
      );
    } catch {
      setFailed(true);
      toast.error(t('loadFailed'));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  function edit(brandId: string, patch: Partial<Draft>) {
    setDrafts((prev) => ({ ...prev, [brandId]: { ...prev[brandId], ...patch } }));
    setInvalid((prev) => ({ ...prev, [brandId]: false }));
  }

  async function save(brand: BrandChangeAlerts, draft: Draft) {
    if (savingBrand) return;
    const settings = settingsOf(draft);
    if (!settings) {
      setInvalid((prev) => ({ ...prev, [brand.brandId]: true }));
      return;
    }
    setSavingBrand(brand.brandId);
    try {
      const saved = await saveChangeAlerts({ brandId: brand.brandId, settings });
      setBrands((prev) =>
        prev
          ? prev.map((row) => (row.brandId === brand.brandId ? { ...row, settings: saved } : row))
          : prev,
      );
      setDrafts((prev) => ({ ...prev, [brand.brandId]: draftOf(saved) }));
      toast.success(t('saved', { brand: brand.brandName }));
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSavingBrand(null);
    }
  }

  const gated = (run: () => void) => guard(run, { action: tActions('saveNotifications') });
  const locked = !canEdit || savingBrand !== null;

  return (
    <Card id="change-alerts">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {t('title')}
          <Badge variant="outline" className="text-muted-foreground">
            {t('editors')}
          </Badge>
          <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            {t('new')}
          </span>
        </CardTitle>
        <CardDescription>
          {t('description')}{' '}
          <InfoTip label={t('infoLabel')} text={t('info')} className="align-[-2px]" />
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!brands ? (
          failed ? (
            <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
          ) : (
            <Skeleton className="h-48 w-full" />
          )
        ) : brands.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noBrands')}</p>
        ) : (
          brands.map((brand) => {
            const draft = drafts[brand.brandId] ?? draftOf(brand.settings);
            const id = (part: string) => `change-alerts-${brand.brandId}-${part}`;
            return (
              <div
                key={brand.brandId}
                data-brand={brand.brandId}
                className="space-y-3 rounded-lg border p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium [overflow-wrap:anywhere]">
                      {brand.brandName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('competitorsTracked', { count: brand.competitorCount })}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.enabled}
                      aria-label={t('toggle', { brand: brand.brandName })}
                      disabled={locked}
                      onClick={() => edit(brand.brandId, { enabled: !draft.enabled })}
                      className={cn(
                        'relative mt-0.5 h-[18px] w-[30px] shrink-0 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                        draft.enabled ? 'bg-foreground' : 'bg-muted-foreground/40',
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          'absolute top-0.5 size-3.5 rounded-full bg-background transition-[inset-inline-start]',
                          draft.enabled ? 'start-[14px]' : 'start-0.5',
                        )}
                      />
                    </button>
                    <span>{draft.enabled ? t('on') : t('off')}</span>
                  </label>
                </div>

                {draft.enabled ? (
                  <>
                    <div className="divide-y">
                      {CHANGE_METRICS.map((metric) => (
                        <div
                          key={metric}
                          data-metric={metric}
                          className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-1.5"
                        >
                          <label
                            htmlFor={id(metric)}
                            className="flex min-w-0 flex-[1_1_13rem] items-center gap-2"
                          >
                            <Checkbox
                              id={id(metric)}
                              checked={draft.on[metric]}
                              disabled={locked}
                              onCheckedChange={(on) =>
                                edit(brand.brandId, { on: { ...draft.on, [metric]: on === true } })
                              }
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium">
                                {t(`metrics.${metric}.name`)}
                              </span>
                              <span className="block text-xs text-muted-foreground">
                                {t(`metrics.${metric}.note`)}
                              </span>
                            </span>
                          </label>
                          <div
                            className={cn(
                              'flex items-center gap-1.5',
                              !draft.on[metric] && 'opacity-50',
                            )}
                          >
                            <span className="text-sm text-muted-foreground">{t('movesBy')}</span>
                            <Input
                              type="number"
                              inputMode="decimal"
                              min={0.1}
                              max={THRESHOLD_MAX[metric]}
                              step={0.1}
                              aria-label={`${t(`metrics.${metric}.name`)}: ${t('movesBy')}`}
                              className="h-8 w-[4.5rem]"
                              value={draft.values[metric]}
                              disabled={locked || !draft.on[metric]}
                              onChange={(e) =>
                                edit(brand.brandId, {
                                  values: { ...draft.values, [metric]: e.target.value },
                                })
                              }
                            />
                            <span className="min-w-[2.75rem] text-sm text-muted-foreground">
                              {metric === 'average_position' ? t('places') : t('points')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2 border-t pt-3">
                      <label htmlFor={id('competitors')} className="flex items-start gap-2 text-sm">
                        <Checkbox
                          id={id('competitors')}
                          checked={draft.competitors}
                          disabled={locked}
                          onCheckedChange={(on) =>
                            edit(brand.brandId, { competitors: on === true })
                          }
                          className="mt-0.5"
                        />
                        <span className="min-w-0">
                          <span className="font-medium">{t('competitors')}</span>
                          <span className="block text-xs text-muted-foreground">
                            {t('competitorsNote', { count: brand.competitorCount })}
                          </span>
                        </span>
                      </label>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <label htmlFor={id('answers')} className="text-muted-foreground">
                          {t('minAnswersBefore')}
                        </label>
                        <Input
                          id={id('answers')}
                          type="number"
                          inputMode="numeric"
                          min={MIN_ANSWERS_MIN}
                          max={MIN_ANSWERS_MAX}
                          step={1}
                          className="h-8 w-[4.5rem]"
                          value={draft.minAnswers}
                          disabled={locked}
                          onChange={(e) => edit(brand.brandId, { minAnswers: e.target.value })}
                        />
                        <span className="text-muted-foreground">{t('minAnswersAfter')}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('offNote')}</p>
                )}

                {invalid[brand.brandId] && (
                  <p className="text-xs text-destructive">{t('invalid')}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t pt-3">
                  <p className="min-w-0 flex-[1_1_16rem] text-xs text-muted-foreground">
                    {brand.lastCheckedDay
                      ? `${t('checked', { day: formatDate(`${brand.lastCheckedDay}T12:00:00`) })} · ${t('recent', { count: brand.recentChanges })}`
                      : t('notChecked')}
                  </p>
                  {canEdit && (
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={locked}
                        onClick={() => edit(brand.brandId, draftOf(DEFAULT_CHANGE_ALERTS))}
                      >
                        {t('reset')}
                      </Button>
                      <Button
                        size="sm"
                        disabled={locked}
                        className="gap-2"
                        onClick={gated(() => void save(brand, draft))}
                      >
                        {savingBrand === brand.brandId && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        {t('save')}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <p className="text-xs text-muted-foreground">
          {t.rich('who', {
            b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
          })}
        </p>
      </CardContent>
    </Card>
  );
}
