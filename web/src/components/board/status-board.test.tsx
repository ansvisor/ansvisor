import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BOARD_MIN_HEIGHT,
  StatusBoard,
  boardMaxHeight,
  type StatusBoardColumn,
} from './status-board';

/**
 * The status board every Board view uses (Actions, Tracked Prompts, Content's
 * Opportunities and Plan, Site Audit's pages): its columns in one row that
 * scrolls sideways, with its scrollbar in view.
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

const column = (key: string, items: string[]): StatusBoardColumn<string> => ({
  key,
  title: key,
  hint: `${key} hint`,
  dot: 'bg-gold',
  items,
});

function render(
  columns: StatusBoardColumn<string>[],
  onDropCard?: (cardKey: string, columnKey: string) => void,
) {
  act(() =>
    root.render(
      <StatusBoard
        slot="test-board"
        label="Test board"
        idPrefix="test-board"
        columns={columns}
        pageSize={20}
        cardKey={(item) => item}
        renderCard={(item) => <p>{item}</p>}
        emptyText="Nothing here"
        moreText={(n) => `Show ${n} more`}
        moreAction="more"
        onDropCard={onDropCard}
      />,
    ),
  );
  return container.querySelector<HTMLElement>('[data-slot="test-board"]')!;
}

describe('StatusBoard', () => {
  it('puts every column in one row, titles level, whatever their number (owner, 10 Dec 2026)', () => {
    const board = render(
      ['new', 'reviewed', 'sent', 'in_progress', 'done'].map((k) => column(k, [])),
    );
    const row = board.querySelector<HTMLElement>('[data-slot="status-board-row"]')!;
    expect(row.className.split(' ')).toEqual(
      expect.arrayContaining(['grid', 'grid-flow-col', 'auto-cols-[minmax(13rem,1fr)]']),
    );
    // No widths that wrap the columns to a second row.
    expect(row.className).not.toMatch(/grid-cols-/);
    expect(row.querySelectorAll(':scope > section')).toHaveLength(5);
  });

  it('scrolls sideways with its scrollbar in view, and is no taller than the window', () => {
    const board = render([column('new', ['a']), column('done', ['b'])]);
    expect(board.getAttribute('role')).toBe('region');
    expect(board.getAttribute('aria-label')).toBe('Test board');
    expect(board.className.split(' ')).toEqual(
      expect.arrayContaining(['table-scroll', 'overflow-auto', 'max-h-[calc(100dvh-12rem)]']),
    );
    // Measured once open: down to the window's bottom edge.
    expect(board.style.maxHeight).toBe(`${boardMaxHeight(0, window.innerHeight)}px`);
  });

  it('keeps each column’s title in view as the board scrolls down, solid over the cards (owner, 10 Dec 2026)', () => {
    const board = render([column('new', ['a']), column('done', [])]);
    const heads = [...board.querySelectorAll<HTMLElement>('[data-slot="status-board-head"]')];
    expect(heads).toHaveLength(2);
    for (const head of heads) {
      expect(head.className.split(' ')).toEqual(
        expect.arrayContaining(['sticky', 'top-0', 'z-10']),
      );
      // The column's shade over the board's surface, not see-through.
      expect(head.className).toContain('var(--board-surface)');
      expect(head.querySelector('h3')).not.toBeNull();
    }
    // A card's inside a card, the page's elsewhere.
    expect(board.className).toContain('[--board-surface:var(--background)]');
    expect(board.className).toContain('in-data-[slot=card]:[--board-surface:var(--card)]');
  });

  it('still shows each column’s count, cards and empty note', () => {
    const board = render([column('new', ['first card']), column('done', [])]);
    const [full, empty] = board.querySelectorAll('section');
    expect(full.textContent).toContain('first card');
    expect(full.querySelector('h3')?.textContent).toBe('new1');
    expect(empty.textContent).toContain('Nothing here');
  });

  it('lets cards be dragged to another column only when the page takes the drop', () => {
    let board = render([column('new', ['first card']), column('done', [])]);
    expect(board.querySelector('li')?.getAttribute('draggable')).toBeNull();

    const drops: [string, string][] = [];
    board = render([column('new', ['first card']), column('done', [])], (card, to) =>
      drops.push([card, to]),
    );
    const card = board.querySelector('li')!;
    expect(card.getAttribute('draggable')).toBe('true');
    // jsdom has no DataTransfer: a stand-in that keeps what is set.
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      get types() {
        return [...data.keys()];
      },
      effectAllowed: '',
      dropEffect: '',
    };
    const fire = (target: Element, type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { dataTransfer });
      act(() => {
        target.dispatchEvent(event);
      });
    };
    const done = board.querySelectorAll('section')[1];
    fire(card, 'dragstart');
    fire(done, 'dragover');
    fire(done, 'drop');
    expect(drops).toEqual([['first card', 'done']]);
  });
});

describe('boardMaxHeight', () => {
  it('ends the board at the window’s bottom edge, so its sideways scrollbar shows', () => {
    // Its top 300px down a 768px window: 768 − 300 − 16.
    expect(boardMaxHeight(300, 768)).toBe(452);
  });

  it('takes the window’s height, less a margin, when it opens scrolled above the window', () => {
    expect(boardMaxHeight(-200, 768)).toBe(736);
  });

  it('never gets shorter than its least height, however low it starts', () => {
    expect(boardMaxHeight(600, 768)).toBe(BOARD_MIN_HEIGHT);
  });
});
