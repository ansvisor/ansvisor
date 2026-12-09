'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
// Side by side with the page's other reads (content-reads.ts).
import { getWorkflowDestination } from '@/lib/content-reads';
import type { WorkflowDestination } from '@/lib/content/workflow-destination';

/**
 * Send to workflow's question and where it goes (UX-02), shared by the
 * Opportunities list (bulk bar, row menu, the drawer's panel) and an
 * opportunity's own page.
 */

/** The brand's webhook as Send to workflow sees it: null while unread, 'unknown' when the read failed. */
export type WorkflowState = WorkflowDestination | 'unknown' | null;

/**
 * Reads where Send to workflow posts for the brand, when `enabled` (admins
 * and managers), and again when `reads` changes (the settings closed).
 */
export function useWorkflowDestination(
  brandId: string | null | undefined,
  enabled: boolean,
  reads = 0,
): WorkflowState {
  const [state, setState] = useState<{ key: string; destination: WorkflowState } | null>(null);
  const key = `${brandId ?? ''}|${reads}`;
  useEffect(() => {
    if (!brandId || !enabled) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => getWorkflowDestination(brandId))
      .then((destination): WorkflowState => destination)
      .catch(() => 'unknown' as const)
      .then((destination) => {
        if (!cancelled) setState({ key, destination });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, enabled, key]);
  // The last read stays while the next one for the same brand runs.
  return brandId && state?.key.startsWith(`${brandId}|`) ? state.destination : null;
}

/** No webhook takes opportunities: Connect a workflow instead of Send. */
export const workflowMissing = (state: WorkflowState) =>
  state !== null && state !== 'unknown' && !state.ready;

/** The webhook's host, when known. */
export const workflowHost = (state: WorkflowState) =>
  state && state !== 'unknown' ? state.host : null;

/** "Send N to your workflow?", naming the webhook's host only; open while `count` is set. */
export function WorkflowSendDialog({
  count,
  host,
  onConfirm,
  onCancel,
}: {
  count: number | null;
  host: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('content');
  const n = count ?? 0;
  return (
    <Dialog open={count !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('sendConfirm.title', { count: n })}</DialogTitle>
          <DialogDescription>
            {host
              ? t('sendConfirm.body', { count: n, host })
              : t('sendConfirm.bodyNoHost', { count: n })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button onClick={onConfirm}>
            <Send className="h-3.5 w-3.5" />
            {t('sendConfirm.send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
