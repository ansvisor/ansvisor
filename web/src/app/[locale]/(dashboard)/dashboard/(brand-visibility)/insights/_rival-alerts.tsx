'use client';

import { useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { actionHref } from '@/lib/action-center/queue';
import type { RivalSignalsResult } from '@/lib/actions/rival-alerts';
import { pickRivalAlerts, stillDismissed, type RivalAlert } from '@/lib/rival-alerts';

const SIGNALS_HREF = '/dashboard/action-center/signals';
const signalHref = (id: string) => `${SIGNALS_HREF}?signal=${encodeURIComponent(id)}`;
const competitorHref = (id: string) =>
  `/dashboard/competitors?competitor=${encodeURIComponent(id)}`;

const dismissKey = (brandId: string) => `ansvisor:rival-alerts-dismissed:${brandId}`;

/** The alerts the person closed on the brand in this browser: signal id → when (ms). */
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

export interface ShownRivalAlerts {
  passed: RivalAlert | null;
  overtook: RivalAlert | null;
  morePassed: number;
  close: (alert: RivalAlert) => void;
}

/** The alerts to show from the page's read, less those the person closed; none while it reads. */
export function useRivalAlerts(
  brandId: string,
  result: RivalSignalsResult | undefined,
): ShownRivalAlerts {
  const [dismissed, setDismissed] = useState<Record<string, number>>(() => readDismissed(brandId));
  const alerts = useMemo(() => {
    if (!result?.ok) return null;
    const now = new Date(result.now);
    const closed = new Set(
      Object.entries(dismissed)
        .filter(([, at]) => stillDismissed(at, now.getTime()))
        .map(([id]) => id),
    );
    return pickRivalAlerts(result.signals, result.runs, now, closed);
  }, [result, dismissed]);
  const close = (alert: RivalAlert) => {
    const next = { ...readDismissed(brandId), [alert.signalId]: Date.now() };
    writeDismissed(brandId, next);
    setDismissed(next);
  };
  return {
    passed: alerts?.passed ?? null,
    overtook: alerts?.overtook ?? null,
    morePassed: alerts?.morePassed ?? 0,
    close,
  };
}

/**
 * Rival alerts in Visibility › Overview's Highlights (Plan v3 item 6), under
 * the summary line: the competitor that passed the brand's 7-day visibility, by name,
 * with the one thing to do (Recover opens the action the pass raised; Why?
 * opens the signal until it has one), and a competitor the brand overtook
 * this week, with See for the head-to-head. Only a pass that lasted several
 * nightly runs shows, never one day's swing (lib/rival-alerts.ts). Each line
 * closes for a week in this browser. Nothing shows while the page reads the
 * signals, on a failed read, or with nothing to say.
 */
export function RivalAlerts({ alerts }: { alerts: ShownRivalAlerts }) {
  const t = useTranslations('insights.rivalAlerts');
  if (!alerts.passed && !alerts.overtook) return null;

  return (
    <section aria-label={t('label')} className="divide-y" data-rival-alerts="">
      {alerts.passed && (
        <AlertLine tone="down" alert={alerts.passed} onClose={alerts.close}>
          <AlertText
            title={t('passed', { name: alerts.passed.name })}
            detail={alerts.passed}
            kind="passed"
          />
          {alerts.passed.actionId ? (
            <Link
              href={actionHref(alerts.passed.actionId)}
              data-action="insights.rivalAlerts.recover"
              className={cn(buttonVariants({ size: 'sm' }), 'shrink-0 rounded-full')}
            >
              {t('recover')}
            </Link>
          ) : (
            <Link
              href={signalHref(alerts.passed.signalId)}
              data-action="insights.rivalAlerts.why"
              className="shrink-0 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {t('why')}
            </Link>
          )}
          {alerts.morePassed > 0 && (
            <Link
              href={`${SIGNALS_HREF}?category=competitor`}
              data-action="insights.rivalAlerts.more"
              className="shrink-0 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {t('more', { count: alerts.morePassed })}
            </Link>
          )}
        </AlertLine>
      )}
      {alerts.overtook && (
        <AlertLine tone="up" alert={alerts.overtook} onClose={alerts.close}>
          <AlertText
            title={t('overtook', { name: alerts.overtook.name })}
            detail={alerts.overtook}
            kind="overtook"
          />
          <Link
            href={
              alerts.overtook.competitorId
                ? competitorHref(alerts.overtook.competitorId)
                : signalHref(alerts.overtook.signalId)
            }
            data-action="insights.rivalAlerts.see"
            className="shrink-0 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            {t('see')}
          </Link>
        </AlertLine>
      )}
    </section>
  );
}

function AlertLine({
  tone,
  alert,
  onClose,
  children,
}: {
  tone: 'up' | 'down';
  alert: RivalAlert;
  onClose: (alert: RivalAlert) => void;
  children: React.ReactNode;
}) {
  const t = useTranslations('insights.rivalAlerts');
  return (
    <div
      data-rival-alert={tone === 'down' ? 'passed' : 'overtook'}
      className="flex items-center gap-3 px-4 py-2 text-sm"
    >
      <span
        aria-hidden="true"
        className={cn(
          'h-2 w-2 shrink-0 rounded-full',
          tone === 'down' ? 'bg-red-600 dark:bg-red-400' : 'bg-green-600 dark:bg-green-400',
        )}
      />
      {children}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('close', { name: alert.name })}
        className="shrink-0 text-muted-foreground"
        onClick={() => onClose(alert)}
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </Button>
    </div>
  );
}

function AlertText({
  title,
  detail,
  kind,
}: {
  title: string;
  detail: RivalAlert;
  kind: 'passed' | 'overtook';
}) {
  const t = useTranslations('insights.rivalAlerts');
  const f = useFormatter();
  const pct = (value: number) => f.number(value, { maximumFractionDigits: 1 });
  const rates =
    detail.them !== null && detail.you !== null
      ? t(kind === 'passed' ? 'passedRates' : 'overtookRates', {
          them: pct(detail.them),
          you: pct(detail.you),
        })
      : null;
  const seen =
    detail.seen && detail.seen.runs > 0
      ? t('seen', { seen: detail.seen.seen, runs: detail.seen.runs })
      : null;
  const parts = [rates, seen].filter(Boolean).join(' · ');
  return (
    // The whole line, wrapped between words: one line cut it to "their 7-day
    // visibility 23.3% vs your 19.5…" on a narrow page (owner, 24 Dec 2026).
    <p
      data-slot="rival-alert-text"
      className="min-w-0 flex-1 break-words"
      title={parts ? `${title} · ${parts}` : title}
    >
      <span className="font-semibold">{title}</span>
      {parts && <span className="text-muted-foreground"> · {parts}</span>}
    </p>
  );
}
