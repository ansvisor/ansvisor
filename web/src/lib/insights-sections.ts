import { prevScale } from '@/lib/insights-compare';
import type { InsightsData, InsightsSection, InsightsSectionsData } from '@/lib/actions/tracking';
import { withPromptComparison } from '@/lib/insights-same-prompts';

/**
 * Overview's second read of the sections whose read failed (most often a
 * statement timeout under load): it reads only those sections
 * (getInsightsSections), never the whole page again, so a slow moment
 * doesn't double the database's work just when it is busiest.
 */

/** The automatic read waits this long, plus up to AUTO_RETRY_JITTER_MS, so open tabs don't read in step. */
export const AUTO_RETRY_MS = 2_000;
export const AUTO_RETRY_JITTER_MS = 1_500;

/** How long the automatic read of the failed sections waits: 2 to 3.5 seconds. */
export function autoRetryDelay(random: () => number = Math.random): number {
  return AUTO_RETRY_MS + Math.round(random() * AUTO_RETRY_JITTER_MS);
}

/**
 * The page's read with the sections read again put in: the ones that worked
 * replace their stand-ins, the ones that failed again stay failed, and the
 * rest stay as they were. With Same prompts on, the changes are measured on
 * the comparison again (a section read by itself comes back measured on all
 * prompts), as getInsightsData does.
 */
export function mergeInsightsSections(
  previous: InsightsData,
  asked: readonly InsightsSection[],
  read: InsightsSectionsData,
  { samePrompts }: { samePrompts: boolean },
): InsightsData {
  const failedAgain = read.failedSections.filter((s) => asked.includes(s));
  const failedSections = [
    ...(previous.failedSections ?? []).filter((s) => !asked.includes(s)),
    ...failedAgain,
  ];
  const comparisonRead = asked.includes('comparison') && !failedAgain.includes('comparison');
  const same = comparisonRead ? read.samePromptComparison : (previous.samePromptComparison ?? null);
  const merged: InsightsData = {
    ...previous,
    ...read.sections,
    samePromptComparison: same,
    failedSections,
  };
  return samePrompts && same
    ? withPromptComparison(merged, same, true, prevScale(previous.compared))
    : merged;
}
