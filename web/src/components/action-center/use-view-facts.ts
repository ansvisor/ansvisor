'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { getPlaybook, getTodayOverview, getTodayStanding } from '@/lib/action-center-reads';
import {
  isFactFresh,
  onViewFacts,
  playbookFactOf,
  rememberViewFacts,
  viewFactsOf,
  type FactPart,
  type ViewFacts,
} from '@/lib/action-center/view-facts';
import { viewerTimeZone } from '@/lib/time-zone';

const NONE: ViewFacts = {};

/** What the Actions tab's three views know of the brand so far. */
export function useViewFacts(brandId: string | null): ViewFacts {
  return useSyncExternalStore(
    onViewFacts,
    () => viewFactsOf(brandId),
    () => NONE,
  );
}

/** One part, read through the Action Center's route. */
async function readPart(brandId: string, part: FactPart): Promise<ViewFacts> {
  if (part === 'overview') {
    const read = await getTodayOverview(brandId, viewerTimeZone());
    return {
      lastRunAt: read.lastRunAt,
      zone: read.zone,
      doneThisWeek: read.doneThisWeek,
      measuring: read.measuring ?? null,
      openActions: read.openActions,
    };
  }
  if (part === 'standing') return { standing: await getTodayStanding(brandId) };
  return { playbook: playbookFactOf(await getPlaybook(brandId)) };
}

/**
 * Reads the parts a view doesn't read itself, those no view of this visit
 * read in the last minutes. A part that can't be read keeps what was known,
 * or shows its dash.
 */
export function useFillViewFacts(brandId: string | null, parts: readonly FactPart[]) {
  const wanted = parts.join(',');
  useEffect(() => {
    if (!brandId) return;
    for (const part of wanted.split(',').filter(Boolean) as FactPart[]) {
      if (isFactFresh(brandId, part)) continue;
      readPart(brandId, part).then(
        (facts) => rememberViewFacts(brandId, facts, part),
        () => {
          const known = viewFactsOf(brandId);
          rememberViewFacts(brandId, {
            ...(part === 'overview' && known.doneThisWeek === undefined
              ? { doneThisWeek: null }
              : {}),
            ...(part === 'standing' && known.standing === undefined ? { standing: null } : {}),
            ...(part === 'playbook' && known.playbook === undefined ? { playbook: null } : {}),
          });
        },
      );
    }
  }, [brandId, wanted]);
}
