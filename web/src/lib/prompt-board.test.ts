import { describe, expect, it } from 'vitest';
import {
  PROMPT_BOARD_COLUMNS,
  nextPromptWorkStatus,
  promptBoardColumn,
  promptBoardColumns,
} from './prompt-board';
import type { PromptWorkStatus } from '@/lib/actions/prompt-workflow';

/**
 * Tracked Prompts' Board: one column per work status, the prompts with none
 * first, each in the order it is given (the table's sort).
 */

type Row = { id: string; workStatus: PromptWorkStatus | null };

describe('promptBoardColumns', () => {
  it('puts each prompt in its work status column, none first, in the order given', () => {
    const rows: Row[] = [
      { id: 'a', workStatus: 'done' },
      { id: 'b', workStatus: null },
      { id: 'c', workStatus: 'todo' },
      { id: 'd', workStatus: 'in_progress' },
      { id: 'e', workStatus: null },
      { id: 'f', workStatus: 'todo' },
    ];
    const columns = promptBoardColumns(rows, (row) => row.workStatus);
    expect(PROMPT_BOARD_COLUMNS).toEqual(['none', 'todo', 'in_progress', 'done']);
    expect(columns.none.map((r) => r.id)).toEqual(['b', 'e']);
    expect(columns.todo.map((r) => r.id)).toEqual(['c', 'f']);
    expect(columns.in_progress.map((r) => r.id)).toEqual(['d']);
    expect(columns.done.map((r) => r.id)).toEqual(['a']);
  });

  it('reads the status through the given function, so changes not saved yet count', () => {
    const rows: Row[] = [{ id: 'a', workStatus: null }];
    const columns = promptBoardColumns(rows, () => 'in_progress');
    expect(columns.none).toEqual([]);
    expect(columns.in_progress.map((r) => r.id)).toEqual(['a']);
  });

  it('gives every column, empty ones too', () => {
    expect(promptBoardColumns([], () => null)).toEqual({
      none: [],
      todo: [],
      in_progress: [],
      done: [],
    });
  });
});

describe('a card’s next step', () => {
  it('goes from no status to To do, To do to In progress, In progress to Done', () => {
    expect(nextPromptWorkStatus(null)).toBe('todo');
    expect(nextPromptWorkStatus('todo')).toBe('in_progress');
    expect(nextPromptWorkStatus('in_progress')).toBe('done');
  });

  it('has none from Done', () => {
    expect(nextPromptWorkStatus('done')).toBeNull();
  });

  it('names no status’s column none', () => {
    expect(promptBoardColumn(null)).toBe('none');
    expect(promptBoardColumn('todo')).toBe('todo');
  });
});
