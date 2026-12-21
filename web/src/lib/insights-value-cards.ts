/**
 * Where Visibility › Overview puts its two value cards ("Ansvisor this month
 * for you" and "What we earned you", Plan v3 items 4 and 5). A new brand has
 * nothing in them yet, so for its first VALUE_CARDS_EARLY_DAYS days, and
 * only while no Action Center action is completed, a slim progress strip
 * takes their place at the top and the cards wait lower on the page (the
 * owner's mockup, 21 Dec 2026). They move back up on day 15 or at the first
 * completed action, whichever comes first.
 */

/** The days a new brand's value cards wait lower on the page. */
export const VALUE_CARDS_EARLY_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The brand's day, counted from its creation (UTC): 1 on the day it was
 * created. Null without a usable creation date.
 */
export function brandDayNumber(createdAt: string | null | undefined, now: number): number | null {
  const created = createdAt ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(created)) return null;
  const days = Math.floor(now / DAY_MS) - Math.floor(created / DAY_MS) + 1;
  return Math.max(1, days);
}

/**
 * Whether the brand may still be early: in its first VALUE_CARDS_EARLY_DAYS
 * days. Never for the demo brand (its sample data is older than it) nor
 * without a creation date.
 */
export function inValueCardsEarlyDays({
  createdAt,
  isDemo = false,
  now,
}: {
  createdAt: string | null | undefined;
  isDemo?: boolean;
  now: number;
}): boolean {
  if (isDemo) return false;
  const day = brandDayNumber(createdAt, now);
  return day !== null && day <= VALUE_CARDS_EARLY_DAYS;
}

/** The brand's first instant (its creation) to now, for the completed-actions read. */
export function sinceCreated(createdAt: string, now: number): { from: string; to: string } {
  return { from: new Date(Date.parse(createdAt)).toISOString(), to: new Date(now).toISOString() };
}
