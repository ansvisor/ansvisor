'use client';

import { useEffect, useState } from 'react';
import { useBrandRead } from '@/components/brand-visibility/shell-context';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import type { InsightsOpportunities } from '@/lib/actions/tracking';
import { getInsightsOpportunities } from '@/lib/visibility-reads';

/** How often the card reads again while the brand's first list is written: a stored read, no AI. */
export const FIRST_LIST_POLL_MS = 30_000;
/** Reads again at most that often (15 minutes); a list that comes later shows on the next visit. */
export const FIRST_LIST_POLLS = 30;

/**
 * The Opportunities card's read, kept for the brand (useBrandRead). While
 * the brand's first list is being written (the server writes it once the
 * first answers are in), it reads again every FIRST_LIST_POLL_MS, while the
 * tab is in view, FIRST_LIST_POLLS times at most: the list shows by itself.
 * A read-only workspace or the demo brand starts nothing, so it doesn't wait.
 */
export function useOpportunities(
  brandId: string | null | undefined,
): InsightsOpportunities | undefined {
  const { isLocked } = useUpgradeGate();
  const [version, setVersion] = useState(0);
  const opportunities = useBrandRead('opportunities', brandId, getInsightsOpportunities, version);
  const waiting = opportunities?.firstListPending === true && !isLocked;

  useEffect(() => {
    if (!waiting || !brandId) return;
    let polls = 0;
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      polls += 1;
      if (polls >= FIRST_LIST_POLLS) clearInterval(timer);
      setVersion((v) => v + 1);
    }, FIRST_LIST_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, brandId]);

  return opportunities;
}
