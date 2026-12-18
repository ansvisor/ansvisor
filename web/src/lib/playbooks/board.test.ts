import { describe, expect, it } from 'vitest';
import type { StepAction } from '@/lib/playbooks/definitions';
import type { PlaybookPhaseStatus, PlaybookStep } from '@/lib/playbooks/state';
import {
  boardButton,
  oneMainButton,
  playbookBoardColumns,
  playbookColumnOf,
  stepRange,
} from './board';

/**
 * Playbook's Board (Plan v3, item 8): steps tick themselves, so their
 * column is read from their state; each card and row has one main button.
 */

const step = (key: string, over: Partial<PlaybookStep> = {}): PlaybookStep =>
  ({
    key,
    phase: 'setup',
    owner: 'manager',
    minutes: 10,
    done: { kind: 'competitors', min: 3 },
    actions: [],
    state: 'open',
    progress: null,
    assigneeId: null,
    ...over,
  }) as PlaybookStep;

describe('playbookColumnOf', () => {
  it('reads the column from the step’s state and count', () => {
    expect(playbookColumnOf(step('a', { state: 'done' }))).toBe('done');
    expect(playbookColumnOf(step('a', { state: 'skipped' }))).toBe('done');
    expect(playbookColumnOf(step('a', { state: 'waiting' }))).toBe('in_progress');
    expect(playbookColumnOf(step('a', { progress: { value: 2, target: 3 } }))).toBe('in_progress');
    expect(playbookColumnOf(step('a', { progress: { value: 0, target: 3 } }))).toBe('todo');
    expect(playbookColumnOf(step('a', { state: 'later' }))).toBe('todo');
  });
});

describe('playbookBoardColumns', () => {
  it('numbers the steps across the phases and keeps their order in each column', () => {
    const phases = [
      { phase: 'setup', steps: [step('a', { state: 'done' }), step('b')], complete: 1 },
      { phase: 'content', steps: [step('c', { state: 'waiting' }), step('d')], complete: 0 },
    ] as PlaybookPhaseStatus[];
    const columns = playbookBoardColumns(phases);
    expect(columns.done.map((c) => [c.step.key, c.n])).toEqual([['a', 1]]);
    expect(columns.in_progress.map((c) => [c.step.key, c.n, c.phase])).toEqual([
      ['c', 3, 'content'],
    ]);
    expect(columns.todo.map((c) => c.n)).toEqual([2, 4]);
    expect(stepRange(columns.todo)).toBe('2–4');
    expect(stepRange(columns.done)).toBe('1');
    expect(stepRange([])).toBeNull();
  });
});

describe('one main button', () => {
  const actions: StepAction[] = [
    { label: 'one', kind: 'link', href: '/a', primary: true },
    { label: 'two', kind: 'link', href: '/b', primary: true },
    { label: 'assign', kind: 'assign' },
  ];

  it('keeps only the first main button on a row', () => {
    expect(oneMainButton(actions).map((a) => Boolean(a.primary))).toEqual([true, false, false]);
  });

  it('gives a card its main button, else its first that isn’t a picker', () => {
    expect(boardButton(actions)?.label).toBe('one');
    expect(
      boardButton([
        { label: 'assign', kind: 'assign' },
        { label: 'go', kind: 'link', href: '/' },
      ]),
    ).toEqual({ label: 'go', kind: 'link', href: '/', primary: true });
    expect(boardButton([{ label: 'assign', kind: 'assign' }])).toBeNull();
  });
});
