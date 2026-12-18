import type { ActionItem } from '@/lib/actions/action-center';
import type { ActionStatus } from '@/lib/action-center/registry';
import { comparePriority } from '@/lib/action-center/priority';

/**
 * The Actions tab's Board (development plan, item 02): the same actions as
 * the list, in one column per status, each ordered by the Priority Score as
 * Today ranks them. No new status: the columns are the statuses the list
 * already has (registry.ts), Dismissed left out, and work waiting for
 * someone's approval is a badge on its card, not a column of its own.
 */

/** List, the default, or Board: `?view=board`. */
export const ACTION_VIEWS = ['list', 'board', 'summary'] as const;
export type ActionView = (typeof ACTION_VIEWS)[number];
export const DEFAULT_ACTION_VIEW: ActionView = 'list';

/** The Board's columns, left to right. */
export const BOARD_COLUMNS = ['new', 'in_progress', 'on_hold', 'completed'] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** How long a completed action stays on the Board; older ones are on History. */
export const BOARD_COMPLETED_DAYS = 30;

/** The cards a column shows before "Show more". */
export const BOARD_COLUMN_CARDS = 20;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The actions in each column, highest priority first. Dismissed actions,
 * those the nightly pass replaced, and those completed more than
 * BOARD_COMPLETED_DAYS ago are left out.
 */
export function boardColumns(
  actions: readonly ActionItem[],
  now: Date = new Date(),
): Record<BoardColumn, ActionItem[]> {
  const columns: Record<BoardColumn, ActionItem[]> = {
    new: [],
    in_progress: [],
    on_hold: [],
    completed: [],
  };
  const completedSince = now.getTime() - BOARD_COMPLETED_DAYS * DAY_MS;
  for (const action of actions) {
    if (!(BOARD_COLUMNS as readonly ActionStatus[]).includes(action.status)) continue;
    if (action.status === 'completed') {
      if (action.replaced) continue;
      const updated = Date.parse(action.updatedAt);
      if (Number.isNaN(updated) || updated < completedSince) continue;
    }
    columns[action.status as BoardColumn].push(action);
  }
  for (const column of BOARD_COLUMNS) {
    columns[column].sort(
      column === 'completed'
        ? // The latest done first: what was just finished is what people look for.
          (a, b) => b.updatedAt.localeCompare(a.updatedAt) || comparePriority(a, b)
        : comparePriority,
    );
  }
  return columns;
}

/**
 * Where a card's button takes it: New starts, In progress is done, On hold
 * resumes. Completed has none.
 */
export function nextBoardStatus(status: ActionStatus): ActionStatus | null {
  switch (status) {
    case 'new':
      return 'in_progress';
    case 'in_progress':
      return 'completed';
    case 'on_hold':
      return 'in_progress';
    default:
      return null;
  }
}

/** One of its tasks or drafts waits for someone's approval (its yellow dot's reasons). */
export function isInReview(action: Pick<ActionItem, 'status' | 'dotFacts'>): boolean {
  if (action.status === 'completed' || action.status === 'dismissed') return false;
  return Boolean(action.dotFacts?.taskWaiting || action.dotFacts?.draftInReview);
}
