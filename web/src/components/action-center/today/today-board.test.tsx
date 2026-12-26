import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import type { ActionItem } from '@/lib/actions/action-center';
import type { FocusCard } from '@/lib/actions/today-focus';
import { TodayBoardView } from './today-board';

/**
 * Today's Board (Plan v3, item 8): the dark focus strip, the chips, and the
 * focus in To do and In progress, today's completed actions in Done. A
 * card's small button moves it on as the Actions board does.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/use-action-ai-text', () => ({
  useActionAiText: () => (action: ActionItem) => action,
}));
vi.mock('@/stores/use-auth-store', () => ({
  useAuthStore: (pick: (s: { user: { id: string } }) => unknown) => pick({ user: { id: 'me' } }),
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: <T,>(fn: T) => fn }),
}));
vi.mock('@/components/action-center/went-live-dialog', () => ({
  WentLiveDialog: ({ open }: { open: boolean }) => (open ? <div data-went-live /> : null),
  useMarkLive: () => vi.fn(),
}));
const reads = vi.hoisted(() => ({
  getActions: vi.fn(),
  updateActionStatus: vi.fn(),
  getTodayFocus: vi.fn(),
}));
vi.mock('@/lib/action-center-reads', () => reads);
vi.mock('@/lib/actions/action-center', () => ({
  getActions: reads.getActions,
  updateActionStatus: reads.updateActionStatus,
}));
vi.mock('@/lib/actions/today-focus', () => ({ getTodayFocus: reads.getTodayFocus }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T11:00:00Z'));
  Object.values(reads).forEach((fn) => fn.mockReset());
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const action = (id: string, extra: Partial<ActionItem> = {}): ActionItem => ({
  id,
  actionNo: 1,
  category: 'recover',
  kind: 'recover_visibility',
  impact: 'high',
  status: 'new',
  payload: {},
  kpiKeys: [],
  assignee: null,
  dueDate: null,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
  taskTotal: 0,
  taskCompleted: 0,
  signalCount: 0,
  priorityScore: 50,
  priorityLevel: 'high',
  priorityReason: null,
  ...extra,
});

const focusCard = (a: ActionItem, extra: Partial<FocusCard> = {}): FocusCard => ({
  id: a.id,
  action: a,
  isNew: false,
  firstStep: null,
  effort: '~15m',
  who: 'team',
  ...extra,
});

const visit = { state: null, seenAt: null, settle: vi.fn() };

async function draw(focus: FocusCard[], listed: ActionItem[]) {
  reads.getActions.mockResolvedValue(listed);
  reads.getTodayFocus.mockResolvedValue(focus);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <TodayBoardView
          brandId="brand"
          read={Promise.resolve(focus)}
          visit={visit}
          zone="Europe/Istanbul"
        />
      </NextIntlClientProvider>,
    );
  });
}

const column = (key: string) => container.querySelector(`[data-column="${key}"]`)!;

describe('TodayBoardView', () => {
  it('puts the focus in To do and In progress, and today’s completed in Done', async () => {
    const agentOne = action('a');
    const going = action('b', { status: 'in_progress', taskTotal: 3, taskCompleted: 1 });
    const done = action('c', { status: 'completed', updatedAt: '2026-12-18T07:40:00Z' });
    await draw(
      [focusCard(agentOne, { who: 'agent' }), focusCard(going, { effort: '~30m' })],
      [agentOne, going, done, action('old', { status: 'completed' })],
    );
    expect(column('todo').querySelectorAll('[data-slot="today-board-card"]')).toHaveLength(1);
    expect(column('in_progress').querySelectorAll('[data-slot="today-board-card"]')).toHaveLength(
      1,
    );
    expect(column('done').querySelectorAll('[data-slot="today-board-card"]')).toHaveLength(1);
    expect(column('todo').textContent).toContain('Agent can do');
    expect(column('todo').querySelector('[data-action="today.board.agent"]')?.textContent).toBe(
      'Let the agent do it',
    );
    expect(column('in_progress').querySelector('[data-action="today.board.continue"]')).not.toBe(
      null,
    );
    expect(column('done').textContent).toContain('Result will be measured on the next runs');
    expect(column('done').querySelector('a')).toBeNull();
  });

  it('shows the dark strip: tasks, time left, progress and the first task', async () => {
    const first = action('a');
    await draw(
      [focusCard(first), focusCard(action('b'), { effort: '~30m' })],
      [first, action('c', { status: 'completed', updatedAt: '2026-12-18T07:40:00Z' })],
    );
    const strip = container.querySelector('[data-today-strip="board"]')!;
    expect(strip.textContent).toContain("Today's focus · 3 tasks · about 45 min");
    expect(strip.textContent).toContain('1 of 3 done');
    expect(
      strip.querySelector('[data-action="today.strip.start"]')?.getAttribute('href'),
    ).toContain('action=a');
  });

  it('shows only the cards under a chip', async () => {
    await draw(
      [focusCard(action('a'), { who: 'agent' }), focusCard(action('b', { priorityLevel: 'low' }))],
      [],
    );
    const agentChip = container.querySelector<HTMLButtonElement>('[data-today-chip="agent"]')!;
    await act(async () => agentChip.click());
    expect(container.querySelectorAll('[data-slot="today-board-card"]')).toHaveLength(1);
  });

  it('starts a To do card with its small button, which changes the action’s status', async () => {
    const one = action('a');
    await draw([focusCard(one)], [one]);
    reads.updateActionStatus.mockResolvedValue(undefined);
    const move = container.querySelector<HTMLButtonElement>(
      '[data-action="today.board.move.new"]',
    )!;
    await act(async () => move.click());
    expect(reads.updateActionStatus).toHaveBeenCalledWith('brand', 'a', 'in_progress');
  });

  it('asks when the change went live before completing, as the Actions board does', async () => {
    const one = action('a', { status: 'in_progress' });
    await draw([focusCard(one)], [one]);
    const move = container.querySelector<HTMLButtonElement>(
      '[data-action="today.board.move.in_progress"]',
    )!;
    await act(async () => move.click());
    expect(container.querySelector('[data-went-live]')).not.toBeNull();
    expect(reads.updateActionStatus).not.toHaveBeenCalled();
  });

  it('says how many were done yesterday', async () => {
    await draw(
      [],
      [
        action('y1', { status: 'completed', updatedAt: '2026-12-17T08:00:00Z' }),
        action('y2', { status: 'completed', updatedAt: '2026-12-17T09:00:00Z' }),
      ],
    );
    expect(container.querySelector('[data-today-yesterday]')?.textContent).toBe(
      '2 tasks done yesterday',
    );
  });
});
