import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ActionRun } from '@/lib/action-center/action-runs';
import {
  ACTION_RUN_STARTED_EVENT,
  ActionRunsSection,
  announceActionRun,
} from './action-runs-section';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function render(runs: ActionRun[]) {
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() =>
    root.render(
      <NextIntlClientProvider
        locale="en"
        messages={messages}
        now={new Date('2026-11-28T12:00:00Z')}
      >
        <ActionRunsSection runs={runs} />
      </NextIntlClientProvider>,
    ),
  );
  return { container, unmount: () => act(() => root.unmount()) };
}

const at = '2026-11-28T11:00:00Z';

describe('ActionRunsSection', () => {
  it('lists each run with who ran it, where it stands and its chat', () => {
    const { container, unmount } = render([
      { id: 'r1', kind: 'agent', agent: 'Win-back', status: 'queued', at, href: null },
      { id: 'e1', kind: 'chat', agent: null, status: 'started', at, href: '/dashboard/chat/c1' },
      { id: 'r2', kind: 'agent', agent: null, status: 'failed', at, href: '/dashboard/chat/c2' },
    ]);
    expect(container.textContent).toContain('Runs on this action');
    const rows = Array.from(container.querySelectorAll('[data-slot="action-run"]'));
    expect(rows.map((row) => row.textContent)).toEqual([
      'Win-back Queued · starts when its turn comes · 1 hour ago',
      'Chat Started · 1 hour agoOpen chat',
      'A deleted agent Failed · 1 hour agoOpen chat',
    ]);
    const links = Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/dashboard/chat/c1', '/dashboard/chat/c2']);
    unmount();
  });

  it('shows nothing without runs', () => {
    const { container, unmount } = render([]);
    expect(container.textContent).toBe('');
    unmount();
  });

  it('announces a new run on an action', () => {
    const seen = vi.fn();
    window.addEventListener(ACTION_RUN_STARTED_EVENT, seen);
    announceActionRun('a1');
    window.removeEventListener(ACTION_RUN_STARTED_EVENT, seen);
    expect((seen.mock.calls[0][0] as CustomEvent).detail).toEqual({ actionId: 'a1' });
  });
});
