import type { CSSProperties } from 'react';

/**
 * The tables' value pills (You vs. rivals, Topics you win and lose): the
 * owner's warm amber, mixed into the card more strongly the higher a value
 * is against the table's best, so the same pill reads on the light and the
 * dark theme. A plain module: both cards and their tests import it.
 */
export const HEAT_PILL =
  'inline-block min-w-[3rem] rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums';

/** The pill's colour: 12% amber at 0, 60% at the table's best; none without a value. */
export function amberHeat(value: number | null, max: number): CSSProperties | undefined {
  if (value === null || max <= 0) return undefined;
  const strength = Math.round(12 + (Math.min(Math.max(0, value), max) / max) * 48);
  return {
    backgroundColor: `color-mix(in oklab, var(--color-amber-500) ${strength}%, transparent)`,
  };
}
