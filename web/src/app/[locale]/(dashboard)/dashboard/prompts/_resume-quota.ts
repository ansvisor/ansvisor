import type { LocationQuota } from '@/lib/actions/prompt';
import { activationDelta } from '@/lib/prompt-locations';

/** What a bulk Resume would take from the plan's prompt locations (UX-04). */
export type ResumeQuota = {
  /** Prompt locations the paused prompts among the selection bring back. */
  adding: number;
  /** Prompt locations still free on the plan, never below 0. */
  left: number;
  /** Whether all of them fit; resuming is all or nothing (setPromptsActive). */
  fits: boolean;
};

/**
 * The bulk bar's Resume line, measured as setPromptsActive meters it: every
 * paused or waiting prompt in the selection brings all its locations back.
 * Null when there is nothing to say: no quota loaded yet, a plan without a
 * limit, or nothing to resume.
 */
export function resumeQuota(
  selected: readonly {
    isActive: boolean;
    regions?: readonly unknown[] | null;
    dailyRuns?: number | null;
  }[],
  quota: LocationQuota | null,
): ResumeQuota | null {
  if (!quota || quota.maxPrompts === -1) return null;
  const adding = activationDelta(selected);
  if (adding <= 0) return null;
  const left = Math.max(0, quota.maxPrompts - quota.used);
  return { adding, left, fits: adding <= left };
}
