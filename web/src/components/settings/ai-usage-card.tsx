'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ChevronRight } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { StartPlanNow } from '@/components/ai-usage/start-plan-now';
import { useUserRole } from '@/hooks/use-user-role';
import { getAiUsage } from '@/lib/actions/ai-usage';
import {
  aiUsageTone,
  featurePercentLabel,
  percentLabel,
  type AiUsage,
} from '@/lib/billing/ai-usage';
import { aiUseByAgent, type ByAgentRow } from '@/lib/billing/ai-usage-agents';
import type { UsageTone } from '@/lib/content-usage';
import { intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { InfoTip } from './info-tip';

const BAR_CLASS: Record<UsageTone, string> = {
  normal: 'bg-emerald-500',
  warning: 'bg-amber-500',
  exhausted: 'bg-red-500',
  unlimited: 'bg-muted-foreground/30',
};

/**
 * This period's AI usage on Billing's summary card: how much of the plan's
 * monthly AI allowance the workspace has used (big, with a thin bar), when it
 * renews, what shares it in short with the whole of it behind an (i), and
 * what used it under "What used it" (open when "See details" led here). With Chat on for the workspace (`chatMetered`), Chat draws on it
 * too and has its row; off, Agent Chat runs on the workspace's own AI key,
 * so it is a line of text, not a share. Renders nothing for a plan without
 * an allowance, or a workspace without an active plan. In the free trial it
 * shows no shares, only how far the trial credit is (as the header meter),
 * and an admin can start the plan from 80% on. With Chat on, a By agent list
 * follows the features (CHAT-27 item 27): each agent's share, linked to its
 * page, then what used the rest.
 */
export function AiUsageCard() {
  const t = useTranslations('settings.aiUsageMeter');
  const tUsage = useTranslations('aiUsage');
  const locale = useLocale();
  const { canAdmin } = useUserRole();
  // Undefined while it is read; null when there is no allowance to meter.
  const [usage, setUsage] = useState<AiUsage | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  // Reached from the header meter's "See details" (#ai-usage).
  const [linkedHere] = useState(
    () => typeof window !== 'undefined' && window.location.hash === '#ai-usage',
  );

  useEffect(() => {
    let cancelled = false;
    getAiUsage()
      .then((read) => {
        if (!cancelled) setUsage(read);
      })
      .catch((err) => {
        console.error('Failed to read AI usage:', err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The header meter's "See details" (#ai-usage) lands here: the card shows
  // only once Billing has read the plan, after the browser looked for it.
  useEffect(() => {
    if (usage && window.location.hash === '#ai-usage') {
      card.current?.scrollIntoView({ block: 'start' });
    }
  }, [usage]);

  if (usage === null || usage?.unlimited) return null;

  const tone = usage ? aiUsageTone(usage) : 'normal';
  const trial = !!usage?.trial && tone !== 'unlimited';
  // As the plan card's "Renews on" above reads its date.
  const resets = usage?.periodEnd
    ? new Date(usage.periodEnd).toLocaleDateString(intlLocaleOf(locale), {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;
  const used = t('used', { percent: percentLabel(usage?.percentUsed ?? 0) });
  // Nothing used at all: the line above says so, and the list would only repeat it.
  const byAgent = usage && !trial && usage.features.length > 0 ? aiUseByAgent(usage) : null;
  const rowLabel = (row: Exclude<ByAgentRow, { kind: 'agent' }>) =>
    row.kind === 'feature' ? t(`features.${row.feature}`) : t(`byAgent.${row.kind}`);

  return (
    <div id="ai-usage" ref={card} data-slot="ai-usage" className="min-w-0 scroll-mt-6 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {t('title')}
        </h3>
        {resets && usage && !trial && (
          <span className="text-xs text-muted-foreground">{t('resets', { date: resets })}</span>
        )}
      </div>
      {failed ? (
        <p className="text-sm text-muted-foreground">{t('failed')}</p>
      ) : !usage ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        <>
          {trial ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span
                  className={cn(
                    'text-lg font-semibold',
                    tone === 'warning' && 'text-amber-700 dark:text-amber-400',
                    tone === 'exhausted' && 'text-red-600 dark:text-red-400',
                  )}
                >
                  {t(`trialState.${tone}`)}
                </span>
                {resets && (
                  <span className="text-sm text-muted-foreground">
                    {t('trialEnds', { date: resets })}
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {tone === 'exhausted'
                  ? t('exhaustedTrial')
                  : tone === 'warning'
                    ? t('trialWarning')
                    : t('trialNote')}
              </p>
              {tone !== 'normal' &&
                (canAdmin ? (
                  <StartPlanNow />
                ) : (
                  <p className="text-sm text-muted-foreground">{tUsage('askAdminStart')}</p>
                ))}
            </div>
          ) : (
            <div>
              <span className="text-2xl font-bold tracking-tight tabular-nums">{used}</span>
              <div
                role="progressbar"
                aria-label={t('title')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.floor(usage.percentUsed ?? 0)}
                aria-valuetext={used}
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn('h-full rounded-full', BAR_CLASS[tone])}
                  style={{ width: `${Math.min(100, usage.percentUsed ?? 0)}%` }}
                />
              </div>
              {tone === 'exhausted' && (
                <p className="mt-1.5 text-sm text-red-600 dark:text-red-400">
                  {resets ? t('exhausted', { date: resets }) : t('exhaustedNoDate')}
                  {/* Enterprise has no bigger plan to move to. */}
                  {usage.plan !== 'enterprise' && <> {t('morePlans')}</>}
                </p>
              )}
            </div>
          )}
          {/* What shares the allowance, in short; the whole of it on hover. */}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>{t(usage.chatMetered ? 'shortChat' : 'short')}</span>
            <InfoTip
              label={t('howShared')}
              text={[
                t(usage.chatMetered ? 'descriptionChat' : 'description'),
                t(usage.chatMetered ? 'chatMetered' : 'chat'),
              ]}
            />
          </p>
          {/* What used it, on request: only what used some is listed; none
              yet, a line says so. The trial's shares aren't shown. */}
          {trial ? null : usage.features.length > 0 ? (
            <details open={linkedHere || undefined} className="group text-sm">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  className="h-3.5 w-3.5 transition-transform group-open:rotate-90 rtl:-scale-x-100"
                  aria-hidden
                />
                {t('breakdown')}
              </summary>
              <div className="mt-2 space-y-3">
                <ul className="divide-y rounded-lg border bg-card text-sm">
                  {usage.features.map(({ feature, percent }) => (
                    <li
                      key={feature}
                      className="flex items-center justify-between gap-3 px-3 py-1.5"
                    >
                      <span>{t(`features.${feature}`)}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {featurePercentLabel(percent)}
                      </span>
                    </li>
                  ))}
                </ul>
                {byAgent && (
                  <section aria-labelledby="ai-usage-by-agent" className="space-y-2">
                    <h3 id="ai-usage-by-agent" className="text-sm font-medium">
                      {t('byAgent.title')}
                    </h3>
                    {byAgent.length > 0 ? (
                      <ul className="divide-y rounded-lg border bg-card text-sm">
                        {byAgent.map((row) => (
                          <li
                            key={
                              row.kind === 'agent'
                                ? row.agentId
                                : row.kind === 'feature'
                                  ? row.feature
                                  : row.kind
                            }
                            className="flex items-center justify-between gap-3 px-3 py-1.5"
                          >
                            {row.kind === 'agent' ? (
                              <Link
                                href={`/dashboard/agents/${row.agentId}`}
                                className="min-w-0 truncate underline-offset-4 hover:underline"
                              >
                                {row.name}
                              </Link>
                            ) : (
                              <span
                                className={cn(row.kind === 'deleted' && 'text-muted-foreground')}
                              >
                                {rowLabel(row)}
                              </span>
                            )}
                            <span className="shrink-0 tabular-nums text-muted-foreground">
                              {featurePercentLabel(row.percent)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">{t('byAgent.none')}</p>
                    )}
                  </section>
                )}
              </div>
            </details>
          ) : (
            <p className="text-xs text-muted-foreground">{t('none')}</p>
          )}
        </>
      )}
    </div>
  );
}
