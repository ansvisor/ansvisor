'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getBrandPrompts } from '@/lib/actions/tracking';
import { runAllScope, type RunAllScope } from '@/lib/run-all-scope';

type Count = { kind: 'loading' } | { kind: 'failed' } | ({ kind: 'ready' } & RunAllScope);

/**
 * Run All asks first (UX-14, as the agents' Run now does): it asks every
 * active prompt on its platforms now, each answer a paid request on the
 * keys this install uses. The question says how many prompts, on which
 * platforms, and the most answers that makes, read as it opens. A count
 * that can't be read still lets the run start, with the plain line.
 */
export function RunAllDialog({
  brandId,
  open,
  onConfirm,
  onCancel,
}: {
  brandId: string;
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent data-slot="run-all-dialog">
        {/* Mounted with each opening: the count is read again every time. */}
        {open && <RunAllQuestion brandId={brandId} onConfirm={onConfirm} onCancel={onCancel} />}
      </DialogContent>
    </Dialog>
  );
}

function RunAllQuestion({
  brandId,
  onConfirm,
  onCancel,
}: {
  brandId: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('brandVisibility.runAllConfirm');
  const [count, setCount] = useState<Count>({ kind: 'loading' });

  useEffect(() => {
    let live = true;
    getBrandPrompts(brandId).then(
      (prompts) => {
        if (live) setCount({ kind: 'ready', ...runAllScope(prompts) });
      },
      () => {
        if (live) setCount({ kind: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [brandId]);

  const empty = count.kind === 'ready' && count.prompts === 0;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>{t('cost')}</DialogDescription>
      </DialogHeader>
      {count.kind === 'loading' ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          {t('counting')}
        </p>
      ) : count.kind === 'failed' ? (
        <p className="text-sm text-muted-foreground">{t('uncounted')}</p>
      ) : empty ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="space-y-1 text-sm text-muted-foreground">
          <li data-slot="run-all-scope">
            {t('scope', { prompts: count.prompts, platforms: count.platforms.length })}
          </li>
          <li data-slot="run-all-platforms">{count.platforms.join(', ')}</li>
          <li data-slot="run-all-answers">{t('answers', { count: count.answers })}</li>
        </ul>
      )}
      <DialogFooter>
        <Button variant="outline" data-action="runAll.cancel" onClick={onCancel}>
          {t('cancel')}
        </Button>
        <Button
          data-action="runAll.confirm"
          disabled={count.kind === 'loading' || empty}
          onClick={onConfirm}
        >
          {t('confirm')}
        </Button>
      </DialogFooter>
    </>
  );
}
