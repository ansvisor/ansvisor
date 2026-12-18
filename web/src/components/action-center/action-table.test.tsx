import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ActionItem } from '@/lib/actions/action-center';
import { ActionTable } from './action-table';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { ChatPanelContext, type ChatPanelState } from '@/components/chat/panel/chat-panel-context';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const action: ActionItem = {
  id: 'a1',
  actionNo: 7,
  category: 'recover',
  kind: 'recover_lost_citations',
  impact: 'high',
  priorityScore: 72,
  priorityLevel: 'high',
  priorityReason: null,
  status: 'in_progress',
  payload: {},
  kpiKeys: [],
  assignee: null,
  dueDate: null,
  createdAt: '2026-10-15T00:00:00.000Z',
  updatedAt: '2026-10-15T00:00:00.000Z',
  taskTotal: 0,
  taskCompleted: 0,
  signalCount: 1,
};

let container: HTMLDivElement;
let root: Root;
const onSelect = vi.fn();
const onStatusChange = vi.fn();
const onDelete = vi.fn();
const openUpgrade = vi.fn();

function render(props: Partial<React.ComponentProps<typeof ActionTable>> = {}, isLocked = false) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ActionTable
            actions={[action]}
            onSelect={onSelect}
            onStatusChange={onStatusChange}
            onDelete={onDelete}
            canDelete
            {...props}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

async function openMenu() {
  const trigger = container.querySelector<HTMLButtonElement>('button[aria-label^="Actions for"]')!;
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    trigger.click();
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

const disabled = (item: HTMLElement) =>
  item.hasAttribute('data-disabled') || item.getAttribute('aria-disabled') === 'true';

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

describe('a stale action (00432)', () => {
  const stale: ActionItem = { ...action, status: 'new', staleAt: '2026-10-31T03:00:00.000Z' };
  const onKeep = vi.fn();

  it('shows one status, New, with how long no one updated it, and offers Still relevant in its menu', async () => {
    render({ actions: [stale], onKeep });
    // One primary status; staleness is a hint under it, not a second badge (AC-10).
    expect(container.textContent).not.toContain('NewStale');
    expect(container.querySelector('[data-stale-hint]')?.textContent).toMatch(
      /^No update in \d+ d$/,
    );
    const items = await openMenu();
    expect(items.map((item) => item.textContent)).toEqual([
      'In Progress',
      'Completed',
      'Dismiss',
      'Still relevant',
      'Delete',
    ]);
    await act(async () => items[3].click());
    expect(onKeep).toHaveBeenCalledWith(stale);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('is neither once it left New, nor without the stamp', async () => {
    render({ actions: [{ ...stale, status: 'on_hold' }], onKeep });
    expect(container.querySelector('[data-stale-hint]')).toBeNull();
    expect((await openMenu()).map((item) => item.textContent)).not.toContain('Still relevant');
  });

  it('keeps nothing on a read-only workspace: the upgrade dialog instead', async () => {
    render({ actions: [stale], onKeep }, true);
    await act(async () => (await openMenu())[3].click());
    expect(onKeep).not.toHaveBeenCalled();
    expect(openUpgrade).toHaveBeenCalled();
  });
});

describe('ActionTable row menu', () => {
  it('offers In Progress, Completed, Dismiss and Delete, the current status off', async () => {
    render();
    const items = await openMenu();
    expect(items.map((item) => item.textContent)).toEqual([
      'In Progress',
      'Completed',
      'Dismiss',
      'Delete',
    ]);
    expect(items.map(disabled)).toEqual([true, false, false, false]);
  });

  it('changes the status from the list, without opening the drawer', async () => {
    render();
    const items = await openMenu();
    await act(async () => items[1].click());
    expect(onStatusChange).toHaveBeenCalledWith(action, 'completed');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('asks why before dismissing, and dismisses with the reason, or none (learning A5)', async () => {
    render();
    let items = await openMenu();
    await act(async () => items[2].click());
    expect(onStatusChange).not.toHaveBeenCalled();
    const dialog = () => document.querySelector('[role="dialog"]')!;
    expect(dialog().textContent).toContain('Why dismiss it?');
    const choice = (label: string) =>
      [...dialog().querySelectorAll('button')].find((b) => b.textContent?.startsWith(label))!;
    await act(async () => choice("It's already done").click());
    expect(onStatusChange).toHaveBeenCalledWith(action, 'dismissed', 'already_done');

    onStatusChange.mockClear();
    items = await openMenu();
    await act(async () => items[2].click());
    await act(async () => choice('Dismiss without saying why').click());
    expect(onStatusChange).toHaveBeenCalledWith(action, 'dismissed', null);
  });

  it('asks before deleting, and deletes on Delete', async () => {
    render();
    const items = await openMenu();
    await act(async () => items[3].click());
    expect(onDelete).not.toHaveBeenCalled();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Delete this action?');
    const confirm = [...dialog.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Delete',
    )!;
    await act(async () => confirm.click());
    expect(onDelete).toHaveBeenCalledWith(action);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('changes and deletes nothing on a read-only workspace: the upgrade dialog instead', async () => {
    render({}, true);
    await act(async () => (await openMenu())[1].click());
    expect(openUpgrade).toHaveBeenLastCalledWith("Changing an action's status needs a plan");
    await act(async () => (await openMenu())[3].click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Deleting actions needs a plan');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(onStatusChange).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('starts an open writing action in the Content Editor (AC plan P-3)', async () => {
    const onStartNow = vi.fn();
    const writing = { ...action, startNow: 'create' as const };
    render({ actions: [writing], onStartNow });
    const items = await openMenu();
    expect(items[0].textContent).toBe('Start in Content Editor');
    await act(async () => items[0].click());
    expect(onStartNow).toHaveBeenCalledWith(writing);
    expect(onSelect).not.toHaveBeenCalled();

    // Not for work that isn't writing, nor a closed action.
    render({ onStartNow });
    expect((await openMenu()).map((item) => item.textContent)).not.toContain(
      'Start in Content Editor',
    );
    render({ actions: [{ ...writing, status: 'completed' }], onStartNow });
    expect((await openMenu()).map((item) => item.textContent)).not.toContain(
      'Start in Content Editor',
    );
  });

  it('starts nothing on a read-only workspace: the upgrade dialog instead', async () => {
    const onStartNow = vi.fn();
    render({ actions: [{ ...action, startNow: 'optimize' }], onStartNow }, true);
    await act(async () => (await openMenu())[0].click());
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.stringMatching(/needs a plan/));
    expect(onStartNow).not.toHaveBeenCalled();
  });

  it("keeps Delete off for members who can't delete", async () => {
    render({ canDelete: false });
    const items = await openMenu();
    expect(disabled(items[3])).toBe(true);
  });

  it('waits while a change to the row is in flight, and has no menu without handlers', () => {
    render({ busyIds: new Set(['a1']) });
    expect(
      container.querySelector<HTMLButtonElement>('button[aria-label^="Actions for"]')!.disabled,
    ).toBe(true);
    render({ onStatusChange: undefined, onDelete: undefined });
    expect(container.querySelector('button[aria-label^="Actions for"]')).toBeNull();
  });
});

// New Ansvisor (AC-ALT2): no one assigned means the whole workspace's.
describe('ActionTable assignee', () => {
  const assigneeCell = () => container.querySelectorAll('tbody tr td')[3];

  it('counts what is left, and says what was removed since (AC-009)', () => {
    render({
      actions: [
        {
          ...action,
          // As getActions reads it: 13 prompts when created, one deleted since.
          payload: {
            targetEntity: 'prompts',
            targetCount: 12,
            createdTargetCount: 13,
            removedCount: 1,
            removedLabels: ['best crm for agents'],
          },
        },
      ],
    });
    const row = container.querySelector('tbody tr')!;
    expect(row.textContent).toContain('12 prompts');
    // A button, so focus shows the names as hover does; a click stays on it.
    const note = [...row.querySelectorAll<HTMLButtonElement>('button')].find((el) =>
      el.textContent?.includes('removed since'),
    )!;
    expect(note.textContent).toBe('(1 prompt removed since this action was created)');
    act(() => note.click());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows an action with no one on it as Everyone', () => {
    render();
    expect(assigneeCell().textContent).toBe('Everyone');
    expect(assigneeCell().querySelector('[title]')?.getAttribute('title')).toBe(
      'Everyone in the workspace: no one is assigned yet',
    );
  });

  it("shows an assigned member's initials", () => {
    render({
      actions: [
        { ...action, assignee: { id: 'u1', fullName: 'Ayse Kaya', email: null, avatarUrl: null } },
      ],
    });
    expect(assigneeCell().textContent).toBe('AK');
  });
});

describe('ActionTable and Chat’s side panel (W1-08)', () => {
  it('asks about a task from its row, without opening the task', () => {
    const ask = vi.fn();
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <ChatPanelContext.Provider value={{ available: true, ask } as unknown as ChatPanelState}>
            <ActionTable actions={[action]} onSelect={onSelect} />
          </ChatPanelContext.Provider>
        </NextIntlClientProvider>,
      );
    });
    const icon = container.querySelector<HTMLButtonElement>('[data-action="page.askAboutThis"]')!;
    act(() => icon.click());
    expect(ask).toHaveBeenCalledExactlyOnceWith({
      type: 'task',
      id: 'a1',
      label: expect.any(String),
    });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('has no Ask about this without the panel', () => {
    render();
    expect(container.querySelector('[data-action="page.askAboutThis"]')).toBeNull();
  });

  it('shows a dot beside the title when its outcome was measured since it was last opened', () => {
    render({
      actions: [
        {
          ...action,
          dotFacts: {
            taskWaiting: false,
            taskFailed: false,
            agentRun: null,
            writingTasks: false,
            draftWriting: false,
            draftInReview: false,
            publishFailed: false,
            measuredAt: '2026-11-10T00:00:00.000Z',
            seenAt: null,
          },
        },
      ],
    });
    const dot = container.querySelector('[data-menu-dot="green"]')!;
    expect(dot.getAttribute('role')).toBe('img');
    expect(dot.getAttribute('aria-label')).toBe('New results: its outcome was measured');
    // The status pill stays.
    expect(container.textContent).toContain('In Progress');
  });
});

// Owner's feedback (14 Nov): Chat names actions by their code, so each row shows it.
describe('ActionTable action code', () => {
  it('shows the code Chat names an action by, muted, on the line under its title', () => {
    render({ actions: [{ ...action, actionNo: 1497 }] });
    const row = container.querySelector('tbody tr')!;
    const code = [...row.querySelectorAll('span')].find((el) => el.textContent === 'AC-1497')!;
    expect(code.className).toContain('text-muted-foreground');
    expect(code.className).toContain('whitespace-nowrap');
    // Beside the category, not inside the title that truncates.
    expect(code.parentElement!.textContent).toContain('Recover');
    expect(row.querySelector('p.truncate')!.textContent).not.toContain('AC-1497');
  });
});

// Owner's feedback (14 Nov): the Updated column sorts the list on a click.
describe('ActionTable sortable headers', () => {
  const onSortChange = vi.fn();
  const head = (label: string) =>
    [...container.querySelectorAll<HTMLTableCellElement>('thead th')].find((th) =>
      th.textContent?.startsWith(label),
    )!;
  const click = (label: string) => act(() => head(label).querySelector('button')!.click());

  it('sorts by Updated most recent first, then oldest first, with its arrow state', () => {
    render({ sort: 'priority', onSortChange });
    expect(head('Updated').hasAttribute('aria-sort')).toBe(false);
    expect(head('Priority Score').getAttribute('aria-sort')).toBe('descending');
    expect(head('Updated').querySelector('button')!.title).toBe('Sort: Recently updated');
    click('Updated');
    expect(onSortChange).toHaveBeenLastCalledWith('updated');

    render({ sort: 'updated', onSortChange });
    expect(head('Updated').getAttribute('aria-sort')).toBe('descending');
    expect(head('Priority Score').hasAttribute('aria-sort')).toBe(false);
    expect(head('Updated').querySelector('button')!.title).toBe('Sort: Least recently updated');
    click('Updated');
    expect(onSortChange).toHaveBeenLastCalledWith('updated_asc');

    render({ sort: 'updated_asc', onSortChange });
    expect(head('Updated').getAttribute('aria-sort')).toBe('ascending');
    click('Updated');
    expect(onSortChange).toHaveBeenLastCalledWith('updated');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('sorts by Priority Score highest first, then lowest first', () => {
    render({ sort: 'updated', onSortChange });
    click('Priority Score');
    expect(onSortChange).toHaveBeenLastCalledWith('priority');

    render({ sort: 'priority', onSortChange });
    click('Priority Score');
    expect(onSortChange).toHaveBeenLastCalledWith('priority_asc');

    render({ sort: 'priority_asc', onSortChange });
    expect(head('Priority Score').getAttribute('aria-sort')).toBe('ascending');
    click('Priority Score');
    expect(onSortChange).toHaveBeenLastCalledWith('priority');
  });

  it('keeps plain headers where the list has no sort to set', () => {
    render();
    expect(head('Updated').querySelector('button')).toBeNull();
    expect(container.querySelector('thead [aria-sort]')).toBeNull();
  });
});

describe('ActionTable New mark', () => {
  it('says New beside the title of an action created since the last visit, and only there', () => {
    render({
      actions: [action, { ...action, id: 'a2', actionNo: 8 }],
      newIds: new Set(['a2']),
    });
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows[0].querySelector('[data-new-mark]')).toBeNull();
    const mark = rows[1].querySelector('[data-new-mark]')!;
    expect(mark.textContent).toBe('New');
    expect(mark.getAttribute('title')).toBe('Created since your last visit');
    expect(mark.className).toContain('bg-primary');
  });

  it('marks nothing without the set', () => {
    render();
    expect(container.querySelector('[data-new-mark]')).toBeNull();
  });
});

describe('ActionTable boxes', () => {
  const second = { ...action, id: 'a2', actionNo: 8 };
  const boxes = () => [
    ...container.querySelectorAll<HTMLElement>('[data-action="actions.select"]'),
  ];
  const all = () => container.querySelector<HTMLElement>('[data-action="actions.selectAll"]')!;

  it('has no boxes without the ticked set', () => {
    render();
    expect(boxes()).toHaveLength(0);
    expect(container.querySelector('[data-action="actions.selectAll"]')).toBeNull();
  });

  it('ticks a row without opening it, and the header box ticks or clears every row shown', async () => {
    const onCheckedChange = vi.fn();
    render({ actions: [action, second], checkedIds: new Set(['a2']), onCheckedChange });
    expect(boxes().map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    // One of two ticked: a dash, not a tick.
    expect(all().getAttribute('aria-checked')).toBe('mixed');
    expect(container.querySelectorAll('tbody tr')[1].getAttribute('data-state')).toBe('selected');

    await act(async () => boxes()[0].click());
    expect(onCheckedChange).toHaveBeenLastCalledWith(['a1'], true);
    expect(onSelect).not.toHaveBeenCalled();
    await act(async () => all().click());
    expect(onCheckedChange).toHaveBeenLastCalledWith(['a1', 'a2'], true);

    render({ actions: [action, second], checkedIds: new Set(['a1', 'a2']), onCheckedChange });
    expect(all().getAttribute('aria-checked')).toBe('true');
    await act(async () => all().click());
    expect(onCheckedChange).toHaveBeenLastCalledWith(['a1', 'a2'], false);
  });
});

describe('ActionTable proof tags (Proof Engine PR 3)', () => {
  it('says Proven with the net effect, or Measuring, beside the status', () => {
    render({
      actions: [action, { ...action, id: 'a2', actionNo: 8 }, { ...action, id: 'a3', actionNo: 9 }],
      proofs: { a1: { kind: 'proven', effect: 6.2 }, a2: { kind: 'measuring' } },
    });
    const tags = [...container.querySelectorAll<HTMLElement>('[data-proof-tag]')];
    expect(tags.map((tag) => tag.textContent)).toEqual(['Proven +6.2 pts', 'Measuring']);
    expect(tags[0].title).toBe(
      'Measured against similar untouched prompts, with Medium or High confidence.',
    );
  });

  it('shows none before they are read', () => {
    render();
    expect(container.querySelector('[data-proof-tag]')).toBeNull();
  });
});

describe("on the list's card (owner, 11 Dec 2026)", () => {
  it('scrolls its rows inside the card under a header that stays, with no frame of its own', () => {
    render({ actions: [action] });
    const scroller = container.querySelector<HTMLElement>('[data-slot="table-container"]')!;
    expect(scroller.className).toContain('overflow-auto');
    expect(scroller.className).toContain('max-h-[calc(100dvh-12rem)]');
    expect(container.querySelector('table')!.className).toContain('[&_thead_th]:sticky');
    expect(container.querySelector('[data-slot="action-table"]')!.className).not.toContain(
      'border',
    );
  });
});

describe('ActionTable Result column (History moved into Actions, PR 6b)', () => {
  it('shows what was measured on a completed action, a dash on the rest, only when asked', () => {
    render({
      actions: [
        { ...action, status: 'completed', outcome: 'improved' },
        { ...action, id: 'a2', actionNo: 8, status: 'completed', outcome: 'pending_measurement' },
        { ...action, id: 'a3', actionNo: 9, status: 'dismissed', outcome: 'pending_measurement' },
      ],
      showResult: true,
    });
    expect(container.textContent).toContain('Result');
    const cells = [...container.querySelectorAll('[data-slot="action-result"]')].map(
      (cell) => cell.textContent,
    );
    expect(cells).toEqual(['Improved', 'Not measured', '—']);
  });

  it('has no Result column otherwise', () => {
    render();
    expect(container.querySelector('[data-slot="action-result"]')).toBeNull();
  });
});
