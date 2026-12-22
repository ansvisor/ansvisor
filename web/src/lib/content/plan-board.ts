import type { PlanRow } from './plan';

/**
 * Content › Plan's Board (?view=board): the rows the cards and the page-type
 * mix keep, in one column per step of their draft, each in the Plan's order.
 * A row has no status of its own: it moves as its draft does. The Plan
 * attaches only drafts still being written (draft, in review, ready); a
 * published one leaves the Plan with its opportunity.
 */

/** Plan's views: the list, or the Board. */
export const PLAN_VIEWS = ['list', 'board'] as const;
export type PlanView = (typeof PLAN_VIEWS)[number];

/** The Board's columns, left to right; `not_started` holds the rows with no draft yet. */
export const PLAN_BOARD_COLUMNS = ['not_started', 'draft', 'in_review', 'ready'] as const;
export type PlanBoardColumn = (typeof PLAN_BOARD_COLUMNS)[number];

/** The cards a column shows before "Show more", as the other Boards. */
export const PLAN_BOARD_CARDS = 20;

/**
 * A row's column, from its draft: none yet is Not started; a draft whose
 * status wasn't read is being written; a published one, which the Plan
 * doesn't attach, would be past Ready.
 */
export function planBoardColumn(row: Pick<PlanRow, 'draft'>): PlanBoardColumn {
  if (!row.draft) return 'not_started';
  switch (row.draft.status) {
    case 'in_review':
      return 'in_review';
    case 'ready':
    case 'published':
      return 'ready';
    default:
      return 'draft';
  }
}

/** The rows in each column, each kept in the order given (the Plan's ranking). */
export function planBoardColumns<T extends Pick<PlanRow, 'draft'>>(
  rows: readonly T[],
): Record<PlanBoardColumn, T[]> {
  const columns: Record<PlanBoardColumn, T[]> = {
    not_started: [],
    draft: [],
    in_review: [],
    ready: [],
  };
  for (const row of rows) columns[planBoardColumn(row)].push(row);
  return columns;
}
