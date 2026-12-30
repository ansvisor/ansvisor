'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { restoreTrashItem } from '@/lib/actions/trash';
import { RESTORE_WHY, type RestoreResult, type TrashKind } from '@/lib/trash';

/**
 * The message right after something was deleted, with Undo (#4240): Undo puts
 * it back from the trash and then calls `onRestored`, to show it again.
 */
export function useTrashUndo() {
  const t = useTranslations('settings.trash');
  return useCallback(
    (
      message: string,
      item: { kind: TrashKind; itemId: string },
      onRestored: () => void | Promise<void>,
    ) => {
      const undo = async () => {
        const result = await restoreTrashItem(item).catch(
          (): RestoreResult => ({ ok: false, reason: 'failed' }),
        );
        if (!result.ok) {
          const { reason } = result;
          toast.error(t('restoreFailed', { count: 1 }), {
            ...((reason === 'role' || reason === 'too_long') && {
              description: t(RESTORE_WHY[reason]),
            }),
          });
          return;
        }
        const notes = [
          result.waiting && t('restoredWaiting', { count: 1 }),
          result.lostTopic && t('restoredNoTopic', { count: 1 }),
        ].filter(Boolean);
        toast.success(t('restored', { count: 1 }), {
          ...(notes.length > 0 && { description: notes.join(' ') }),
        });
        await onRestored();
      };
      toast.success(message, {
        duration: 10_000,
        action: { label: t('undo'), onClick: () => void undo() },
      });
    },
    [t],
  );
}
