'use client';

import { useEffect, useState } from 'react';
import { readRivalLeads } from '@/lib/prompts-reads';
import type { RivalLead } from '@/lib/rival-leads';

/**
 * The competitors ahead of the brand over the page's dates and location, on
 * every platform (rival_leads_daily), for the line above Tracked Prompts and
 * its Competitor filter. Null until read, for no brand, or when it fails.
 */
export function useRangeRivals(
  brandId: string | null,
  {
    from,
    to,
    region,
    readFor,
  }: {
    from: string;
    to?: string;
    region: string | null;
    /** What the page shows beside them: another one, and they're read again. */
    readFor: unknown;
  },
): RivalLead[] | null {
  const key = brandId ? [brandId, from, to ?? '', region ?? ''].join('|') : null;
  const [read, setRead] = useState<{ key: string; leads: RivalLead[] | null } | null>(null);
  useEffect(() => {
    if (!brandId || !key) return undefined;
    let live = true;
    readRivalLeads(brandId, { from, to, region, platform: null })
      .catch((err) => {
        console.error('Failed to read the competitors ahead:', err);
        return null;
      })
      .then((leads) => {
        if (live) setRead({ key, leads });
      });
    return () => {
      live = false;
    };
  }, [key, brandId, from, to, region, readFor]);
  return read && read.key === key ? read.leads : null;
}
