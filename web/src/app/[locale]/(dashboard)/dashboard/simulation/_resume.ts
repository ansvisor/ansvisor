import type { PackReturn } from '@/lib/simulation/packs';

/**
 * Where someone was in the simulation when they went to buy packs, so that
 * they come back to the same step with what they had picked. In this browser
 * tab only, and for a while: it is read once, by what opens again.
 */
export interface Kept {
  /** The view's own part. */
  page?: string;
  /** The journey's prompt, and what was ticked on it. */
  mapped?: string | null;
  ticked?: string[];
  /** The set-up's picks, as it keeps them. */
  form?: unknown;
  /** The start from a page, where that was open. */
  target?: unknown;
}

const KEY = 'simulation.place';
const HOURS_2 = 2 * 3_600_000;

export function keepPlace(brandId: string, side: PackReturn, kept: Kept) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ brandId, side, at: Date.now(), kept }));
  } catch {
    // Without it the simulation opens as it always does.
  }
}

/** What was kept for this brand and side; null for none, another's or an old one. */
export function placeOf(brandId: string | null, side: PackReturn): Kept | null {
  if (typeof window === 'undefined') return null;
  try {
    const was = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    return was?.brandId === brandId && was.side === side && Date.now() - was.at < HOURS_2
      ? was.kept
      : null;
  } catch {
    return null;
  }
}

export function forgetPlace() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // As above.
  }
}
