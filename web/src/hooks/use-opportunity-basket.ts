'use client';

import { useEffect, useState } from 'react';
import { getOpportunityBasket } from '@/lib/actions/content';
import type { ContentOpportunity, OpportunityBasket } from '@/types';

/**
 * A group opportunity's basket, its clusters and their prompts, read once
 * for its card. An opportunity about one prompt has none. Its estimated AI
 * searches are no longer read (owner, 2026-12-14).
 */
export function useOpportunityBasket(opportunity: ContentOpportunity | null) {
  const id = opportunity?.id;
  const clusterId = opportunity?.clusterId;
  const [basket, setBasket] = useState<{
    id: string;
    basket: OpportunityBasket | null;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!id || !clusterId) return;
    let cancelled = false;
    getOpportunityBasket(id)
      .then((read) => !cancelled && setBasket({ id, basket: read, failed: false }))
      .catch(() => !cancelled && setBasket({ id, basket: null, failed: true }));
    return () => {
      cancelled = true;
    };
  }, [id, clusterId]);

  const read = basket?.id === id ? basket : null;
  return { basket: read?.basket ?? null, basketFailed: read?.failed ?? false };
}
