import { useMemo } from 'react';
import { usePlanContext } from '@/components/providers/plan-provider';
import { ALL_MODELS, ALL_SCRAPERS, PROMPT_SCRAPERS } from '@/config/prompt-options';
import { PLANS } from '@/config/plans';

/**
 * Plan- and brand-scoped engine lists shared by the Add / Edit prompt dialogs
 * and Generate by topic. Shopping tracking is opt-in per brand (#155): the
 * engine is hidden entirely when the pref is off. The write actions strip it
 * server-side too.
 */
export function useAllowedEngines(shoppingEnabled: boolean) {
  const { planId, allowedModelIds: planAllowedModelIds, promptPlatformIds } = usePlanContext();

  // Where the plan has tracking slots, the platforms with slots (00564).
  const allowedScraperIds = useMemo(() => {
    const allowed = PLANS[planId].limits.allowedScrapers;
    const ids: string[] = promptPlatformIds
      ? [...promptPlatformIds]
      : allowed
        ? [...allowed]
        : ALL_SCRAPERS.map((s) => s.id);
    return shoppingEnabled ? ids : ids.filter((id) => id !== 'chatgpt-shopping');
  }, [planId, promptPlatformIds, shoppingEnabled]);
  const allowedModelIds = useMemo(
    () => planAllowedModelIds ?? ALL_MODELS.map((m) => m.id),
    [planAllowedModelIds],
  );
  const visibleScrapers = useMemo(
    () => PROMPT_SCRAPERS.filter((s) => allowedScraperIds.includes(s.id)),
    [allowedScraperIds],
  );
  const visibleModels = useMemo(
    () => ALL_MODELS.filter((m) => allowedModelIds.includes(m.id)),
    [allowedModelIds],
  );

  return { allowedScraperIds, allowedModelIds, visibleScrapers, visibleModels };
}
