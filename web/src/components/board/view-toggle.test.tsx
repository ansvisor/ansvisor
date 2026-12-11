import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { BoardViewToggle, type BoardView } from './view-toggle';

/**
 * List or Board: the one showing is white with a thin gold ring, like every
 * row of choices, so it stands out on the stone page and on a white card
 * (owner, 11 Dec 2026).
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderToggle(view: BoardView, onChange = vi.fn()) {
  act(() =>
    root.render(
      <BoardViewToggle
        view={view}
        onChange={onChange}
        label="View"
        labels={{ list: 'List', board: 'Board' }}
        actionPrefix="test.view"
      />,
    ),
  );
  const [list, board] = Array.from(container.querySelectorAll('button'));
  return { list, board, onChange };
}

const classes = (value: string) => value.split(' ');

describe('BoardViewToggle', () => {
  it('shows the view in use with the shared selected style, the other plain', () => {
    const { list, board } = renderToggle('list');
    expect(list.getAttribute('aria-pressed')).toBe('true');
    for (const name of classes(SEGMENT_ON)) expect(list.classList).toContain(name);
    expect(list.classList).not.toContain('bg-background');
    expect(board.getAttribute('aria-pressed')).toBe('false');
    for (const name of classes(SEGMENT_OFF)) expect(board.classList).toContain(name);
    expect(board.classList).not.toContain('bg-card');
  });

  it('moves the selected style with the view', () => {
    const { list, board } = renderToggle('board');
    expect(board.classList).toContain('bg-card');
    expect(list.classList).not.toContain('bg-card');
  });

  it('has no band behind the buttons in light mode', () => {
    renderToggle('list');
    const group = container.querySelector('[role="group"]')!;
    expect(group.className).not.toMatch(/(^|\s)bg-muted\/40(\s|$)/);
    expect(group.classList).toContain('dark:bg-muted/40');
  });

  it('reports the view picked', () => {
    const { board, onChange } = renderToggle('list');
    act(() => board.click());
    expect(onChange).toHaveBeenCalledWith('board');
  });
});
