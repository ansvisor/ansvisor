import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { Prompt } from '@/types';
import type { PromptWorkStatus } from '@/lib/actions/prompt-workflow';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import type { PromptPositionCell } from '@/lib/prompt-position-summary';

/**
 * Tracked Prompts' Board: a column per work status with its count, the
 * prompts in the order given, a card that opens the prompt, a button that
 * moves it on, and no buttons for those who can't change a status.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { PromptBoard } = await import('./prompt-board');

const base: Prompt = {
  id: 'p1',
  promptSetId: 'set',
  text: 'best oat milk for latte',
  category: 'Coffee',
  platforms: [],
  regions: [],
  models: [],
  tags: [],
  isActive: true,
  workStatus: null,
  targetUrlCount: 0,
  citedUrlCount: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
};

let container: HTMLDivElement;
let root: Root;
const onStatusChange = vi.fn();

function render(
  prompts: Prompt[],
  {
    canChange = true,
    visibility = {},
    positions = {},
  }: {
    canChange?: boolean;
    visibility?: Record<string, PromptVisibilitySummary>;
    positions?: Record<string, PromptPositionCell>;
  } = {},
) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PromptBoard
          prompts={prompts}
          statusOf={(p) => p.workStatus}
          visibility={visibility}
          positions={positions}
          onStatusChange={canChange ? onStatusChange : undefined}
        />
      </NextIntlClientProvider>,
    );
  });
}

const column = (key: string) =>
  container.querySelector<HTMLElement>(`section[data-column="${key}"]`)!;
const cards = (key: string) =>
  [...column(key).querySelectorAll<HTMLElement>('[data-slot="prompt-card"]')].map(
    (card) => card.dataset.promptId,
  );
const move = (id: string) =>
  container.querySelector<HTMLButtonElement>(
    `[data-prompt-id="${id}"] [data-action^="prompts.board.move"]`,
  );

/** Drags a prompt's card onto a column. */
function drag(id: string, to: string) {
  const data = new Map<string, string>();
  const dataTransfer = {
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()];
    },
  };
  const fire = (el: Element, type: string) =>
    act(() => {
      el.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer }),
      );
    });
  fire(container.querySelector(`[data-prompt-id="${id}"]`)!, 'dragstart');
  fire(column(to), 'dragover');
  fire(column(to), 'drop');
}

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('PromptBoard', () => {
  it('shows a column per work status with its count, the prompts in the order given', () => {
    const status = (id: string, workStatus: PromptWorkStatus | null) => ({
      ...base,
      id,
      workStatus,
    });
    render([
      status('b', 'todo'),
      status('a', null),
      status('c', 'todo'),
      status('d', 'done'),
      status('e', 'in_progress'),
    ]);
    const headings = [...container.querySelectorAll('h3')].map((h) => h.textContent);
    expect(headings).toEqual(['No status1', 'To do2', 'In progress1', 'Done1']);
    expect(cards('none')).toEqual(['a']);
    expect(cards('todo')).toEqual(['b', 'c']);
    expect(cards('in_progress')).toEqual(['e']);
    expect(cards('done')).toEqual(['d']);
    expect(column('none').textContent).toContain('Prompts with no work status yet');
    expect(container.querySelector('[data-slot="prompt-board"]')?.getAttribute('aria-label')).toBe(
      'Prompts by work status',
    );
  });

  it('opens the prompt from its card, with its visibility, performance and topic', () => {
    render([base], {
      visibility: { p1: { score: 72 } as PromptVisibilitySummary },
      positions: { p1: { performance: 'late' } as PromptPositionCell },
    });
    const card = container.querySelector<HTMLElement>('[data-slot="prompt-card"]')!;
    const link = card.querySelector<HTMLAnchorElement>('[data-action="prompts.board.open"]')!;
    expect(link.getAttribute('href')).toBe('/dashboard/prompts/p1');
    expect(link.textContent).toBe('best oat milk for latte');
    const score = card.querySelector('[data-slot="prompt-card-visibility"]')!;
    expect(score.textContent).toBe('Visibility72');
    expect(score.querySelector('.text-emerald-600')).not.toBeNull();
    expect(card.querySelector('[data-slot="prompt-card-performance"]')?.textContent).toBe('Late');
    expect(card.textContent).toContain('Coffee');
  });

  it('leaves out the figures a prompt has no answers for yet', () => {
    render([{ ...base, category: undefined }]);
    const card = container.querySelector<HTMLElement>('[data-slot="prompt-card"]')!;
    expect(card.querySelector('[data-slot="prompt-card-visibility"]')).toBeNull();
    expect(card.querySelector('[data-slot="prompt-card-performance"]')).toBeNull();
  });

  it('moves a card on with its button: no status to To do, To do to In progress, In progress to Done', () => {
    render([
      { ...base, id: 'none' },
      { ...base, id: 'todo', workStatus: 'todo' },
      { ...base, id: 'doing', workStatus: 'in_progress' },
      { ...base, id: 'done', workStatus: 'done' },
    ]);
    expect(move('none')?.getAttribute('aria-label')).toBe('Add to To do');
    expect(move('todo')?.getAttribute('aria-label')).toBe('Start: move to In progress');
    expect(move('doing')?.getAttribute('aria-label')).toBe('Mark as Done');
    expect(move('done')).toBeNull();

    act(() => move('none')!.click());
    expect(onStatusChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'none' }),
      'todo',
    );
    act(() => move('todo')!.click());
    expect(onStatusChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'todo' }),
      'in_progress',
    );
    act(() => move('doing')!.click());
    expect(onStatusChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'doing' }),
      'done',
    );
  });

  it('gives no move button or status picker to those who can’t change a status', () => {
    render([base, { ...base, id: 'p2', workStatus: 'todo' }], { canChange: false });
    expect(container.querySelector('[data-action^="prompts.board.move"]')).toBeNull();
    expect(container.querySelector('[aria-label="Set work status"]')).toBeNull();
    // The status still shows, read only.
    expect(column('todo').textContent).toContain('To do');
  });

  it('shows 20 cards a column, and 20 more at a time', () => {
    render(Array.from({ length: 25 }, (_, i) => ({ ...base, id: `p${i}` })));
    expect(cards('none')).toHaveLength(20);
    const more = () =>
      column('none').querySelector<HTMLButtonElement>('[data-action="prompts.board.more"]');
    expect(more()?.textContent).toBe('Show 5 more');
    act(() => more()!.click());
    expect(cards('none')).toHaveLength(25);
    expect(more()).toBeNull();
  });

  it('says so in an empty column', () => {
    render([base]);
    expect(column('done').textContent).toContain('No prompts here');
  });

  it("gives a card the status of the column it's dragged to", () => {
    const todo: Prompt = { ...base, id: 'p2', workStatus: 'todo' };
    render([base, todo]);
    drag('p1', 'in_progress');
    expect(onStatusChange).toHaveBeenLastCalledWith(base, 'in_progress');
    drag('p2', 'none');
    expect(onStatusChange).toHaveBeenLastCalledWith(todo, null);
    // Dropped where it was: nothing to change.
    drag('p2', 'todo');
    expect(onStatusChange).toHaveBeenCalledTimes(2);
  });

  it("doesn't drag for those who can't change a status", () => {
    render([base], { canChange: false });
    expect(column('none').querySelector('li')!.getAttribute('draggable')).toBeNull();
  });
});
