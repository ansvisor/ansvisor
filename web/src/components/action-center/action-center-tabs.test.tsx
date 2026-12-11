import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/** The Action Center's tabs: Playbook, Today, Actions, Signals, Agents and History. */

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

let pathname = '/dashboard/action-center/actions';
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => pathname,
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
let planHasAgents = true;
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: (feature: string) => feature !== 'ai_agent' || planHasAgents }),
}));
vi.mock('./first-run-note', () => ({ FirstRunNote: () => null }));
vi.mock('@/stores/use-brand-store', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/stores/use-brand-store')>();
  real.useBrandStore.setState({ activeBrandId: 'b1' });
  return real;
});

import { ActionCenterTabs } from './action-center-tabs';
import { rememberPlaybookDone } from '@/lib/playbooks/done-tab';
import { ChatAgenticProvider } from '@/components/providers/chat-agentic-provider';
import { MenuAccessProvider } from '@/components/providers/menu-access-provider';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  localStorage.clear();
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  planHasAgents = true;
  pathname = '/dashboard/action-center/actions';
});

async function render({
  chatAgentic = false,
  hidden = [] as string[],
  actions,
}: { chatAgentic?: boolean; hidden?: string[]; actions?: React.ReactNode } = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChatAgenticProvider enabled={chatAgentic}>
          <MenuAccessProvider hidden={hidden} canManageMenus={false}>
            <ActionCenterTabs actions={actions} />
          </MenuAccessProvider>
        </ChatAgenticProvider>
      </NextIntlClientProvider>,
    );
  });
}

const tabs = () => [...container.querySelectorAll('nav a')].map((a) => a.textContent);

/**
 * The person's agents as GET /api/chat/agents?view=mine answers: `waiting`
 * of them with a newest run that needs them, `others` working or done.
 */
function stubAgents(waiting: number, others = 0) {
  const agent = (i: number, status: string, run: string | null) => ({
    id: `a${i}`,
    status,
    lastRun: run ? { status: run, at: '2026-11-11T08:00:00Z' } : null,
  });
  const agents = [
    ...Array.from({ length: waiting }, (_, i) => agent(i, 'active', 'needs_you')),
    ...Array.from({ length: others }, (_, i) => agent(100 + i, 'active', 'running')),
    agent(200, 'active', 'succeeded'),
    agent(201, 'draft', null),
    // An archived agent's old run waits on nobody.
    agent(202, 'archived', 'needs_you'),
  ];
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, agents }) }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const current = () => container.querySelector('nav a[aria-current="page"]')?.textContent;

describe('ActionCenterTabs', () => {
  it('are Playbook, Today, Actions, Signals, Agents and History with the new Chat on, Needs review on none', async () => {
    stubAgents(0);
    await render({ chatAgentic: true });
    expect(tabs()).toEqual(['Playbook', 'Today', 'Actions', 'Signals', 'Agents', 'History']);
    const hrefs = [...container.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([
      '/dashboard/action-center/playbook',
      '/dashboard/action-center/today',
      '/dashboard/action-center/actions',
      '/dashboard/action-center/signals',
      '/dashboard/agents',
      '/dashboard/action-center/history',
    ]);
    // Needs review is on Today: no tab here.
    expect(current()).toBe('Actions');
  });

  it('leave Agents out without the new Chat, and read no agent runs', async () => {
    const fetch = stubAgents(1);
    await render({ chatAgentic: false });
    expect(tabs()).toEqual(['Playbook', 'Today', 'Actions', 'Signals', 'History']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('leave Agents out on a plan without agents', async () => {
    planHasAgents = false;
    stubAgents(1);
    await render({ chatAgentic: true });
    expect(tabs()).toEqual(['Playbook', 'Today', 'Actions', 'Signals', 'History']);
  });

  it('leave Agents out when its section is off the person’s menu (menu access), the rest stays', async () => {
    stubAgents(1);
    await render({ chatAgentic: true, hidden: ['agents', 'insights'] });
    expect(tabs()).toEqual(['Playbook', 'Today', 'Actions', 'Signals', 'History']);
  });

  it('count the agents whose run waits on the person, and nothing beside Actions or Signals', async () => {
    const fetch = stubAgents(1, 2);
    await render({ chatAgentic: true });
    expect(fetch).toHaveBeenCalledWith('/api/chat/agents?view=mine', { cache: 'no-store' });
    // Owner's feedback (14 Nov): a number beside Actions or Signals that differed
    // from their lists read as wrong; the menu's dots say what is new or waiting.
    expect(tabs()).toEqual(['Playbook', 'Today', 'Actions', 'Signals', 'Agents1', 'History']);
    for (const key of ['playbook', 'actions', 'signals', 'today', 'history']) {
      expect(container.querySelector(`[data-count="${key}"]`), key).toBeNull();
    }
    // A plain number, as in the mockup: no colour of its own beside the menu's dots.
    const pill = container.querySelector('[data-count="agents"]')!;
    expect(pill.className).toContain('text-muted-foreground');
    expect(pill.className).not.toMatch(/blue|amber|bg-/);
  });

  it('show no count that is 0 or failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, json: async () => ({ ok: false }) })),
    );
    await render({ chatAgentic: true });
    expect(tabs()).toEqual(['Playbook', 'Today', 'Actions', 'Signals', 'Agents', 'History']);
  });

  it('show the count inside the tab, beside its name, as Prompts’ tabs do (owner, 12 Dec 2026)', async () => {
    stubAgents(1, 2);
    await render({ chatAgentic: true });
    const agents = [...container.querySelectorAll('nav a')].find((a) =>
      a.textContent?.startsWith('Agents'),
    )!;
    const count = agents.querySelector('[data-count="agents"]')!;
    expect(count.textContent).toBe('1');
    // In the tab's own row, not over its corner, where it read as spilling out.
    expect(count.className).not.toMatch(/(^|\s)absolute(\s|$)/);
    expect(count.className).toContain('text-xs');
  });

  it('show the last count at once on the next page while it is read again, and none once it is 0', async () => {
    // Each page draws the tabs anew.
    const nextPage = () => {
      act(() => root.unmount());
      root = createRoot(container);
    };
    stubAgents(1, 2);
    await render({ chatAgentic: true });
    // The next page's read hasn't answered yet: the row keeps its count.
    nextPage();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    );
    await render({ chatAgentic: true });
    expect(container.querySelector('[data-count="agents"]')?.textContent).toBe('1');
    nextPage();
    stubAgents(0);
    await render({ chatAgentic: true });
    expect(container.querySelector('[data-count="agents"]')).toBeNull();
  });

  it('mark the tab of the page shown: Playbook, Today, Agents under its pages, and History on KPIs', async () => {
    stubAgents(0);
    for (const [path, tab] of [
      ['/dashboard/action-center/playbook', 'Playbook'],
      ['/dashboard/action-center/today', 'Today'],
      ['/dashboard/agents/new', 'Agents'],
      ['/dashboard/action-center/history', 'History'],
      ['/dashboard/action-center/kpis', 'History'],
    ] as const) {
      pathname = path;
      await render({ chatAgentic: true });
      expect(current()).toBe(tab);
    }
    pathname = '/dashboard/action-center/review';
    await render({ chatAgentic: true });
    expect(current()).toBeUndefined();
  });

  /** The redesign's header: the page's range and actions on the tabs' row, at its right. */
  it('put a page’s actions at the row’s right, and draw the tabs alone without any', async () => {
    await render({ actions: <button type="button">Export CSV</button> });
    const row = container.querySelector('[data-slot="action-center-tabs-row"]')!;
    const nav = row.querySelector('nav')!;
    const right = row.querySelector('[data-slot="action-center-actions"]')!;
    expect(right.textContent).toBe('Export CSV');
    expect(nav.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row.className).toContain('justify-between');

    await render();
    expect(container.querySelector('[data-slot="action-center-tabs-row"]')).toBeNull();
    expect(container.querySelector('nav')).not.toBeNull();
  });

  it('move a finished playbook to the row’s end with a tick (owner, 6 Dec 2026)', async () => {
    await render();
    expect(tabs()[0]).toBe('Playbook');
    expect(container.querySelector('[data-playbook-done]')).toBeNull();
    await act(async () => rememberPlaybookDone('b1', true));
    expect(tabs()).toEqual(['Today', 'Actions', 'Signals', 'History', 'Playbook']);
    expect(container.querySelector('[data-playbook-done]')?.getAttribute('aria-label')).toBe(
      'Every step is done',
    );
    // Another brand's playbook is its own.
    await act(async () => {
      rememberPlaybookDone('b1', false);
      rememberPlaybookDone('b2', true);
    });
    expect(tabs()[0]).toBe('Playbook');
  });
});
