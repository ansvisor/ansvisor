import { SUGGESTION_STAGES, type SuggestionStage } from '@/lib/funnel-stages';

/**
 * The funnel stage of the suggestion list a member last asked for, per
 * brand: Find New Prompts' menu, or "balanced" from its button. The list
 * filled up as it runs low is written for it too (owner, 2026-12-15). Kept
 * in this browser, as the editor's last draft is; storage unavailable
 * (private mode), or a value it doesn't know, leaves none.
 */
const lastStageKey = (brandId: string) => `aeo:suggestion-stage:${brandId}`;

export function readLastSuggestionStage(brandId: string): SuggestionStage | null {
  try {
    const kept = localStorage.getItem(lastStageKey(brandId));
    return SUGGESTION_STAGES.find((stage) => stage === kept) ?? null;
  } catch {
    return null;
  }
}

export function writeLastSuggestionStage(brandId: string, stage: SuggestionStage): void {
  try {
    localStorage.setItem(lastStageKey(brandId), stage);
  } catch {
    // Not kept: the list is filled up for every stage instead.
  }
}
