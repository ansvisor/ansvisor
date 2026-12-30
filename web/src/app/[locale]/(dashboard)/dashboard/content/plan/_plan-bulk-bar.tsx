'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { EyeOff, Sparkles } from 'lucide-react';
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

/** The titles the confirmation names; the rest are counted. */
const NAMED = 5;

/**
 * The bar under the Plan's list once rows are ticked, as the Actions list's:
 * how many, Create (their drafts, one after another), Hide (the row menu's Hide from the plan, asked once with how
 * many) and Clear. It stays in sight at the bottom while the page scrolls.
 */
export function PlanBulkBar({
  titles,
  busy,
  onCreate,
  onHide,
  onClear,
}: {
  /** The ticked rows' titles, as the list shows them. */
  titles: string[];
  /** A bulk change is on its way: the buttons wait. */
  busy: boolean;
  /** Opens the question before their drafts are made. */
  onCreate: () => void;
  onHide: () => void;
  onClear: () => void;
}) {
  const t = useTranslations('contentEditor.plan.bulk');
  const [confirming, setConfirming] = useState(false);
  const count = titles.length;
  if (count === 0) return null;

  return (
    <>
      <div
        role="toolbar"
        aria-label={t('selected', { count })}
        className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center gap-2 rounded-xl bg-foreground py-2 ps-4 pe-2 text-sm text-background shadow-lg"
      >
        <span className="whitespace-nowrap font-medium tabular-nums">
          {t('selected', { count })}
        </span>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-background/20" />
        <Button
          size="sm"
          variant="ghost"
          data-action="plan.bulkCreate"
          disabled={busy}
          className="h-8 text-background hover:bg-background/15 hover:text-background"
          onClick={onCreate}
        >
          <Sparkles className="h-3.5 w-3.5" />
          {t('create')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-action="plan.bulkHide"
          disabled={busy}
          className="h-8 text-background hover:bg-background/15 hover:text-background"
          onClick={() => setConfirming(true)}
        >
          {busy ? <LoadingDots /> : <EyeOff className="h-3.5 w-3.5" />}
          {t('hide')}
        </Button>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-background/20" />
        <Button
          size="sm"
          variant="ghost"
          data-action="plan.bulkClear"
          disabled={busy}
          className="h-8 text-background hover:bg-background/15 hover:text-background"
          onClick={onClear}
        >
          {t('clear')}
        </Button>
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('hideTitle', { count })}</DialogTitle>
            <DialogDescription>{t('hideConfirm')}</DialogDescription>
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
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
            <DialogClose render={<Button data-action="plan.bulkHideConfirm" onClick={onHide} />}>
              {t('hide')}
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
