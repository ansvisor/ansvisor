'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InfoTip } from '@/components/settings/info-tip';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import type { AgentListItem } from '@/lib/chat/agents';
import { aiLimitLeft, percentOf, runNowEstimate } from '@/lib/chat/agent-view';
import { cn } from '@/lib/utils';

/** What Run now's question reads of the agent: its card's or its page's facts. */
export type RunAsk = Pick<AgentListItem, 'id' | 'name'> &
  Partial<
    Pick<AgentListItem, 'runBrands' | 'keyProvider' | 'maxRunShare' | 'usage30d' | 'operator'>
  > & {
    /** Run on this brand only, of the ones in its scope: the brand on screen, from its list. */
    onBrand?: { id: string; name: string };
  };

/**
 * Run now asks first (UX-03): it queues one run a brand and spends AI usage.
 * The question says on how many brands, and what pays: the workspace's own
 * key, by provider, or the plan's AI usage, with the most one run may use of
 * the monthly limit (the agent's Max per run). Then an estimate: what its
 * runs used on average over the last 30 days times the runs it queues, and
 * what is left of the limit, or "no estimate yet" without such runs; how
 * it's made sits behind an (i). No figure the agent doesn't carry is made
 * up: an unmetered plan or an Operator (whose budget is a day's) gets the
 * plain line. Action Center's Do it for me asks the same question in its own
 * words: its title, button and runs tip, and what it does first (`children`).
 */
export function RunNowDialog({
  ask,
  busy,
  onConfirm,
  onCancel,
  title,
  confirmLabel,
  confirmAction = 'agent.runConfirm',
  estimateTip,
  children,
}: {
  ask: RunAsk | null;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** In place of "Run {name} now?". */
  title?: string;
  /** In place of "Run now". */
  confirmLabel?: string;
  confirmAction?: string;
  /** In place of the estimate's (i) line on how many runs Run now queues. */
  estimateTip?: string;
  /** Lines under the title, above the usage: what it runs, and what is set up first. */
  children?: ReactNode;
}) {
  const t = useTranslations('chatAgents.runConfirm');
  const tActions = useTranslations('chatAgents.actions');
  const tProviders = useTranslations('settings.agent_providers');
  const usage = ask?.usage30d ?? null;
  const provider = ask?.keyProvider
    ? tProviders.has(`${ask.keyProvider}.name`)
      ? tProviders(`${ask.keyProvider}.name`)
      : ask.keyProvider
    : null;
  // Metered (a 30-day share was read) and a per-run cap: the most one run may use.
  const cap = !provider && usage && !ask?.operator && (ask?.maxRunShare ?? 0) > 0;
  const estimate = ask ? runNowEstimate(ask) : null;
  // What's left of the limit, as the header meter read it; a line kept while it's read.
  const left = aiLimitLeft(useAiUsage().usage);

  return (
    <Dialog open={ask !== null} onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent data-slot="agent-run-dialog">
        <DialogHeader>
          <DialogTitle>{title ?? t('title', { name: ask?.name ?? '' })}</DialogTitle>
          {children}
          <DialogDescription>
            {provider
              ? t('ownKey', { provider })
              : cap
                ? t('usageCap', { cap: percentOf(ask?.maxRunShare ?? 0) })
                : t('usage')}
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-1 text-sm text-muted-foreground">
          {(ask?.runBrands ?? 0) > 0 && (
            <li data-slot="agent-run-brands">
              {ask?.onBrand
                ? t('onBrand', { brand: ask.onBrand.name })
                : t('brands', { count: ask?.runBrands ?? 0 })}
            </li>
          )}
          {estimate?.kind === 'share' && (
            <li data-slot="agent-run-estimate" className="flex items-center gap-1.5">
              <span>{t('estimate', { estimate: percentOf(estimate.share) })}</span>
              <InfoTip
                label={t('estimateLabel')}
                text={[
                  t('usageAverage', { average: percentOf(estimate.perRun) }),
                  estimateTip ?? t('estimateTip', { runs: estimate.runs }),
                ]}
              />
            </li>
          )}
          {estimate?.kind === 'none' && <li data-slot="agent-run-estimate">{t('noEstimate')}</li>}
          {estimate && left !== null && (
            <li
              data-slot="agent-run-left"
              // Kept, unseen, while the meter is read, so nothing moves when it comes.
              aria-hidden={left === undefined || undefined}
              className={cn(
                left === undefined && 'invisible',
                estimate.kind === 'share' &&
                  left !== undefined &&
                  estimate.share > left &&
                  'text-amber-700 dark:text-amber-400',
              )}
            >
              {left !== undefined && estimate.kind === 'share' && estimate.share > left
                ? t('leftShort', { left: percentOf(left) })
                : t('left', { left: percentOf(left ?? 0) })}
            </li>
          )}
        </ul>
        <DialogFooter>
          <Button
            variant="outline"
            data-action="agent.runCancel"
            disabled={busy}
            onClick={onCancel}
          >
            {t('cancel')}
          </Button>
          <Button data-action={confirmAction} disabled={busy} onClick={onConfirm}>
            {confirmLabel ?? tActions('runNow')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
