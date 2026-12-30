'use client';

import { useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { MessageSquarePlus, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button, buttonVariants } from '@/components/ui/button';
import { InfoTip } from '@/components/settings/info-tip';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { useUserRole } from '@/hooks/use-user-role';
import { ENGINE_NAMES } from '@/config/platform-labels';
import { competitorsHref } from '@/lib/competitors/range';
import { cn } from '@/lib/utils';
import type { BrandChangesResult } from '@/lib/actions/change-alerts';
import {
  PERCENT_METRICS,
  balanceChangeAlerts,
  changeWindowDays,
  isBadNews,
  pickChangeAlerts,
  steadiestPlatform,
  type ChangeAlert,
} from '@/lib/change-alerts';
import type { PlatformTableRow } from '@/lib/insights-summary';

const SETTINGS_HREF = '/dashboard/settings/notifications#change-alerts';
const answersHref = (platform: string) =>
  `/dashboard/prompts?platform=${encodeURIComponent(platform)}`;
/** The competitor side by side on the change's own days, opened at that comparison. */
const competitorHref = (id: string, alert: ChangeAlert) => {
  const { from, to } = changeWindowDays(alert);
  return competitorsHref({ range: 'custom', from, to }, id, { atComparison: true });
};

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

/** Closes every given change at once, as × does one by one; the dismissed map after. */
function dismissAll(brandId: string, alerts: readonly ChangeAlert[]): Record<string, number> {
  const now = Date.now();
  const next = { ...readDismissed(brandId) };
  for (const alert of alerts) next[alert.id] = now;
  writeDismissed(brandId, next);
  return next;
}

export interface ShownChangeAlerts {
  ordered: ChangeAlert[];
  /** Good and bad news among them. */
  up: number;
  down: number;
  close: (alert: ChangeAlert) => void;
  /** Hides every listed change for a week at once, as × does one by one. */
  closeAll: () => void;
}

/** The changes to show from the page's read, less those the person closed; none while it reads. */
export function useChangeAlerts(
  brandId: string,
  result: BrandChangesResult | undefined,
): ShownChangeAlerts {
  const [dismissed, setDismissed] = useState<Record<string, number>>(() => readDismissed(brandId));
  const balanced = useMemo(
    () =>
      balanceChangeAlerts(
        result?.ok ? pickChangeAlerts(result.alerts, dismissed, Date.parse(result.now)) : [],
      ),
    [result, dismissed],
  );
  const close = (alert: ChangeAlert) => {
    const next = { ...readDismissed(brandId), [alert.id]: Date.now() };
    writeDismissed(brandId, next);
    setDismissed(next);
  };
  return {
    ...balanced,
    close,
    closeAll: () => setDismissed(dismissAll(brandId, balanced.ordered)),
  };
}

/**
 * "Sharp changes" in Visibility › Overview's Highlights (change alerts, 00691): the
 * brand's and its competitors' moves the daily check found in the last 7
 * days, each held over the last 3 or 7 days against the 28 days before. Each
 * line states the change and links to its evidence (the platform's answers,
 * or the competitor side by side); it suggests no action (owner rule: no
 * actions from a short-lived change). × hides a line for 7 days in this
 * browser. Nothing shows while the page reads the changes, on a failed read,
 * or with nothing to say.
 *
 * Balanced (owner, 25 Dec 2026): the Highlights heading counts the rises and falls, the
 * best rise comes first and the biggest fall under it. With no rise, the
 * first line is the platform that held steadiest on the page's period (from
 * `platforms`, the By AI platform rows). A fall gets "See why", which puts
 * a question in Chat's side panel, with the change itself, its days and its
 * platform; a rise keeps its evidence link.
 */
export function ChangeAlerts({
  alerts,
  lead: room,
  platforms,
  rangeLabel,
}: {
  alerts: ShownChangeAlerts;
  /** Lines shown before "Show N more". */
  lead: number;
  /** The page's By AI platform rows, for the steady line; null while they load. */
  platforms?: readonly PlatformTableRow[] | null;
  /** The page's period as a phrase ("last 7 days"). */
  rangeLabel?: string;
}) {
  const t = useTranslations('insights.changeAlerts');
  const f = useFormatter();
  const { canManage } = useUserRole();
  const [all, setAll] = useState(false);
  const { ordered, up, close } = alerts;

  if (ordered.length === 0) return null;

  const steady = up === 0 && room > 0 ? steadiestPlatform(platforms) : null;
  // The steady line takes the rise's place among the first lines.
  const lead = steady ? room - 1 : room;
  const hidden = ordered.slice(lead);
  const moreUp = hidden.filter((alert) => !isBadNews(alert)).length;
  const moreDown = hidden.length - moreUp;
  const shown = all ? ordered : ordered.slice(0, lead);

  return (
    <section aria-label={t('label')} className="divide-y" data-change-alerts="">
      {steady && (
        <div
          data-change-alert-steady=""
          className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm"
        >
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-muted-foreground" />
          <p className="min-w-0 flex-[1_1_14rem] break-words">
            <span className="font-semibold">
              {t('steady', {
                value: f.number(steady.visibility, { maximumFractionDigits: 0 }),
                platform: steady.name,
              })}
            </span>
            <span className="text-muted-foreground">
              {' '}
              · {t('steadyDetail', { range: rangeLabel ?? t('windows.7d') })}
            </span>
          </p>
        </div>
      )}
      {shown.map((alert) => (
        <ChangeLine key={alert.id} alert={alert} onClose={close} />
      ))}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-xs text-muted-foreground">
        {hidden.length > 0 && (
          <>
            <button
              type="button"
              data-action={all ? 'insights.changeAlerts.fewer' : 'insights.changeAlerts.more'}
              aria-expanded={all}
              className="underline underline-offset-2 hover:text-foreground"
              onClick={() => setAll(!all)}
            >
              {all
                ? t('fewer')
                : moreUp > 0 && moreDown > 0
                  ? t('moreBoth', { up: moreUp, down: moreDown })
                  : t(moreUp > 0 ? 'moreUp' : 'moreDown', { count: hidden.length })}
            </button>
            <button
              type="button"
              data-action="insights.changeAlerts.closeAll"
              className="underline underline-offset-2 hover:text-foreground"
              onClick={() => {
                alerts.closeAll();
                setAll(false);
              }}
            >
              {t('closeAll')}
            </button>
          </>
        )}
        <span className="ms-auto inline-flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            {t('title')}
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
        </span>
      </div>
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
  const panel = useChatPanel();
  // A fall asks Chat why; without the side panel it keeps its evidence link.
  const why = bad && panel?.available;
  return (
    <div
      data-change-alert={alert.id}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm"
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
        {why ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-action="insights.changeAlerts.why"
            className="gap-1.5 rounded-full"
            onClick={() => {
              // With the days themselves: "last 3 days" was counted from the check's day.
              const { from, to } = changeWindowDays(alert);
              const days = f
                .dateTimeRange(new Date(from), new Date(to), {
                  month: 'short',
                  day: 'numeric',
                  timeZone: 'UTC',
                })
                // Plain spaces: the question is text the person may edit.
                .replace(/[\u2009\u202f]/g, ' ');
              panel.fill(
                t(alert.competitorId ? 'whyRivalQuestion' : 'whyQuestion', {
                  ...values,
                  window: `${values.window} (${days})`,
                }),
                // Chat reads this very row, on its days and platform, not the page's.
                {
                  reference: { type: 'change', id: alert.id, label: title, scope: { days } },
                  chips: [
                    { key: 'dates', label: t('chatDays', { days }), value: `${from}/${to}` },
                    { key: 'filter:platform', label: platform, value: alert.platform },
                  ],
                },
              );
              if (!panel.open) panel.toggle();
            }}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
            {t('why')}
          </Button>
        ) : (
          <Link
            href={
              alert.competitorId
                ? competitorHref(alert.competitorId, alert)
                : answersHref(alert.platform)
            }
            data-action={
              alert.competitorId ? 'insights.changeAlerts.compare' : 'insights.changeAlerts.answers'
            }
            className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), 'rounded-full')}
          >
            {alert.competitorId ? t('compare') : t('answers')}
          </Link>
        )}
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
