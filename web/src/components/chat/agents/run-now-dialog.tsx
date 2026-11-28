'use client';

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
import type { AgentListItem } from '@/lib/chat/agents';
import { averageShare, percentOf } from '@/lib/chat/agent-view';

/** What Run now's question reads of the agent: its card's or its page's facts. */
export type RunAsk = Pick<AgentListItem, 'id' | 'name'> &
  Partial<
    Pick<AgentListItem, 'runBrands' | 'keyProvider' | 'maxRunShare' | 'usage30d' | 'operator'>
  >;

/**
 * Run now asks first (UX-03): it queues one run a brand and spends AI usage.
 * The question says on how many brands, and what pays: the workspace's own
 * key, by provider, or the plan's AI usage, with the most one run may use of
 * the monthly limit (the agent's Max per run) and what its runs used lately.
 * No figure the agent doesn't carry is made up: an unmetered plan or an
 * Operator (whose budget is a day's) gets the plain line.
 */
export function RunNowDialog({
  ask,
  busy,
  onConfirm,
  onCancel,
}: {
  ask: RunAsk | null;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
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

  return (
    <Dialog open={ask !== null} onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent data-slot="agent-run-dialog">
        <DialogHeader>
          <DialogTitle>{t('title', { name: ask?.name ?? '' })}</DialogTitle>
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
            <li data-slot="agent-run-brands">{t('brands', { count: ask?.runBrands ?? 0 })}</li>
          )}
          {cap && usage && usage.runs > 0 && (
            <li data-slot="agent-run-average">
              {t('usageAverage', { average: percentOf(averageShare(usage.share, usage.runs)) })}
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
          <Button data-action="agent.runConfirm" disabled={busy} onClick={onConfirm}>
            {tActions('runNow')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
