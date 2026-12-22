'use client';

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

/**
 * "Send this task to your workflow?" (UX-02), as Content's Send to Workflow
 * asks: where it goes, naming the webhook's host only, and that Ansvisor
 * can't take it back. Open while `open` is set.
 */
export function TaskWebhookDialog({
  open,
  host,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  host: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('actionCenter.actionsPage.drawer.send.confirm');
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{host ? t('body', { host }) : t('bodyNoHost')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button onClick={onConfirm}>
            <Send className="h-3.5 w-3.5" />
            {t('send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
