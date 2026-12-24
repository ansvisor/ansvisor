import type { PromptWorkStatus } from '@/lib/actions/prompt-workflow';

/**
 * Tracked Prompts' Board (?layout=board): the prompts the table's filters
 * keep, in one column per work status, as Action Center's Board shows
 * actions. No new status: the columns are the Work column's (to do, in
 * progress, done), with the prompts that have none first.
 */

/** Tracked Prompts' views: the table, the Locations view (PROMPT-015b) or the Board. */
export const PROMPT_LAYOUTS = ['table', 'locations', 'board'] as const;
export type PromptLayout = (typeof PROMPT_LAYOUTS)[number];

/** The Board's columns, left to right; `none` holds the prompts with no work status. */
export const PROMPT_BOARD_COLUMNS = ['none', 'todo', 'in_progress', 'done'] as const;
export type PromptBoardColumn = (typeof PROMPT_BOARD_COLUMNS)[number];

/** The cards a column shows before "Show more", as Action Center's Board. */
export const PROMPT_BOARD_CARDS = 20;

/** A work status's column. */
export function promptBoardColumn(status: PromptWorkStatus | null): PromptBoardColumn {
  return status ?? 'none';
}

/** The prompts in each column, each kept in the order given (the table's sort). */
export function promptBoardColumns<T>(
  prompts: readonly T[],
  statusOf: (prompt: T) => PromptWorkStatus | null,
): Record<PromptBoardColumn, T[]> {
  const columns: Record<PromptBoardColumn, T[]> = {
    none: [],
    todo: [],
    in_progress: [],
    done: [],
  };
  for (const prompt of prompts) columns[promptBoardColumn(statusOf(prompt))].push(prompt);
  return columns;
}

/**
 * Where a card's button takes it: no status goes to To do, To do starts, In
 * progress is done. Done has none (null); a card's status picker sets any.
 */
export function nextPromptWorkStatus(status: PromptWorkStatus | null): PromptWorkStatus | null {
  switch (status) {
    case null:
      return 'todo';
    case 'todo':
      return 'in_progress';
    case 'in_progress':
      return 'done';
    default:
      return null;
  }
}
