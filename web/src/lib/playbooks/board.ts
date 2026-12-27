import type { StepAction } from '@/lib/playbooks/definitions';
import type { PlaybookPhaseStatus, PlaybookStep } from '@/lib/playbooks/state';

/**
 * Action Center › Playbook's Board (Plan v3, item 8): the playbook's steps
 * in three columns. A step has no status of its own to move: it ticks
 * itself from the brand's data (state.ts), so its column is read from that
 * state. Done is a step done or skipped; In progress, one whose data is on
 * its way (waiting) or whose count has started; To do, the rest.
 */

/** List, the default, or Board: `?view=board`, as the Actions tab keeps it. */
export const PLAYBOOK_VIEWS = ['list', 'board'] as const;
export type PlaybookView = (typeof PLAYBOOK_VIEWS)[number];
export const DEFAULT_PLAYBOOK_VIEW: PlaybookView = 'list';

export const PLAYBOOK_BOARD_COLUMNS = ['todo', 'in_progress', 'done'] as const;
export type PlaybookBoardColumn = (typeof PLAYBOOK_BOARD_COLUMNS)[number];

/** A step on the Board: its number in the playbook (from 1) and its phase. */
export interface PlaybookBoardStep {
  step: PlaybookStep;
  n: number;
  phase: PlaybookPhaseStatus['phase'];
}

export type NumberedStep = PlaybookBoardStep;

/** Every step with its number in the playbook, in order. */
export function numberedSteps(phases: readonly PlaybookPhaseStatus[]): NumberedStep[] {
  return phases
    .flatMap((phase) => phase.steps.map((step) => ({ step, phase: phase.phase })))
    .map((row, index) => ({ ...row, n: index + 1 }));
}

/** The column a step's state puts it in. */
export function playbookColumnOf(
  step: Pick<PlaybookStep, 'state' | 'progress'>,
): PlaybookBoardColumn {
  if (step.state === 'done' || step.state === 'skipped') return 'done';
  if (step.state === 'waiting') return 'in_progress';
  if (step.progress && step.progress.value > 0) return 'in_progress';
  return 'todo';
}

/** The steps in each column, in the playbook's order, each with its number. */
export function playbookBoardColumns(
  phases: readonly PlaybookPhaseStatus[],
): Record<PlaybookBoardColumn, PlaybookBoardStep[]> {
  const columns: Record<PlaybookBoardColumn, PlaybookBoardStep[]> = {
    todo: [],
    in_progress: [],
    done: [],
  };
  for (const row of numberedSteps(phases)) columns[playbookColumnOf(row.step)].push(row);
  return columns;
}

/** The step numbers a column holds, first and last: "4–6", or one number. */
export function stepRange(steps: readonly Pick<PlaybookBoardStep, 'n'>[]): string | null {
  if (steps.length === 0) return null;
  const ns = steps.map((s) => s.n);
  const first = Math.min(...ns);
  const last = Math.max(...ns);
  return first === last ? String(first) : `${first}–${last}`;
}

/**
 * A step's buttons with exactly one main one: the first its definition
 * marks primary (else none), every other drawn as a quiet button. Giving
 * it to someone stays apart (it is a picker, never the main button).
 */
export function oneMainButton(actions: readonly StepAction[]): StepAction[] {
  const main = actions.find((action) => action.kind !== 'assign' && action.primary);
  return actions.map((action) => ({ ...action, primary: action === main }));
}

/**
 * The one button a Board card shows: the main one, else the first that
 * isn't giving the step to someone. Null when the step has none.
 */
export function boardButton(actions: readonly StepAction[]): StepAction | null {
  const work = actions.filter((action) => action.kind !== 'assign');
  const main = work.find((action) => action.primary) ?? work[0] ?? null;
  return main ? { ...main, primary: true } : null;
}
