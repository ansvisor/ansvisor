'use client';

import { useCallback, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { hideCard, showCard } from '@/lib/actions/user-brand-state';
import { isCardHidden, promptViewKey } from '@/lib/user-brand-state';
import { readUserBrandState } from '@/lib/visibility-reads';

/**
 * The ready views the person took off their Views menu on the brand
 * (user_brand_state's `hidden`), read when the menu first opens. Everyone has
 * them all from the start; taking one off changes only this person's menu,
 * and `restore` brings them all back.
 */
export function useReadyViews<Id extends string>(brandId: string, ids: readonly Id[]) {
  const t = useTranslations('savedViews');
  const [read, setRead] = useState<{ brandId: string; removed: readonly Id[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const reading = useRef<string | null>(null);
  const removed = read?.brandId === brandId ? read.removed : null;

  const load = useCallback(() => {
    if (!brandId || reading.current === brandId) return;
    reading.current = brandId;
    const known = (gone: readonly Id[]) => {
      if (reading.current === brandId) setRead({ brandId, removed: gone });
    };
    readUserBrandState(brandId)
      .then((state) =>
        known(state ? ids.filter((id) => isCardHidden(state.hidden, promptViewKey(id))) : []),
      )
      // Unread, every one of them shows.
      .catch(() => known([]));
  }, [brandId, ids]);

  /** Shows the change at once and puts it back if it wasn't kept. */
  const change = async (next: readonly Id[], keep: () => Promise<{ ok: boolean }>) => {
    if (busy || !removed) return;
    setBusy(true);
    setRead({ brandId, removed: next });
    const saved = await keep().catch(() => ({ ok: false }));
    if (!saved.ok) {
      setRead((last) => (last?.brandId === brandId ? { brandId, removed } : last));
      toast.error(t('failed'));
    }
    setBusy(false);
  };

  return {
    /** The ones on the person's menu; null until read. */
    shown: removed && ids.filter((id) => !removed.includes(id)),
    /** Some were taken off. */
    canRestore: removed !== null && removed.length > 0,
    busy,
    load,
    remove: (id: Id) =>
      change([...(removed ?? []), id], () => hideCard(brandId, promptViewKey(id), null)),
    restore: () =>
      change([], async () => {
        // One at a time: each write reads the row and changes one key.
        for (const id of removed ?? []) {
          const saved = await showCard(brandId, promptViewKey(id));
          if (!saved.ok) return saved;
        }
        return { ok: true };
      }),
  };
}

export type ReadyViewsState = Omit<ReturnType<typeof useReadyViews>, 'remove'> & {
  remove: (id: string) => Promise<void>;
};
