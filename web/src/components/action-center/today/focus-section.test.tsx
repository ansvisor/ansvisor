import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import type { ActionItem } from '@/lib/actions/action-center';
import type { FocusCard } from '@/lib/actions/today-focus';
import { FocusSection } from './focus-section';

/**
 * Today's focus in the List view (Plan v3, item 8): the dark strip over it,
 * a status box and one main button of fixed width on each row, and what was
 * completed today after the open rows with its result line.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/use-action-ai-text', () => ({
  useActionAiText: () => (action: ActionItem) => action,
}));
vi.mock('@/components/providers/chat-agentic-provider', () => ({ useChatAgentic: () => false }));
vi.mock('@/components/action-center/agent-work-gear', () => ({ AgentWorkGear: () => null }));
const reads = vi.hoisted(() => ({
  getActions: vi.fn(),
  getTodayFocus: vi.fn(),
  skipTodayFocus: vi.fn(),
  getTodayQueue: vi.fn(),
}));
vi.mock('@/lib/actions/action-center', () => ({ getActions: reads.getActions }));
vi.mock('@/lib/actions/today-focus', () => ({
  getTodayFocus: reads.getTodayFocus,
  skipTodayFocus: reads.skipTodayFocus,
}));
vi.mock('@/lib/actions/today-queue', () => ({ getTodayQueue: reads.getTodayQueue }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T11:00:00Z'));
  Object.values(reads).forEach((fn) => fn.mockReset());
  reads.getTodayQueue.mockResolvedValue({ upNext: [], suggestedId: null, more: 0 });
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

async function draw(focus: FocusCard[], listed: ActionItem[], onUpgrade?: () => void) {
  reads.getActions.mockResolvedValue(listed);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FocusSection
          brandId="brand"
          read={Promise.resolve(focus)}
          visit={visit}
          zone="Europe/Istanbul"
          onUpgrade={onUpgrade}
        />
      </NextIntlClientProvider>,
    );
  });
}

describe('FocusSection in the List view', () => {
  it('shows the dark strip with the tasks, time left and today’s progress', async () => {
    const open = action('a');
    await draw(
      [focusCard(open), focusCard(action('b'), { effort: '~30m' })],
      [open, action('c', { status: 'completed', updatedAt: '2026-12-18T07:40:00Z' })],
    );
    const strip = container.querySelector('[data-today-strip="list"]')!;
    expect(strip.textContent).toContain("Today's focus · 3 tasks · about 45 min");
    expect(strip.textContent).toContain('1 of 3 done');
  });

  it('gives each row a status box and one main button of the same width', async () => {
    const going = action('b', { status: 'in_progress', taskTotal: 2, taskCompleted: 1 });
    await draw([focusCard(action('a'), { who: 'agent' }), focusCard(going)], [going]);
    const rows = container.querySelectorAll('[data-focus-id]');
    expect(
      [...rows].map((row) =>
        row.querySelector('[data-row-status]')?.getAttribute('data-row-status'),
      ),
    ).toEqual(['todo', 'in_progress']);
    const buttons = [...rows].map((row) => row.querySelector('a[data-action^="today.focus."]')!);
    expect(buttons.map((b) => b.textContent)).toEqual(['Let the agent do it', 'Continue']);
    for (const button of buttons) {
      expect(button.className).toContain('w-40');
      expect(button.querySelector('span')?.className).toContain('truncate');
    }
  });

  it('lists today’s completed tasks after the open ones, with their result line', async () => {
    const done = action('c', { status: 'completed', updatedAt: '2026-12-18T07:40:00Z' });
    await draw([focusCard(action('a'))], [done]);
    const row = container.querySelector('[data-done-id="c"]')!;
    expect(row.querySelector('[data-row-status="done"]')).not.toBeNull();
    expect(row.textContent).toContain('Result will be measured on the next runs');
    expect(row.querySelector('a')).toBeNull();
  });

  it('shows neither the strip nor done rows while read-only', async () => {
    await draw([focusCard(action('a'))], [], () => {});
    expect(container.querySelector('[data-today-strip]')).toBeNull();
    expect(reads.getActions).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Needs a plan');
  });
});
