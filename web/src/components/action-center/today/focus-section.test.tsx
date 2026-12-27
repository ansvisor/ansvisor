import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import type { ActionItem } from '@/lib/actions/action-center';
import type { FocusCard } from '@/lib/actions/today-focus';
import { FocusSection } from './focus-section';

/**
 * Do these first on Today: compact rows with one main button each, and what
 * was completed today after the open ones with its result line.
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
}));
vi.mock('@/lib/action-center-reads', () => reads);
vi.mock('@/lib/actions/action-center', () => ({ getActions: reads.getActions }));
vi.mock('@/lib/actions/today-focus', () => ({
  getTodayFocus: reads.getTodayFocus,
  skipTodayFocus: reads.skipTodayFocus,
}));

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
  it('gives each row one main button of one word, the agent offered beside it', async () => {
    const going = action('b', { status: 'in_progress', taskTotal: 2, taskCompleted: 1 });
    await draw([focusCard(action('a'), { who: 'agent' }), focusCard(going)], [going]);
    const rows = [...container.querySelectorAll('[data-focus-id]')];
    expect(rows.map((row) => row.getAttribute('data-row-status-of'))).toEqual([
      'todo',
      'in_progress',
    ]);
    expect(rows.map((row) => [...row.querySelectorAll('a')].map((a) => a.textContent))).toEqual([
      ['Let the agent do it', 'Start'],
      ['Continue'],
    ]);
    // Effort where there are no steps to count; the steps done where there are.
    expect(rows[0].textContent).toContain('about ~15m');
    expect(rows[1].textContent).toContain('1 of 2 steps done');
  });

  it('takes a completed one out of the open rows at once', async () => {
    const done = action('a', { status: 'completed', updatedAt: '2026-12-18T07:40:00Z' });
    await draw([focusCard(action('a')), focusCard(action('b'))], [done]);
    expect(container.querySelector('[data-focus-id="a"]')).toBeNull();
    expect(container.querySelector('[data-done-id="a"]')).not.toBeNull();
    expect(container.querySelector('[data-focus-id="b"]')).not.toBeNull();
  });

  it('lists today’s completed tasks after the open ones, with their result line', async () => {
    const done = action('c', { status: 'completed', updatedAt: '2026-12-18T07:40:00Z' });
    await draw([focusCard(action('a'))], [done]);
    const row = container.querySelector('[data-done-id="c"]')!;
    expect(row.querySelector('[aria-label="Done"]')).not.toBeNull();
    expect(row.textContent).toContain('Result will be measured on the next runs');
    expect(row.querySelector('a')).toBeNull();
  });

  it('shows no done rows while read-only', async () => {
    await draw([focusCard(action('a'))], [], () => {});
    expect(container.querySelector('[data-done-id]')).toBeNull();
    expect(reads.getActions).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Needs a plan');
  });
});
