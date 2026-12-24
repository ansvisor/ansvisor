import { AlertTriangle, CheckCircle2, Minus, XCircle } from 'lucide-react';

/**
 * A check's pass, warning, fail and n/a: its icon and its color, as the
 * report's signals and Google's eligibility checks show them.
 */
export const STATUS_ICON = {
  pass: CheckCircle2,
  warn: AlertTriangle,
  fail: XCircle,
  na: Minus,
} as const;

export const STATUS_COLOR = {
  pass: 'text-green-600',
  warn: 'text-amber-500',
  fail: 'text-destructive',
  na: 'text-muted-foreground',
} as const;
