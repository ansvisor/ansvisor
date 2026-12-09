import type { ContentOpportunity, ContentOpportunityStatus } from '@/types';

/**
 * Content › Opportunities' Board (?view=board): the opportunities the list's
 * filters keep, in one column per status along their lifecycle, New →
 * Reviewed → Sent → In progress → Done (00106). Dismissed and archived ones
 * stay in the list. Only Reviewed is set by a person; the rest follow the
 * work sent from an opportunity, so a card's work is done from its panel.
 */

/** Opportunities' views: the list, or the Board. */
export const OPPORTUNITY_VIEWS = ['list', 'board'] as const;
export type OpportunityView = (typeof OPPORTUNITY_VIEWS)[number];

/** The Board's columns, left to right. */
export const OPPORTUNITY_BOARD_COLUMNS = [
  'new',
  'reviewed',
  'sent',
  'in_progress',
  'done',
] as const satisfies readonly ContentOpportunityStatus[];
export type OpportunityBoardColumn = (typeof OPPORTUNITY_BOARD_COLUMNS)[number];

/** The cards a column reads at a time: its first ones, then each "Show more". */
export const OPPORTUNITY_BOARD_CARDS = 20;

/** The most cards a column reads again after a change. */
const REREAD_MAX = 200;

/**
 * How many cards a column reads again after the list changed: as many as it
 * showed, in whole pages, so the cards it showed stay on screen.
 */
export function boardRereadLimit(shown: number): number {
  const pages = Math.max(1, Math.ceil(shown / OPPORTUNITY_BOARD_CARDS));
  return Math.min(REREAD_MAX, pages * OPPORTUNITY_BOARD_CARDS);
}

/**
 * A column's next cards after the ones read so far. One read twice (the
 * column changed between the two reads) is kept once, where it was first.
 */
export function appendOpportunityPage(
  read: readonly ContentOpportunity[],
  next: readonly ContentOpportunity[],
): ContentOpportunity[] {
  const seen = new Set(read.map((o) => o.id));
  return [...read, ...next.filter((o) => !seen.has(o.id))];
}

/** The list's filters for the Board: every column has its own status. */
export function boardFilters(filters: Record<string, string>): Record<string, string> {
  const rest = { ...filters };
  delete rest.status;
  return rest;
}
