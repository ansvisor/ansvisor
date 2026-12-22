'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { hideCard, readUserBrandState, showCard } from '@/lib/actions/user-brand-state';
import { LEDGER_SETUP_CARD, isCardHidden } from '@/lib/user-brand-state';

export interface LedgerSetupHidden {
  /** Whether the person hid the ways to track revenue on the brand; null while it reads. */
  hidden: boolean | null;
  hide: () => void;
  show: () => void;
}

/**
 * Whether AI Traffic › Revenue ledger's ways to track revenue are hidden, for
 * the person on the brand (user_brand_state.hidden, LEDGER_SETUP_CARD), so it
 * holds on every device. The card's × hides them and the tab's … menu shows
 * them again. A change shows at once and goes back, with a toast, when it
 * can't be kept. Hidden or not is UI state: it works on a read-only
 * workspace, as the other hidden cards do. When it can't be read, the ways
 * show.
 */
export function useLedgerSetupHidden(brandId: string): LedgerSetupHidden {
  const t = useTranslations('traffic.ledger.empty');
  const [state, setState] = useState<{ brandId: string; hidden: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    readUserBrandState(brandId)
      .then((read) => {
        if (!cancelled)
          setState({ brandId, hidden: !!read && isCardHidden(read.hidden, LEDGER_SETUP_CARD) });
      })
      .catch(() => {
        if (!cancelled) setState({ brandId, hidden: false });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId]);

  const change = useCallback(
    (hidden: boolean) => {
      setState({ brandId, hidden });
      const kept = hidden
        ? hideCard(brandId, LEDGER_SETUP_CARD, null)
        : showCard(brandId, LEDGER_SETUP_CARD);
      kept
        .then((result) => {
          if (!result.ok) throw new Error(result.error);
        })
        .catch(() => {
          setState({ brandId, hidden: !hidden });
          toast.error(t('hideFailed'));
        });
    },
    [brandId, t],
  );

  return {
    hidden: state?.brandId === brandId ? state.hidden : null,
    hide: useCallback(() => change(true), [change]),
    show: useCallback(() => change(false), [change]),
  };
}
