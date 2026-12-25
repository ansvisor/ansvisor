'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button, buttonVariants } from '@/components/ui/button';
import { InfoTip } from '@/components/settings/info-tip';
import { useUserRole } from '@/hooks/use-user-role';
import { ENGINE_NAMES } from '@/config/platform-labels';
import { cn } from '@/lib/utils';
import { getBrandChanges, type BrandChangesResult } from '@/lib/actions/change-alerts';
import {
  PERCENT_METRICS,
  isBadNews,
  pickChangeAlerts,
  type ChangeAlert,
} from '@/lib/change-alerts';

/** Rows shown before "Show N more". */
const SHOWN = 3;

const SETTINGS_HREF = '/dashboard/settings/notifications#change-alerts';
const answersHref = (platform: string) =>
  `/dashboard/prompts?platform=${encodeURIComponent(platform)}`;
const competitorHref = (id: string) =>
  `/dashboard/competitors?competitor=${encodeURIComponent(id)}`;

const dismissKey = (brandId: string) => `ansvisor:change-alerts-dismissed:${brandId}`;

/** The changes the person closed on the brand in this browser: id → when (ms). */
function readDismissed(brandId: string): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const value = JSON.parse(window.localStorage.getItem(dismissKey(brandId)) ?? '{}');
    return value && typeof value === 'object' ? (value as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeDismissed(brandId: string, dismissed: Record<string, number>) {
  try {
    window.localStorage.setItem(dismissKey(brandId), JSON.stringify(dismissed));
  } catch {
    // Private mode or storage full: it stays closed until the page reloads.
  }
}

/**
 * "Sharp changes" on Visibility › Overview (change alerts, 00691): the
 * brand's and its competitors' moves the daily check found in the last 7
 * days, each held over the last 3 or 7 days against the 28 days before. Each
 * line states the change and links to its evidence (the platform's answers,
 * or the competitor side by side); it suggests no action (owner rule: no
 * actions from a short-lived change). × hides a line for 7 days in this
 * browser. Nothing shows while it reads, on a failed read, or with nothing
 * to say.
 */
export function ChangeAlerts({ brandId }: { brandId: string }) {
  const t = useTranslations('insights.changeAlerts');
  const { canManage } = useUserRole();
  const [result, setResult] = useState<BrandChangesResult | null>(null);
  const [dismissed, setDismissed] = useState<Record<string, number>>(() => readDismissed(brandId));
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    getBrandChanges(brandId)
      .then((read) => live && setResult(read))
      .catch(() => live && setResult({ ok: false }));
    return () => {
      live = false;
    };
  }, [brandId]);

  const alerts = useMemo(
    () => (result?.ok ? pickChangeAlerts(result.alerts, dismissed, Date.parse(result.now)) : null),
    [result, dismissed],
  );

  if (!alerts || alerts.length === 0) return null;

  const close = (alert: ChangeAlert) => {
    const next = { ...readDismissed(brandId), [alert.id]: Date.now() };
    writeDismissed(brandId, next);
    setDismissed(next);
  };
  // Hides every listed change for a week at once, as × does one by one.
  const closeAll = () => {
    const now = Date.now();
    const next = { ...readDismissed(brandId) };
    for (const alert of alerts) next[alert.id] = now;
    writeDismissed(brandId, next);
    setDismissed(next);
    setAll(false);
  };
  const shown = all ? alerts : alerts.slice(0, SHOWN);

  return (
    <section aria-label={t('label')} className="space-y-2" data-change-alerts="">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-foreground">{t('title')}</span>
          <span>· {t('held')}</span>
          <InfoTip label={t('infoLabel')} text={t('info')} />
        </span>
        {canManage && (
          <Link
            href={SETTINGS_HREF}
            data-action="insights.changeAlerts.settings"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            {t('settings')}
          </Link>
        )}
      </div>
      {shown.map((alert) => (
        <ChangeLine key={alert.id} alert={alert} onClose={close} />
      ))}
      {alerts.length > SHOWN && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <button
            type="button"
            data-action={all ? 'insights.changeAlerts.fewer' : 'insights.changeAlerts.more'}
            aria-expanded={all}
            className="underline underline-offset-2 hover:text-foreground"
            onClick={() => setAll(!all)}
          >
            {all ? t('fewer') : t('more', { count: alerts.length - SHOWN })}
          </button>
          <button
            type="button"
            data-action="insights.changeAlerts.closeAll"
            className="underline underline-offset-2 hover:text-foreground"
            onClick={closeAll}
          >
            {t('closeAll')}
          </button>
        </div>
      )}
    </section>
  );
}

function ChangeLine({
  alert,
  onClose,
}: {
  alert: ChangeAlert;
  onClose: (alert: ChangeAlert) => void;
}) {
  const t = useTranslations('insights.changeAlerts');
  const f = useFormatter();
  const n = (value: number) => f.number(value, { maximumFractionDigits: 1 });
  // A score out of 100 says so (#3815): "Visibility 12/100, down from 35".
  const unit = PERCENT_METRICS.includes(alert.metric)
    ? '%'
    : alert.metric === 'visibility'
      ? '/100'
      : '';
  const platform = ENGINE_NAMES[alert.platform] ?? alert.platform;
  const values = {
    metric: t(`metrics.${alert.metric}`),
    platform,
    name: alert.competitorName ?? '',
    change: n(Math.abs(alert.change)),
    current: `${n(alert.current)}${unit}`,
    // "/100" once, after the current score: "12/100, down from 35".
    baseline: `${n(alert.baseline)}${unit === '/100' ? '' : unit}`,
    window: t(`windows.${alert.window}`),
    answers: f.number(alert.currentAnswers),
  };
  const up = alert.change > 0;
  const title = alert.competitorId
    ? t(up ? 'rivalUp' : 'rivalDown', values)
    : alert.metric === 'average_position'
      ? t(up ? 'positionWorse' : 'positionBetter', values)
      : t(up ? 'rose' : 'fell', values);
  const detail = t(alert.competitorId ? 'rivalDetail' : 'detail', values);
  const bad = isBadNews(alert);
  return (
    <div
      data-change-alert={alert.id}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-4 py-2.5 text-sm"
    >
      <span
        aria-hidden="true"
        className={cn(
          'h-2 w-2 shrink-0 rounded-full',
          !bad
            ? 'bg-green-600 dark:bg-green-400'
            : alert.competitorId
              ? 'bg-amber-500 dark:bg-amber-400'
              : 'bg-red-600 dark:bg-red-400',
        )}
      />
      {/* The whole line, wrapped between words, as the rival alerts above. */}
      <p className="min-w-0 flex-[1_1_14rem] break-words" title={`${title} · ${detail}`}>
        <span className="font-semibold">{title}</span>
        <span className="text-muted-foreground"> · {detail}</span>
      </p>
      <div className="flex items-center gap-1">
        <Link
          href={
            alert.competitorId ? competitorHref(alert.competitorId) : answersHref(alert.platform)
          }
          data-action={
            alert.competitorId ? 'insights.changeAlerts.compare' : 'insights.changeAlerts.answers'
          }
          className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), 'rounded-full')}
        >
          {alert.competitorId ? t('compare') : t('answers')}
        </Link>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('close')}
          className="shrink-0 text-muted-foreground"
          onClick={() => onClose(alert)}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
