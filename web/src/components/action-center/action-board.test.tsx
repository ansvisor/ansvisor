import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ActionItem } from '@/lib/actions/action-center';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/**
 * The Actions tab's Board (development plan, item 02): one column per status
 * with its count, cards by the Priority Score, a card that opens the drawer,
 * a button that moves it on, and an In review badge for work waiting for
 * approval.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

// Titles in the person's language are read once for the board: as written here.
vi.mock('@/hooks/use-action-ai-text', () => ({
  useActionAiText: () => (action: ActionItem) => action,
}));

const { ActionBoard } = await import('./action-board');

const base: ActionItem = {
  id: 'a1',
  actionNo: 7,
  brandNo: 7,
  category: 'recover',
  kind: 'content_opportunity',
  impact: 'high',
  priorityScore: 72,
  priorityLevel: 'high',
  priorityReason: null,
  status: 'new',
  payload: { title: 'Win back “oat latte” on ChatGPT' },
  kpiKeys: [],
  assignee: null,
  dueDate: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: new Date().toISOString(),
  taskTotal: 0,
  taskCompleted: 0,
  signalCount: 0,
};

let container: HTMLDivElement;
let root: Root;
const onSelect = vi.fn();
const onMove = vi.fn();
const openUpgrade = vi.fn();

function render(
  actions: ActionItem[],
  isLocked = false,
  extra: Partial<React.ComponentProps<typeof ActionBoard>> = {},
) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ActionBoard actions={actions} onSelect={onSelect} onMove={onMove} {...extra} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const column = (status: string) =>
  container.querySelector<HTMLElement>(`section[data-column="${status}"]`)!;
const cards = (status: string) =>
  [...column(status).querySelectorAll<HTMLElement>('[data-slot="board-card"]')].map(
    (card) => card.dataset.actionId,
  );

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

describe('ActionBoard', () => {
  it('gives each card the list’s ... menu when the page can delete, and none otherwise', () => {
    render([base]);
    expect(container.querySelector('[data-slot="board-card-menu"]')).toBeNull();
    render([base], false, { onDelete: vi.fn(), canDelete: true });
    const menu = container.querySelector('[data-slot="board-card-menu"] button');
    expect(menu?.getAttribute('aria-label')).toContain('Win back');
  });

  it('shows a column per status with its count, the cards by priority, and no Dismissed', () => {
    render([
      { ...base, id: 'low', priorityScore: 30, priorityLevel: 'low' },
      { ...base, id: 'high', priorityScore: 91, priorityLevel: 'critical' },
      { ...base, id: 'doing', status: 'in_progress' },
      { ...base, id: 'done', status: 'completed' },
      { ...base, id: 'gone', status: 'dismissed' },
    ]);
    const headings = [...container.querySelectorAll('h3')].map((h) => h.textContent);
    expect(headings).toEqual(['Suggested0', 'To do2', 'In Progress1', 'On Hold0', 'Completed1']);
    expect(cards('new')).toEqual(['high', 'low']);
    expect(cards('in_progress')).toEqual(['doing']);
    expect(column('on_hold').textContent).toContain('Nothing here');
    expect(cards('completed')).toEqual(['done']);
    expect(container.querySelector('[data-action-id="gone"]')).toBeNull();
  });

  it('shows the score, category, steps, who has it and when it’s due', () => {
    render([
      {
        ...base,
        taskTotal: 4,
        taskCompleted: 2,
        dueDate: '2026-12-12',
        assignee: { id: 'u1', fullName: 'Ece Arslan', email: null, avatarUrl: null },
      },
    ]);
    const card = container.querySelector<HTMLElement>('[data-slot="board-card"]')!;
    expect(card.textContent).toContain('72');
    expect(card.textContent).toContain('Recover');
    expect(card.textContent).toContain('Win back “oat latte” on ChatGPT');
    expect(card.querySelector('[data-slot="board-steps"]')?.textContent).toBe('Steps2/4');
    expect(card.textContent).toContain('Ece Arslan · Due Dec 12');
  });

  it('opens the action from its title, and moves it on with its button', () => {
    render([
      base,
      { ...base, id: 'held', status: 'on_hold' },
      { ...base, id: 'doing', status: 'in_progress' },
    ]);
    act(() =>
      container.querySelector<HTMLButtonElement>('[data-action="actions.board.open"]')!.click(),
    );
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }));

    const move = (id: string) =>
      container.querySelector<HTMLButtonElement>(
        `[data-action-id="${id}"] [data-action^="actions.board.move"]`,
      )!;
    expect(move('a1').getAttribute('aria-label')).toBe('Start: move to In Progress');
    expect(move('doing').getAttribute('aria-label')).toBe('Mark as Completed');
    expect(move('held').getAttribute('aria-label')).toBe('Resume: move to In Progress');
    act(() => move('a1').click());
    act(() => move('doing').click());
    act(() => move('held').click());
    expect(onMove.mock.calls.map(([action, next]) => [action.id, next])).toEqual([
      ['a1', 'in_progress'],
      ['doing', 'completed'],
      ['held', 'in_progress'],
    ]);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('asks for an upgrade instead of moving a card on a read-only workspace', () => {
    render([base], true);
    act(() =>
      container.querySelector<HTMLButtonElement>('[data-action="actions.board.move.new"]')!.click(),
    );
    expect(onMove).not.toHaveBeenCalled();
    expect(openUpgrade).toHaveBeenCalled();
  });

  it('marks work waiting for approval In review, and gives a completed card no button', () => {
    const facts = {
      taskWaiting: true,
      taskFailed: false,
      agentRun: null,
      writingTasks: false,
      draftWriting: false,
      draftInReview: false,
      publishFailed: false,
      measuredAt: null,
    };
    render([
      { ...base, status: 'in_progress', dotFacts: facts },
      { ...base, id: 'done', status: 'completed' },
    ]);
    expect(column('in_progress').querySelector('[data-slot="board-in-review"]')?.textContent).toBe(
      'In review',
    );
    expect(column('completed').querySelector('[data-action^="actions.board.move"]')).toBeNull();
    expect(column('completed').textContent).toContain('Completed');
  });

  it('shows 20 cards a column, and 20 more at a time', () => {
    render(Array.from({ length: 45 }, (_, i) => ({ ...base, id: `n${i}`, priorityScore: 99 - i })));
    expect(cards('new')).toHaveLength(20);
    const more = () =>
      column('new').querySelector<HTMLButtonElement>('[data-action="actions.board.more"]');
    expect(more()?.textContent).toBe('Show 20 more');
    act(() => more()!.click());
    expect(cards('new')).toHaveLength(40);
    expect(more()?.textContent).toBe('Show 5 more');
    act(() => more()!.click());
    expect(cards('new')).toHaveLength(45);
    expect(more()).toBeNull();
  });

  it('says on each card where the action came from', () => {
    render([
      base,
      { ...base, id: 'a2', kind: 'audit_page' },
      { ...base, id: 'a3', kind: 'chat_finding', payload: { source: 'manual', title: 'Call Ana' } },
    ]);
    const sources = [...container.querySelectorAll<HTMLElement>('[data-slot="action-source"]')].map(
      (chip) => [chip.dataset.source, chip.textContent],
    );
    expect(sources).toEqual(
      expect.arrayContaining([
        ['content', 'Content'],
        ['audit', 'Site Audit'],
        ['manual', 'Added by hand'],
      ]),
    );
  });

  it('puts a nightly action no one has taken on in Suggested, with Accept, Assign and Dismiss', () => {
    const onAccept = vi.fn();
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade }}
          >
            <ActionBoard
              actions={[{ ...base, id: 'nightly', kind: 'f14_fix_canonical_tags' }, base]}
              onSelect={onSelect}
              onMove={onMove}
              onAccept={onAccept}
            />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      );
    });
    expect(cards('suggested')).toEqual(['nightly']);
    expect(cards('new')).toEqual(['a1']);
    const card = column('suggested').querySelector<HTMLElement>('[data-action-id="nightly"]')!;
    expect(card.querySelector('[data-action^="actions.board.move"]')).toBeNull();
    act(() =>
      card.querySelector<HTMLButtonElement>('[data-action="actions.board.accept"]')!.click(),
    );
    expect(onAccept).toHaveBeenCalledWith(expect.objectContaining({ id: 'nightly' }));
    act(() =>
      card.querySelector<HTMLButtonElement>('[data-action="actions.board.assign"]')!.click(),
    );
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'nightly' }));
  });

  it('shows the live area cards at the top of Suggested, a row linking to its area', () => {
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade }}
          >
            <ActionBoard
              actions={[base]}
              onSelect={onSelect}
              onMove={onMove}
              areaCards={{
                audit: {
                  count: 4,
                  rows: [
                    { id: 'p', label: '/pricing', priority: 82, href: '/dashboard/audit/au1' },
                  ],
                  href: '/dashboard/audit',
                },
                content: { count: 0, rows: [], href: '/dashboard/content' },
                prompts: null,
              }}
            />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      );
    });
    const areas = column('suggested').querySelectorAll<HTMLElement>('[data-area]');
    expect([...areas].map((a) => a.dataset.area)).toEqual(['audit', 'content']);
    expect(areas[0].textContent).toContain('4 waiting');
    expect(areas[0].querySelector('a[href$="/dashboard/audit/au1"]')?.textContent).toContain(
      '/pricing',
    );
    expect(areas[1].textContent).toContain('Nothing waiting here now');
    expect(column('suggested').textContent).not.toContain('Nothing here');
  });
});
