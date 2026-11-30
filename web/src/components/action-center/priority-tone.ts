import type { PriorityLevel } from '@/lib/action-center/priority';

/**
 * Each priority level's colours, light and dark: the list's priority badge
 * and the Actions summary's "Start here" level read the same ones.
 */
export const PRIORITY_BADGE: Record<PriorityLevel, string> = {
  critical: 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400',
  high: 'border-orange-500/30 bg-orange-500/10 text-orange-600 dark:text-orange-400',
  medium: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  low: 'border-border bg-muted/50 text-muted-foreground',
};
