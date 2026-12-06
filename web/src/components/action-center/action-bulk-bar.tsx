'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2, Trash2, X } from 'lucide-react';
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
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import type { ActionDismissReason } from '@/lib/action-center/registry';
import { DismissReasonDialog } from './dismiss-reason-dialog';

/** The titles the delete confirmation names; the rest are counted. */
const NAMED = 5;

/**
 * The bar under the Actions list once rows are ticked (owner's mockup, 7 Dec
 * 2026): how many, Dismiss (asking why once, as the row menu does), Delete
 * (one confirmation naming them) and Clear. It stays in sight at the bottom
 * while the list scrolls. A read-only workspace gets the upgrade dialog.
 */
export function ActionBulkBar({
  titles,
  busy,
  onDismiss,
  onDelete,
  onClear,
}: {
  /** The ticked actions' titles, as the list shows them. */
  titles: string[];
  /** A bulk change is on its way: the buttons wait. */
  busy: boolean;
  onDismiss: (reason: ActionDismissReason | null) => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const t = useTranslations('actionCenter.actionsPage.bulk');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const [dismissing, setDismissing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const count = titles.length;
  if (count === 0) return null;

  return (
    <>
      <div
        role="toolbar"
        aria-label={t('selected', { count })}
        className="sticky bottom-4 z-20 mx-auto flex w-fit items-center gap-2 rounded-xl bg-foreground py-2 ps-4 pe-2 text-sm text-background shadow-lg"
      >
        <span className="font-medium tabular-nums">{t('selected', { count })}</span>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-background/20" />
        <Button
          size="sm"
          variant="ghost"
          data-action="actions.bulkDismiss"
          disabled={busy}
          className="h-8 text-background hover:bg-background/15 hover:text-background"
          onClick={guard(() => setDismissing(true), { action: tActions('changeActionStatus') })}
        >
          <X className="h-3.5 w-3.5" />
          {t('dismiss')}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          data-action="actions.bulkDelete"
          disabled={busy}
          className="h-8"
          onClick={guard(() => setConfirming(true), { action: tActions('deleteActions') })}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Trash2 className="h-3.5 w-3.5" />
          )}
          {t('delete')}
        </Button>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-background/20" />
        <Button
          size="sm"
          variant="ghost"
          data-action="actions.bulkClear"
          disabled={busy}
          className="h-8 text-background hover:bg-background/15 hover:text-background"
          onClick={onClear}
        >
          {t('clear')}
        </Button>
      </div>

      <DismissReasonDialog open={dismissing} onOpenChange={setDismissing} onChoose={onDismiss} />

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('deleteTitle', { count })}</DialogTitle>
            <DialogDescription>{t('deleteConfirm')}</DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1 rounded-md border bg-muted/40 py-2.5 ps-7 pe-3 text-sm">
            {titles.slice(0, NAMED).map((title, i) => (
              <li key={i} className="truncate">
                {title}
              </li>
            ))}
            {count > NAMED && (
              <li className="text-muted-foreground">{t('more', { count: count - NAMED })}</li>
            )}
          </ul>
          <p className="text-xs text-muted-foreground">{t('dismissInstead')}</p>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
            <DialogClose
              render={
                <Button
                  variant="destructive"
                  data-action="actions.bulkDeleteConfirm"
                  onClick={onDelete}
                />
              }
            >
              {t('deleteButton', { count })}
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
