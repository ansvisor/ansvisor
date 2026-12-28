'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { useAiUsage } from '@/components/providers/ai-usage-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LoadingDots } from '@/components/ui/loading-dots';
import {
  draftsThatFit,
  isLive,
  stopReason,
  type QueuedDraft,
  type QueueStatus,
} from '@/lib/content/draft-queue';
import { cn } from '@/lib/utils';

/** Waiting in grey, Writing in blue, a draft ready in green, Failed in red, Stopped in amber. */
const STATUS_BADGE: Record<QueueStatus, string> = {
  waiting: 'text-muted-foreground',
  writing: 'border-blue-600/30 text-blue-700 dark:border-blue-400/30 dark:text-blue-400',
  done: 'border-green-600/30 text-green-700 dark:border-green-400/30 dark:text-green-400',
  failed: 'border-red-600/30 text-red-700 dark:border-red-400/30 dark:text-red-400',
  stopped: 'border-amber-600/30 text-amber-700 dark:border-amber-400/30 dark:text-amber-400',
};

/** Where a row's draft stands in the queue; a stopped one says why behind its (i). */
export function QueueBadge({ item }: { item: QueuedDraft }) {
  const t = useTranslations('contentEditor.plan.queue');
  const reason = stopReason(item);
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <Badge
        variant="outline"
        data-queue={item.status}
        className={cn('font-normal', STATUS_BADGE[item.status])}
      >
        {t(`status.${item.status}`)}
      </Badge>
      {reason && <InfoTip label={t('status.stopped')} text={t(`reasons.${reason}`)} />}
    </span>
  );
}

/**
 * Above the list while drafts are made in order, and after they stopped
 * early: how far they are, and Cancel for those not started.
 */
export function PlanQueueStrip({
  items,
  canCancel,
  busy,
  onCancel,
}: {
  items: QueuedDraft[];
  canCancel: boolean;
  busy: boolean;
  onCancel: () => void;
}) {
  const t = useTranslations('contentEditor.plan.queue');
  const live = items.some(isLive);
  const waiting = items.filter((item) => item.status === 'waiting').length;
  const writing = items.filter((item) => item.status === 'writing').length;
  const stopped = items.filter((item) => item.status === 'stopped');
  const reason = stopped.map(stopReason).find((r) => r !== null) ?? null;
  if (!live && !reason) return null;

  return (
    <div
      role="status"
      data-slot="plan-queue"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
    >
      {live ? (
        <>
          <span className="inline-flex items-center gap-1.5 font-medium">
            {t('progress', { writing, waiting })}
            <InfoTip label={t('about')} text={t('hint')} />
          </span>
          {canCancel && waiting > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="ms-auto"
              disabled={busy}
              data-action="plan.queue.cancelWaiting"
              onClick={onCancel}
            >
              {t('cancelWaiting')}
            </Button>
          )}
        </>
      ) : (
        <span>
          {t('stopped', { count: stopped.length })} {reason && t(`reasons.${reason}`)}
        </span>
      )}
    </div>
  );
}

/**
 * Asked once before the picked rows' drafts are made: how many, how many the
 * AI usage left is enough for, that they come one after another, and which
 * of the picked rows are left out.
 */
export function PlanCreateDialog({
  open,
  titles,
  optimize,
  others,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  /** The drafts to be made, in the list's order. */
  titles: string[];
  /** Picked rows on an existing page: made one at a time from their own button. */
  optimize: number;
  /** Picked rows that have a draft already, or are in the queue. */
  others: number;
  onOpenChange: (open: boolean) => void;
  /** Resolves once they are in the queue, or it couldn't be. */
  onConfirm: () => Promise<void>;
}) {
  const t = useTranslations('contentEditor.plan.create');
  const tBulk = useTranslations('contentEditor.plan.bulk');
  const { usage } = useAiUsage();
  const [starting, setStarting] = useState(false);
  // Two presses before the button turns off ask once.
  const sent = useRef(false);
  const count = titles.length;
  const fits = draftsThatFit(usage);
  const enough = fits === null || fits >= count;

  const confirm = async () => {
    if (sent.current) return;
    sent.current = true;
    setStarting(true);
    try {
      await onConfirm();
    } finally {
      sent.current = false;
      setStarting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !starting && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{count > 0 ? t('title', { count }) : t('noneTitle')}</DialogTitle>
          <DialogDescription>{count > 0 ? t('order') : t('none')}</DialogDescription>
        </DialogHeader>
        {count > 0 && (
          <ol className="max-h-40 list-decimal space-y-1 overflow-y-auto ps-5 text-sm [overflow-wrap:anywhere]">
            {titles.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ol>
        )}
        {(optimize > 0 || others > 0) && count > 0 && (
          <div className="space-y-1 text-xs text-muted-foreground">
            {optimize > 0 && <p>{t('leftOptimize', { count: optimize })}</p>}
            {others > 0 && <p>{t('leftOthers', { count: others })}</p>}
          </div>
        )}
        {count > 0 && fits !== null && (
          <p
            data-slot="plan-create-usage"
            className={cn(
              'rounded-lg border px-3 py-2 text-xs',
              enough
                ? 'bg-muted/40 text-muted-foreground'
                : 'border-amber-600/30 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/30 dark:text-amber-200',
            )}
          >
            {enough ? t('enough', { count: fits }) : t('notEnough', { count: fits })}
          </p>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={starting} />}>
            {tBulk('cancel')}
          </DialogClose>
          {count > 0 && (
            <Button
              data-action="plan.bulkCreateConfirm"
              className="gap-2"
              disabled={starting}
              onClick={() => void confirm()}
            >
              {starting && <LoadingDots />}
              {tBulk('create')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
