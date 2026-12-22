/**
 * A prompt's Visibility score's colour, as the Tracked Prompts table and its
 * Board show it: green from 70, amber from 40, red below.
 */
export function visibilityColorClass(score: number): string {
  if (score >= 70) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 40) return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

/** The score's bar, in the same colours. */
export function visibilityBarClass(score: number): string {
  if (score >= 70) return 'bg-emerald-500';
  if (score >= 40) return 'bg-amber-500';
  return 'bg-red-500';
}
