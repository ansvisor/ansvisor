import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ChatListItem } from '@/lib/chat/conversations';

/**
 * The chat menu and its shell (CHAT-01 items 6, 9a–9f; CHAT-23 G1): the
 * toggle and New chat, Home with what needs the person, Settings a row
 * whose list (General, Activity, What Chat can do, Tool policy) folds with
 * the menu's ▾ / ▴, Agents at work in
 * three rows with See all and Show less, Chats by day, Search chats in
 * place of the days while typing, All chats and Archived at the end, and no
 * item for a page that isn't built. `Ctrl+\` hides the menu, keeps the
 * choice on the person and shows the strip instead; `Ctrl+Shift+O` starts a
 * new chat; `Ctrl K` opens the search palette and closes it again.
 */

const nav = vi.hoisted(() => ({ pathname: '/dashboard/chat', push: vi.fn() }));
const search = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(search.value) }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push }),
}));
vi.mock('@/components/agentic/runs-tray', () => ({
  RunsTray: () => <button type="button" data-action="runs.toggleTray" />,
}));
vi.mock('@/lib/actions/chat-schedules', () => ({ countChatSchedules: vi.fn(async () => 2) }));
vi.mock('@/lib/actions/chat-prefs', () => ({
  saveChatMenuOpen: vi.fn(async () => ({ ok: true })),
}));
// The Connections row's Ask your Admin (W4-25) sends through this server action.
vi.mock('@/lib/actions/chat-access-requests', () => ({
  requestAccess: vi.fn(async () => ({ ok: true })),
}));
const usage = vi.hoisted(() => ({ percentUsed: null as number | null, trial: false }));
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({
    usage:
      usage.percentUsed === null
        ? null
        : {
            unlimited: false,
            percentUsed: usage.percentUsed,
            features: [],
            plan: 'growth',
            trial: usage.trial,
          },
    refresh: () => undefined,
  }),
}));

const { ChatMenuView, MoreMenu } = await import('./chat-menu');
const { ChatShell } = await import('./chat-shell');
const { useChatCrumb } = await import('./chat-crumb');
const { AgentsSeen } = await import('./agents/agents-seen');
const { saveChatMenuOpen } = await import('@/lib/actions/chat-prefs');
const { useChatRailStore } = await import('@/stores/use-chat-rail-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const NOW = new Date('2026-10-30T12:00:00');

const chat = (id: string, row: Partial<ChatListItem> = {}): ChatListItem => ({
  id,
  title: `Chat ${id}`,
  brand: 'Ansvisor',
  pinned: false,
  archived: false,
  shared: false,
  mine: true,
  ownerInitials: null,
  lastMessageAt: '2026-10-30T09:00:00',
  unread: false,
  state: 'idle',
  step: null,
  progress: null,
  finishedAt: null,
  ...row,
});

let root: Root;
let host: HTMLDivElement;
/** The window's width, as the shell's media queries read it. */
let windowWidth = 1280;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  nav.pathname = '/dashboard/chat';
  nav.push.mockClear();
  vi.mocked(saveChatMenuOpen).mockClear();
  usage.percentUsed = null;
  usage.trial = false;
  window.sessionStorage.clear();
  windowWidth = 1280;
  window.matchMedia = ((query: string) => ({
    matches: windowWidth >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  window.localStorage?.clear?.();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render(node: ReactNode) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {node}
      </NextIntlClientProvider>,
    );
  });
}

const action = (name: string) => host.querySelectorAll<HTMLElement>(`[data-action="${name}"]`);
const text = () => host.textContent ?? '';

function menu(chats: ChatListItem[], extra: Partial<Parameters<typeof ChatMenuView>[0]> = {}) {
  return (
    <ChatMenuView
      status="ready"
      chats={chats}
      total={chats.length}
      pathname="/dashboard/chat"
      open
      onToggle={() => undefined}
      onNewChat={() => undefined}
      onRetry={() => undefined}
      now={NOW}
      {...extra}
    />
  );
}

describe('ChatMenuView', () => {
  it('puts the Connections row first under More, its list closed until opened (W4-25)', async () => {
    await render(menu([]));
    await act(async () => action('chatMenu.toggleMore')[0].click());
    const row = host.querySelector<HTMLElement>('#chat-menu-more')!.firstElementChild!;
    expect(row.textContent).toBe('Connections▾');
    expect(
      row.querySelector('[data-action="chatMenu.openConnections"]')?.getAttribute('href'),
    ).toBe('/dashboard/chat/connections');
    expect(action('chatMenu.toggleConnections')[0].getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('#chat-menu-connections')).toBeNull();
  });

  it("shows the toggle, New chat with its keys, Home and Settings' pages, and no unbuilt page", async () => {
    await render(menu([]));
    const toggle = action('chatMenu.toggle')[0];
    expect(toggle.getAttribute('aria-label')).toBe('Hide chat menu');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('title')).toBe('Hide menu · Ctrl+\\');
    expect(action('chat.new')[0].textContent).toContain('New chat');
    // Plain: its keys are in the hover tip only (owner, 30 Nov 2026).
    expect(action('chat.new')[0].textContent).not.toMatch(/⌘|Ctrl/);
    expect(action('chat.new')[0].getAttribute('title')).toMatch(/⌘⇧O|Ctrl ⇧ O/);
    expect(action('chatMenu.openHome')[0].getAttribute('aria-current')).toBe('page');
    // Settings' pages, once its list is opened.
    await act(async () => action('chatMenu.toggleSettings')[0].click());
    expect(action('chatMenu.openActivity')[0].getAttribute('href')).toBe(
      '/dashboard/chat/activity',
    );
    expect(action('chatMenu.openCapabilities')[0].getAttribute('href')).toBe(
      '/dashboard/chat/capabilities',
    );
    expect(action('chatMenu.openPolicy')[0].getAttribute('href')).toBe('/dashboard/chat/policy');
    expect(action('chatMenu.openSettings')[0].getAttribute('href')).toBe(
      '/dashboard/chat/settings',
    );
    expect(action('chatMenu.openSettings')[0].textContent).toBe('General');
    // Settings alone: no usage beside it, only its ▴.
    expect(action('chatMenu.toggleSettings')[0].textContent).toBe('Settings▴');
    expect(action('chatMenu.openInbox')[0].getAttribute('href')).toBe('/dashboard/chat/inbox');
    // Files and Scheduled, once More is opened.
    await act(async () => action('chatMenu.toggleMore')[0].click());
    expect(action('chatMenu.openFiles')[0].getAttribute('href')).toBe('/dashboard/chat/files');
    // Action Center › Agents, out of Chat, with "New" until it is first opened (governance mockup #cnav).
    expect(action('chatMenu.openAgents')[0].getAttribute('href')).toBe('/dashboard/agents');
    expect(action('chatMenu.openAgents')[0].textContent).toBe('AgentsNew');
    // Skills (W3-07).
    expect(action('chatMenu.openSkills')[0].getAttribute('href')).toBe('/dashboard/chat/skills');
    // Scheduled (W3-03), with no count while no job is on.
    expect(action('chatMenu.openScheduled')[0].getAttribute('href')).toBe(
      '/dashboard/chat/scheduled',
    );
    expect(action('chatMenu.openScheduled')[0].textContent).toBe('Scheduled');
    await render(menu([], { scheduled: 3, pathname: '/dashboard/chat/scheduled/x' }));
    const scheduled = action('chatMenu.openScheduled')[0];
    expect(scheduled.textContent).toBe('Scheduled3');
    expect(scheduled.getAttribute('aria-label')).toBe('Scheduled, 3 jobs on');
    expect(scheduled.getAttribute('aria-current')).toBe('page');
    await render(menu([]));
    expect(text()).toContain('No chats yet.');
    expect(action('chatMenu.searchChats')[0].getAttribute('placeholder')).toBe(
      'Search chats · Ctrl K',
    );
    expect(action('chatMenu.openAllChats')[0].getAttribute('href')).toBe('/dashboard/chat/all');
    expect(action('chatMenu.openAllChats')[0].textContent).toBe('All chats · 0 ›');
    expect(action('chatMenu.openArchived')[0].getAttribute('href')).toBe(
      '/dashboard/chat/all?tab=archived',
    );
  });

  describe('Settings', () => {
    // A browser's storage, where the menu's folds are kept.
    const kept = new Map<string, string>();
    beforeEach(() => {
      kept.clear();
      vi.stubGlobal('localStorage', {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
        removeItem: (key: string) => void kept.delete(key),
        clear: () => kept.clear(),
      });
    });
    afterEach(() => vi.unstubAllGlobals());

    const toggle = () => action('chatMenu.toggleSettings')[0];
    const items = () => host.querySelector<HTMLElement>('#chat-menu-settings');
    const sections = () => JSON.parse(kept.get('ansvisor.chatMenu.sections') ?? '{}');
    const stored = () => sections().settings;
    /** The menu again, as on the next visit to a page. */
    async function revisit(pathname = '/dashboard/chat') {
      act(() => root.unmount());
      root = createRoot(host);
      await render(menu([], { pathname }));
    }

    it('is a row in Menu that shows or hides its list with the ▾ / ▴, and no Governance section', async () => {
      const onNavigate = vi.fn();
      await render(menu([], { onNavigate }));
      // No Governance title or section of its own any more.
      expect(text()).not.toContain('Governance');
      expect(action('chatMenu.toggleGovernance')).toHaveLength(0);
      // In Menu, right after Skills and before More.
      const row = toggle();
      expect(row.closest('#chat-menu-items')).not.toBeNull();
      const order = [...host.querySelectorAll('#chat-menu-items [data-action]')].map((el) =>
        el.getAttribute('data-action'),
      );
      expect(order.indexOf('chatMenu.toggleSettings')).toBe(
        order.indexOf('chatMenu.openSkills') + 1,
      );
      expect(order[order.indexOf('chatMenu.toggleSettings') + 1]).toBe('chatMenu.toggleMore');
      // A button that folds, not a link.
      expect(row.tagName).toBe('BUTTON');
      expect(row.getAttribute('type')).toBe('button');
      expect(row.getAttribute('href')).toBeNull();
      expect(row.getAttribute('title')).toBe('Show or hide the pages under Settings');
      expect(row.getAttribute('aria-expanded')).toBe('false');
      expect(row.getAttribute('aria-controls')).toBe('chat-menu-settings');
      expect(row.textContent).toBe('Settings▾');
      // Its arrow in the box the sections' ▾ / ▴ have.
      const arrow = row.querySelector<HTMLElement>('[aria-hidden]')!;
      expect(arrow.textContent).toBe('▾');
      const box = action('chatMenu.toggleMenuSection')[0].className.split(' ');
      expect(arrow.className.split(' ').every((name) => box.includes(name))).toBe(true);
      // Folded at first.
      expect(items()).toBeNull();
      expect(action('chatMenu.openSettings')).toHaveLength(0);
      expect(action('chatMenu.openActivity')).toHaveLength(0);

      await act(async () => row.click());
      expect(row.getAttribute('aria-expanded')).toBe('true');
      expect(arrow.textContent).toBe('▴');
      // Folding goes nowhere: the drawer stays open.
      expect(onNavigate).not.toHaveBeenCalled();
      expect(
        [...items()!.querySelectorAll('a')].map((a) => [
          a.textContent,
          a.getAttribute('href'),
          a.getAttribute('data-action'),
        ]),
      ).toEqual([
        ['General', '/dashboard/chat/settings', 'chatMenu.openSettings'],
        ['Activity', '/dashboard/chat/activity', 'chatMenu.openActivity'],
        ['What Chat can do', '/dashboard/chat/capabilities', 'chatMenu.openCapabilities'],
        ['Tool policy', '/dashboard/chat/policy', 'chatMenu.openPolicy'],
      ]);
      // Indented under the row, as Connections' list.
      for (const link of items()!.querySelectorAll('a'))
        expect(link.className).toContain('ps-[23px]');
      // Home is the page shown: none of Settings' items is marked.
      expect(items()!.querySelector('[aria-current]')).toBeNull();

      await act(async () => row.click());
      expect(row.getAttribute('aria-expanded')).toBe('false');
      expect(arrow.textContent).toBe('▾');
      expect(items()).toBeNull();
    });

    it('remembers whether it was left open or closed in this browser', async () => {
      await render(menu([]));
      await act(async () => toggle().click());
      expect(stored()).toBe(false);
      await revisit();
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(items()).not.toBeNull();

      await act(async () => toggle().click());
      expect(stored()).toBe(true);
      await revisit();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      // The other sections' folds are kept beside it.
      await act(async () => action('chatMenu.toggleChats')[0].click());
      expect(sections()).toMatchObject({ settings: true, chats: true });
    });

    it("drops Governance's old fold, and starts Settings' list closed", async () => {
      kept.set('ansvisor.chatMenu.sections', JSON.stringify({ governance: false, chats: true }));
      await render(menu([]));
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(action('chatMenu.toggleChats')[0].getAttribute('aria-expanded')).toBe('false');
      await act(async () => toggle().click());
      expect(sections()).toMatchObject({ settings: false, chats: true });
      expect(sections()).not.toHaveProperty('governance');
    });

    it('is open on one of its pages, with that page marked, without remembering it', async () => {
      await render(menu([], { pathname: '/dashboard/chat/settings' }));
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(action('chatMenu.openSettings')[0].getAttribute('aria-current')).toBe('page');
      expect(action('chatMenu.openActivity')[0].getAttribute('aria-current')).toBeNull();
      // The row itself is never marked: its sub-item is.
      expect(toggle().getAttribute('aria-current')).toBeNull();
      expect(toggle().className.split(' ')).not.toContain('bg-sidebar-accent');
      // Opened by the page, not by the person: nothing is kept.
      expect(stored()).toBeUndefined();

      await revisit('/dashboard/chat/activity');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(action('chatMenu.openActivity')[0].getAttribute('aria-current')).toBe('page');
      expect(action('chatMenu.openSettings')[0].getAttribute('aria-current')).toBeNull();
      expect(action('chatMenu.openCapabilities')[0].getAttribute('aria-current')).toBeNull();
      expect(action('chatMenu.openPolicy')[0].getAttribute('aria-current')).toBeNull();

      // Left closed before: What Chat can do's page still opens it.
      kept.set('ansvisor.chatMenu.sections', JSON.stringify({ settings: true }));
      await revisit('/dashboard/chat/capabilities');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(action('chatMenu.openCapabilities')[0].getAttribute('aria-current')).toBe('page');

      // Tool policy is a Settings tab in Chat too: its page opens the list and marks it alone.
      kept.set('ansvisor.chatMenu.sections', JSON.stringify({ settings: true }));
      await revisit('/dashboard/chat/policy');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(action('chatMenu.openPolicy')[0].getAttribute('aria-current')).toBe('page');
      expect(action('chatMenu.openPolicy')[0].className.split(' ')).toContain('bg-sidebar-accent');
      expect(items()!.querySelectorAll('[aria-current="page"]')).toHaveLength(1);

      // Moving to one of its pages from elsewhere opens it too.
      await revisit('/dashboard/chat/inbox');
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      await render(menu([], { pathname: '/dashboard/chat/settings' }));
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(action('chatMenu.openSettings')[0].getAttribute('aria-current')).toBe('page');

      // The person can still close it there, and that is kept.
      await act(async () => toggle().click());
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(items()).toBeNull();
      expect(stored()).toBe(true);
    });
  });

  describe('More (the short menu, option A)', () => {
    // A browser's storage, where the menu's folds are kept.
    const kept = new Map<string, string>();
    beforeEach(() => {
      kept.clear();
      vi.stubGlobal('localStorage', {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
        removeItem: (key: string) => void kept.delete(key),
        clear: () => kept.clear(),
      });
    });
    afterEach(() => vi.unstubAllGlobals());

    const toggle = () => action('chatMenu.toggleMore')[0];
    const items = () => host.querySelector<HTMLElement>('#chat-menu-more');
    const chevron = () => toggle().querySelector<HTMLElement>('[data-slot="more-chevron"]')!;
    const stored = () => JSON.parse(kept.get('ansvisor.chatMenu.sections') ?? '{}').more;
    /** The menu again, as on the next visit to a page. */
    async function revisit(pathname = '/dashboard/chat') {
      act(() => root.unmount());
      root = createRoot(host);
      await render(menu([], { pathname, scheduled: 2 }));
    }
    const menuOrder = () =>
      [...host.querySelectorAll('#chat-menu-items [data-action]')].map((el) =>
        el.getAttribute('data-action'),
      );

    it('shows Home, Inbox, Agents, Skills and Settings, then More, closed at first', async () => {
      const needsYou = [chat('a', { state: 'needsYou' })];
      await render(menu(needsYou, { scheduled: 2 }));
      expect(menuOrder()).toEqual([
        'chatMenu.openHome',
        'chatMenu.openInbox',
        'chatMenu.openAgents',
        'chatMenu.openSkills',
        'chatMenu.toggleSettings',
        'chatMenu.toggleMore',
      ]);
      // The Inbox keeps its count.
      expect(action('chatMenu.openInbox')[0].textContent).toBe('Inbox1');
      // A muted row that folds, its ▸ before its name: a button, so the keyboard opens it.
      const row = toggle();
      expect(row.tagName).toBe('BUTTON');
      expect(row.getAttribute('type')).toBe('button');
      expect(row.textContent).toBe('▸More');
      expect(row.getAttribute('title')).toBe('Show or hide Connections, Files and Scheduled');
      expect(row.getAttribute('aria-expanded')).toBe('false');
      expect(row.getAttribute('aria-controls')).toBe('chat-menu-more');
      expect(row.className.split(' ')).toContain('text-muted-foreground');
      expect(chevron().getAttribute('aria-hidden')).toBe('true');
      expect(chevron().className.split(' ')).not.toContain('rotate-90');
      // Mirrored in right-to-left, with logical classes only.
      expect(chevron().className.split(' ')).toContain('rtl:-scale-x-100');
      // Its pages hidden until it is opened.
      expect(items()).toBeNull();
      expect(action('chatMenu.openConnections')).toHaveLength(0);
      expect(action('chatMenu.openFiles')).toHaveLength(0);
      expect(action('chatMenu.openScheduled')).toHaveLength(0);
      expect(stored()).toBeUndefined();
    });

    it('opens and closes in place, Connections, Files and Scheduled under it in that order', async () => {
      const onNavigate = vi.fn();
      await render(menu([], { onNavigate, scheduled: 2 }));
      await act(async () => toggle().click());
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(chevron().className.split(' ')).toContain('rotate-90');
      // Opening goes nowhere: the drawer stays open.
      expect(onNavigate).not.toHaveBeenCalled();
      expect(
        [...items()!.querySelectorAll('[data-action]')].map((el) => el.getAttribute('data-action')),
      ).toEqual([
        'chatMenu.openConnections',
        'chatMenu.toggleConnections',
        'chatMenu.openFiles',
        'chatMenu.openScheduled',
      ]);
      // Indented under the row; each page at its own address, Scheduled with its jobs on.
      expect(items()!.className).toContain('ps-4');
      expect(action('chatMenu.openConnections')[0].getAttribute('href')).toBe(
        '/dashboard/chat/connections',
      );
      expect(action('chatMenu.openFiles')[0].getAttribute('href')).toBe('/dashboard/chat/files');
      expect(action('chatMenu.openScheduled')[0].getAttribute('href')).toBe(
        '/dashboard/chat/scheduled',
      );
      expect(action('chatMenu.openScheduled')[0].textContent).toBe('Scheduled2');
      // Connections' own list still folds on its own, closed at first.
      expect(action('chatMenu.toggleConnections')[0].getAttribute('aria-expanded')).toBe('false');
      expect(items()!.querySelector('[aria-current]')).toBeNull();

      await act(async () => toggle().click());
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(chevron().className.split(' ')).not.toContain('rotate-90');
      expect(items()).toBeNull();
    });

    it('remembers whether it was left open or closed in this browser', async () => {
      await render(menu([]));
      await act(async () => toggle().click());
      expect(stored()).toBe(false);
      await revisit();
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(items()).not.toBeNull();

      await act(async () => toggle().click());
      expect(stored()).toBe(true);
      await revisit();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(items()).toBeNull();
    });

    it('starts closed when the browser keeps nothing, or its storage fails', async () => {
      vi.stubGlobal('localStorage', {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
      });
      await render(menu([]));
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      // It still opens, for this visit.
      await act(async () => toggle().click());
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
    });

    it('is open on one of its pages, with that page marked, without remembering it', async () => {
      await revisit('/dashboard/chat/files');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(action('chatMenu.openFiles')[0].getAttribute('aria-current')).toBe('page');
      expect(items()!.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
      // The row itself is never marked: its page is.
      expect(toggle().getAttribute('aria-current')).toBeNull();
      expect(stored()).toBeUndefined();

      // A scheduled job's page marks Scheduled; left closed before, it still opens.
      kept.set('ansvisor.chatMenu.sections', JSON.stringify({ more: true }));
      await revisit('/dashboard/chat/scheduled/1f0c9a3e-0000-4000-8000-000000000000');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(action('chatMenu.openScheduled')[0].getAttribute('aria-current')).toBe('page');

      await revisit('/dashboard/chat/connections');
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(action('chatMenu.openConnections')[0].getAttribute('aria-current')).toBe('page');

      // Moving to one of its pages from elsewhere opens it too.
      await revisit('/dashboard/chat/inbox');
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      await render(menu([], { pathname: '/dashboard/chat/files' }));
      expect(toggle().getAttribute('aria-expanded')).toBe('true');

      // The person can still close it there, and that is kept.
      await act(async () => toggle().click());
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(items()).toBeNull();
      expect(stored()).toBe(true);
    });

    it('folds away with the Menu section, and has no row with no page under it to show', async () => {
      await render(menu([]));
      await act(async () => action('chatMenu.toggleMenuSection')[0].click());
      expect(action('chatMenu.toggleMore')).toHaveLength(0);
      // With all three of its pages off the menu, no More row.
      await render(
        <MoreMenu open onToggle={() => undefined}>
          {false}
          {null}
        </MoreMenu>,
      );
      expect(action('chatMenu.toggleMore')).toHaveLength(0);
      expect(items()).toBeNull();
    });
  });

  it('lists the matching chats in place of the days while Search chats has words', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({
        ok: true,
        chats: url.includes('q=zzz') ? [] : [chat('found', { title: 'Citations drop' })],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    await render(menu([chat('t', { lastMessageAt: '2026-10-30T10:00:00' })], { archived: 2 }));
    expect(action('chatMenu.openArchived')[0].textContent).toBe('Archived · 2 ›');
    const field = action('chatMenu.searchChats')[0] as HTMLInputElement;
    const type = async (value: string) => {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 260));
      });
    };
    await type('citat');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/chat/conversations/search?q=citat&view=active',
      expect.anything(),
    );
    expect(text()).toContain('Citations drop');
    expect(text()).not.toContain('Today');
    await type('zzz');
    expect(text()).toContain('No chats match.');
    await act(async () => action('emptyState.clearFilters')[0].click());
    expect(field.value).toBe('');
    expect(text()).toContain('Today');
    vi.unstubAllGlobals();
  });

  it('counts what needs the person on the Inbox, and lists Agents at work in three rows until See all', async () => {
    const chats = [
      chat('a', { state: 'needsYou', progress: { done: 3, total: 6 } }),
      chat('b', {
        state: 'running',
        step: 'Comparing cited pages',
        progress: { done: 1, total: 5 },
      }),
      chat('c', { state: 'running' }),
      chat('p', { state: 'paused' }),
      chat('d', { state: 'done', unread: true, finishedAt: '2026-10-30T08:02:00' }),
      chat('e'),
    ];
    await render(menu(chats));
    // The Inbox counts what needs the person, as its Needs you tab (CH-04).
    const inbox = action('chatMenu.openInbox')[0];
    expect(inbox.textContent).toBe('Inbox1');
    expect(inbox.getAttribute('aria-label')).toBe('Inbox · 1 needs you');
    // Agents at work: what is under way or waits (UX audit CH-03), not a finished answer.
    expect(text()).toContain('Agents at work4');
    expect(text()).toContain('Waiting for your OK · step 4 of 6');
    expect(text()).toContain('Step 2 of 5 · Comparing cited pages');
    await act(async () => action('chatMenu.seeAllRuns')[0].click());
    expect(action('chatMenu.showLessRuns')).toHaveLength(1);
    await act(async () => action('chatMenu.showLessRuns')[0].click());
    // The finished one is under its day, with its result, never in Agents at work.
    expect(text()).toContain('Done · 08:02');
    expect(action('chatMenu.openChat')).toHaveLength(5);
  });

  it('names Agents "Agents · in Action Center", marks it as leaving Chat, and keeps Agents at work', async () => {
    const chats = [
      chat('a', { state: 'needsYou', progress: { done: 3, total: 6 } }),
      chat('b', { state: 'running' }),
    ];
    await render(menu(chats));
    const agents = action('chatMenu.openAgents')[0];
    // The same page, its New pill until it is first opened; where it is now only for screen readers.
    expect(agents.getAttribute('href')).toBe('/dashboard/agents');
    expect(agents.textContent).toBe('AgentsNew');
    expect(agents.getAttribute('aria-label')).toBe('Agents · in Action Center');
    // It leaves Chat (CH-05): an arrow, and a tooltip saying where it goes.
    expect(agents.querySelector('[data-slot="leaves-chat"]')).not.toBeNull();
    expect(agents.getAttribute('title')).toBe('Opens Action Center › Agents, outside Chat');
    expect(text()).toContain('Agents at work2');
    expect(text()).toContain('Waiting for your OK · step 4 of 6');
  });

  it("shows the menu's dots on its chats: grey working, yellow waiting, green new, red broken", async () => {
    const chats = [
      chat('a', { state: 'needsYou' }),
      chat('b', { state: 'running' }),
      chat('d', { state: 'done', unread: true, finishedAt: '2026-10-30T08:02:00' }),
      chat('f', { state: 'failed', finishedAt: '2026-10-30T08:00:00' }),
      chat('p', { state: 'paused' }),
      chat('e'),
    ];
    await render(menu(chats));
    // Three at work fit without See all; the finished ones are under their day.
    expect(action('chatMenu.seeAllRuns')).toHaveLength(0);
    const dotOf = (id: string) => {
      const row = [...action('chatMenu.openChat')].find(
        (link) => link.getAttribute('href') === `/dashboard/chat/${id}`,
      )!;
      return row.querySelector<HTMLElement>('[data-slot="chat-dot"] [data-menu-dot]');
    };
    expect(['a', 'b', 'd', 'f', 'p', 'e'].map((id) => dotOf(id)?.dataset.menuDot ?? null)).toEqual([
      'yellow',
      'grey',
      'green',
      'red',
      null,
      null,
    ]);
    expect(dotOf('a')?.getAttribute('aria-label')).toBe(
      'Needs you: Chat is waiting for your answer or OK',
    );
    expect(dotOf('b')?.getAttribute('title')).toBe('Working on it: Chat is working in this chat');
    expect(dotOf('b')?.className).toContain('motion-reduce:animate-none');
    expect(dotOf('d')?.getAttribute('aria-label')).toBe(
      'New results: Chat finished since you last opened it',
    );
    expect(dotOf('f')?.getAttribute('role')).toBe('img');
    expect(dotOf('f')?.textContent).toBe('!');
    // No constant grey dot: an idle chat keeps the dot's spot, empty.
    expect(host.querySelector('[data-slot="list-dot"]')).toBeNull();
  });

  it("leaves a teammate's shared chat out of the Inbox: it waits on its author", async () => {
    await render(
      menu([
        chat('a', { state: 'running' }),
        chat('t', { mine: false, shared: true, ownerInitials: 'SL', state: 'needsYou' }),
      ]),
    );
    const inbox = action('chatMenu.openInbox')[0];
    expect(inbox.textContent).toBe('Inbox');
    expect(inbox.getAttribute('aria-label')).toBeNull();
  });

  it('leads a title more than one chat has with its date, and keeps one menu scroll (CH-08, CH-15)', async () => {
    await render(
      menu([
        chat('a', { title: 'What’s new in Ansvisor', lastMessageAt: '2026-10-30T10:00:00' }),
        chat('b', { title: 'What’s new in Ansvisor', lastMessageAt: '2026-10-28T09:00:00' }),
        chat('c', { title: 'Pricing citations', lastMessageAt: '2026-10-30T09:00:00' }),
      ]),
    );
    const dates = [...host.querySelectorAll('[data-slot="chat-row-date"]')].map(
      (el) => el.textContent,
    );
    expect(dates).toEqual(['10:00 · ', 'Oct 28 · ']);
    // New chat and Search chats sit at the top of the one scroll area: the Chats list has none of its own.
    const nav = host.querySelector('nav')!;
    expect(nav.className).toContain('overflow-y-auto');
    expect(host.querySelector('[data-slot="chat-menu-top"] #chat-menu-search')).not.toBeNull();
    expect(nav.querySelectorAll('.overflow-y-auto')).toHaveLength(0);
  });

  it('groups the other chats by day, bold while unread, and folds Chats', async () => {
    await render(
      menu([
        chat('t', { lastMessageAt: '2026-10-30T10:00:00' }),
        chat('y', { lastMessageAt: '2026-10-29T10:00:00', title: null }),
        chat('s', { lastMessageAt: '2026-09-02T10:00:00', ownerInitials: 'SL', mine: false }),
      ]),
    );
    expect(text()).toContain('Today');
    expect(text()).toContain('Yesterday');
    expect(text()).toContain('September');
    expect(text()).toContain('New chat');
    expect(text()).toContain('SL');
    const fold = action('chatMenu.toggleChats')[0];
    await act(async () => fold.click());
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(action('chatMenu.openChat')).toHaveLength(0);
  });

  it("offers Clear on a day with the person's own chats, never on Pinned or a teammate's day", async () => {
    const onClearGroup = vi.fn();
    await render(
      menu(
        [
          chat('p', { lastMessageAt: '2026-10-30T11:00:00', pinned: true }),
          chat('a', { lastMessageAt: '2026-10-25T10:00:00' }),
          chat('b', { lastMessageAt: '2026-10-24T10:00:00' }),
          chat('s', { lastMessageAt: '2026-10-23T10:00:00', mine: false, shared: true }),
          chat('o', { lastMessageAt: '2026-09-02T10:00:00', mine: false, shared: true }),
        ],
        { onClearGroup },
      ),
    );
    const clear = action('chatMenu.clearGroup');
    expect(clear).toHaveLength(1);
    expect(clear[0].getAttribute('aria-label')).toBe('Delete your 2 chats from Previous 7 days');
    await act(async () => clear[0].click());
    expect(onClearGroup).toHaveBeenCalledWith(
      [expect.objectContaining({ id: 'a' }), expect.objectContaining({ id: 'b' })],
      'Previous 7 days',
    );
  });

  it("moves Today's chats to Yesterday once the menu, left open, passes midnight", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-10-30T23:50:00'));
      const at = chat('late', { lastMessageAt: '2026-10-30T23:40:00' });
      await render(menu([at], { now: undefined }));
      expect(text()).toContain('Today');
      vi.setSystemTime(new Date('2026-10-31T00:10:00'));
      // The next read of the list: the same chat, a new array.
      await render(menu([{ ...at }], { now: undefined }));
      expect(text()).toContain('Yesterday');
      expect(text()).not.toContain('Today');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says when the list could not be read, with Retry', async () => {
    const onRetry = vi.fn();
    await render(menu([], { status: 'error', onRetry }));
    expect(text()).toContain("Couldn't load your chats.");
    await act(async () => (host.querySelector('#chat-menu-chats button') as HTMLElement).click());
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('ChatShell', () => {
  /**
   * The place the app sidebar keeps for Chat's menu on Chat's routes (the
   * Sidebar's data-slot="sidebar-chat-menu", out of Chat's providers): the
   * shell draws its menu there, a portal, while it is shown on a wide window.
   */
  function MenuSlot() {
    const setSlot = useChatRailStore((s) => s.setSlot);
    return <div data-slot="sidebar-chat-menu" ref={setSlot} />;
  }
  /** The shell beside the sidebar's place for its menu, as on a Chat route. */
  const shell = (menuOpen = true, children: ReactNode = <p>page</p>) => (
    <>
      <MenuSlot />
      <ChatShell menuOpen={menuOpen}>{children}</ChatShell>
    </>
  );
  const slot = () => host.querySelector<HTMLElement>('[data-slot="sidebar-chat-menu"]')!;
  const frame = () => host.querySelector<HTMLElement>('[data-slot="chat-column"]')!.parentElement!;
  const strip = () => host.querySelector<HTMLElement>('[role="toolbar"]');

  beforeEach(() => useChatRailStore.setState({ open: false, slot: null }));

  it("draws its menu in the sidebar's place for it, not in its own frame, while shown", async () => {
    await render(shell());
    expect(useChatRailStore.getState().slot).toBe(slot());
    const menu = slot().querySelector<HTMLElement>('#chat-menu')!;
    expect(menu).not.toBeNull();
    expect(host.querySelectorAll('#chat-menu')).toHaveLength(1);
    expect(frame().querySelector('#chat-menu')).toBeNull();
    // The whole menu, its toggle saying it hides it.
    expect(menu.querySelector('[data-action="chatMenu.toggle"]')?.getAttribute('aria-label')).toBe(
      'Hide chat menu',
    );
    // Still the shell's: its New chat starts one.
    await act(async () => menu.querySelector<HTMLElement>('[data-action="chat.new"]')!.click());
    expect(nav.push).toHaveBeenCalledWith('/dashboard/chat');
    // Shown, Chat's header has no strip.
    expect(strip()).toBeNull();
  });

  it("shows the strip, not nothing, while the sidebar's place for the menu isn't there", async () => {
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    expect(useChatRailStore.getState().open).toBe(true);
    expect(host.querySelector('#chat-menu')).toBeNull();
    expect(strip()).not.toBeNull();
  });

  it('draws no menu while hidden, and shows the strip in its place', async () => {
    await render(shell(false));
    expect(useChatRailStore.getState().open).toBe(false);
    expect(slot().childElementCount).toBe(0);
    expect(host.querySelector('#chat-menu')).toBeNull();
    expect(strip()).not.toBeNull();
    // The strip as before the short menu: its Inbox, and no More.
    expect(strip()!.querySelector('[data-action="chatMenu.openInbox"]')).not.toBeNull();
    expect(action('chatMenu.toggleMore')).toHaveLength(0);
  });

  it("follows the sidebar's collapse and expand: one switch", async () => {
    await render(shell());
    await act(async () => useChatRailStore.getState().setOpen(false));
    expect(host.querySelector('#chat-menu')).toBeNull();
    expect(strip()).not.toBeNull();
    await act(async () => useChatRailStore.getState().setOpen(true));
    expect(slot().querySelector('#chat-menu')).not.toBeNull();
    expect(strip()).toBeNull();
    // The sidebar saves its own change; the shell saves nothing.
    expect(saveChatMenuOpen).not.toHaveBeenCalled();
  });

  it("moves the focus with the toggle: to the strip's once hidden, to the menu's once shown", async () => {
    await render(shell());
    const menuToggle = () =>
      slot().querySelector<HTMLElement>('#chat-menu [data-action="chatMenu.toggle"]');
    await act(async () => menuToggle()!.click());
    expect(useChatRailStore.getState().open).toBe(false);
    expect(saveChatMenuOpen).toHaveBeenCalledWith(false);
    const stripToggle = strip()!.querySelector<HTMLElement>('[data-action="chatMenu.toggle"]')!;
    expect(document.activeElement).toBe(stripToggle);

    await act(async () => stripToggle.click());
    expect(useChatRailStore.getState().open).toBe(true);
    expect(saveChatMenuOpen).toHaveBeenLastCalledWith(true);
    expect(document.activeElement).toBe(menuToggle());
  });

  it('opens the search palette from the menu in the sidebar, under its Search chats, with no strip', async () => {
    await render(shell());
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    });
    expect(document.body.querySelector('[data-action="search.input"]')).not.toBeNull();
    // No strip, so no Search button: the palette opens at the menu, in the sidebar, under
    // its Search chats field, or under its New chat while the chats aren't read (as here).
    expect(host.querySelector('[data-action="search.open"]')).toBeNull();
    const anchor =
      document.getElementById('chat-menu-search') ??
      document.querySelector('#chat-menu [data-action="chat.new"]');
    expect(anchor?.closest('[data-slot="sidebar-chat-menu"]')).toBe(slot());
  });

  it('scrolls the page in a positioned area, so screen-reader text in a long chat never stretches the page', async () => {
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    const area = host.querySelector('[data-slot="chat-scroll"]')!;
    // Absolute children (sr-only) take it as their containing block, clipped by its scroll.
    expect(area.className).toContain('relative');
    expect(area.className).toContain('overflow-y-auto');
    expect(area.textContent).toBe('page');
  });

  it('hides the menu with Ctrl+\\, keeps the choice and shows the strip; again shows it', async () => {
    await render(shell());
    expect(strip()).toBeNull();
    expect(slot().querySelector('#chat-menu')).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', ctrlKey: true }));
    });
    expect(saveChatMenuOpen).toHaveBeenCalledWith(false);
    // The one switch the sidebar reads too: it goes to its icon rail.
    expect(useChatRailStore.getState().open).toBe(false);
    expect(host.querySelector('#chat-menu')).toBeNull();
    const bar = strip()!;
    expect(bar.querySelector('[data-action="chatMenu.toggle"]')?.getAttribute('aria-label')).toBe(
      'Show chat menu',
    );
    expect(bar.querySelector('[data-action="chat.new"]')).not.toBeNull();
    expect(bar.querySelector('[data-action="search.open"]')?.textContent).toBe('SearchCtrl K');
    expect(bar.querySelector('[data-action="runs.toggleTray"]')).not.toBeNull();
    expect(bar.querySelector('[data-action="chatMenu.openInbox"]')).not.toBeNull();
    await act(async () =>
      (bar.querySelector('[data-action="chatMenu.toggle"]') as HTMLElement).click(),
    );
    expect(saveChatMenuOpen).toHaveBeenLastCalledWith(true);
    expect(useChatRailStore.getState().open).toBe(true);
    expect(strip()).toBeNull();
    expect(slot().querySelector('#chat-menu')).not.toBeNull();
  });

  it('starts a new chat with Ctrl+Shift+O, and leaves Ctrl+B to the composer', async () => {
    await render(<ChatShell menuOpen={false}>{<p>page</p>}</ChatShell>);
    const bold = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(bold);
    });
    expect(bold.defaultPrevented).toBe(false);
    const newChat = new KeyboardEvent('keydown', {
      key: 'O',
      ctrlKey: true,
      shiftKey: true,
      cancelable: true,
    });
    await act(async () => {
      window.dispatchEvent(newChat);
    });
    expect(newChat.defaultPrevented).toBe(true);
    expect(nav.push).toHaveBeenCalledWith('/dashboard/chat');
  });

  it("below 768px (the sidebar's breakpoint) opens a drawer and leaves the saved choice alone", async () => {
    // From 768px the sidebar shows, and the menu in it.
    windowWidth = 768;
    await render(shell());
    expect(slot().querySelector('#chat-menu')).not.toBeNull();
    expect(strip()).toBeNull();

    act(() => root.unmount());
    root = createRoot(host);
    windowWidth = 767;
    await render(shell());
    // No sidebar there: the strip, and the menu in a drawer.
    expect(host.querySelector('#chat-menu')).toBeNull();
    expect(strip()).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', metaKey: true }));
    });
    expect(saveChatMenuOpen).not.toHaveBeenCalled();
    expect(useChatRailStore.getState().open).toBe(true);
    const drawer = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(drawer.textContent).toContain('New chat');
    expect(slot().childElementCount).toBe(0);
  });

  it('opens the search palette with Ctrl K, with New chat and the Chat pages, and closes it again', async () => {
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    const press = async () => {
      const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
      await act(async () => {
        window.dispatchEvent(event);
      });
      return event;
    };
    expect((await press()).defaultPrevented).toBe(true);
    const palette = document.body.querySelector('[data-action="search.input"]');
    expect(palette).not.toBeNull();
    const popup = palette!.closest('[data-slot="popover-content"]')!;
    expect(popup.querySelector('[data-action="chat.new"]')).not.toBeNull();
    expect(popup.querySelector('[data-action="search.openPage"]')?.textContent).toContain(
      'All chats',
    );
    expect(
      [...popup.querySelectorAll('[data-action="search.openPage"]')].map((b) => b.textContent),
    ).toEqual(['☰All chats', '✦Agents', '⏲Scheduled', '▤Files', '⇄Connections', '⚙Settings']);
    await act(async () =>
      (popup.querySelector('[data-action="search.openPage"]') as HTMLElement).click(),
    );
    expect(nav.push).toHaveBeenCalledWith('/dashboard/chat/all');
    await press();
    expect(document.body.querySelector('[data-action="search.input"]')).not.toBeNull();
    await press();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(document.body.querySelector('[data-action="search.input"]')).toBeNull();
  });

  it('shows nothing beside Settings, whatever the AI usage: only its name and ▾', async () => {
    for (const [percent, trial] of [
      [18, false],
      [85, false],
      [85, true],
      [100, true],
    ] as const) {
      act(() => root.unmount());
      root = createRoot(host);
      usage.percentUsed = percent;
      usage.trial = trial;
      await render(menu([]));
      const settings = action('chatMenu.toggleSettings')[0];
      expect(settings.textContent).toBe('Settings▾');
      // No meter: no bar, no percent, no trial words.
      expect(settings.querySelector('i')).toBeNull();
      expect(settings.querySelector('[title]')).toBeNull();
    }
  });

  it('gives a Chat page Back to Chat and the breadcrumb, back to the last conversation', async () => {
    nav.pathname = '/dashboard/chat/all';
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    const back = action('nav.backToChat')[0];
    expect(back.textContent).toBe('← Back to Chat');
    expect(back.getAttribute('href')).toBe('/dashboard/chat');
    expect(back.getAttribute('title')).toBe('Back to Chat Home');
    expect(action('nav.breadcrumb')[0].getAttribute('href')).toBe('/dashboard/chat');
    expect(host.querySelector('header nav')?.textContent).toBe('Chat›All chats');

    // A conversation opened in this tab is where Back to Chat goes.
    const id = 'cccccccc-0000-4000-8000-000000000001';
    nav.pathname = `/dashboard/chat/${id}`;
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    expect(action('nav.backToChat')).toHaveLength(0);
    nav.pathname = '/dashboard/chat/inbox';
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    expect(action('nav.backToChat')[0].getAttribute('href')).toBe(`/dashboard/chat/${id}`);
    expect(action('nav.backToChat')[0].getAttribute('title')).toBe(
      'Back to your last conversation',
    );
    expect(host.querySelector('header nav')?.textContent).toBe('Chat›Inbox');

    // Settings sits right under Home: its name, no way back needed.
    nav.pathname = '/dashboard/chat/settings';
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    expect(action('nav.backToChat')).toHaveLength(0);
    expect(host.querySelector('header h1')?.textContent).toBe('Settings');
  });

  it('leads to Agents out of Chat, and drops its New once Agents was opened', async () => {
    // A browser's storage, where the pill's "seen" is kept.
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
      clear: () => kept.clear(),
    });
    nav.pathname = '/dashboard/chat/inbox';
    await render(shell());
    const item = () =>
      host.querySelector<HTMLAnchorElement>('#chat-menu [data-action="chatMenu.openAgents"]')!;
    expect(item().getAttribute('href')).toBe('/dashboard/agents');
    expect(item().getAttribute('aria-current')).toBeNull();
    expect(item().textContent).toBe('AgentsNew');
    // Its pages have no Chat header: the shell names none of them.
    expect(host.querySelector('header nav')?.textContent).toBe('Chat›Inbox');

    // Agent Center opened, however it was reached (its pages mark it seen).
    act(() => root.unmount());
    root = createRoot(host);
    await render(<AgentsSeen />);
    act(() => root.unmount());
    root = createRoot(host);
    nav.pathname = '/dashboard/chat/all';
    await render(shell());
    expect(item().textContent).toBe('Agents');
    vi.unstubAllGlobals();
  });

  it("names the Inbox and a daily suggestion's page in the breadcrumb, which fills the page (CHAT-26)", async () => {
    function Named() {
      useChatCrumb('Daily suggestion · Oct 29');
      return <p>suggestion</p>;
    }
    nav.pathname = '/dashboard/chat/inbox/55555555-5555-4555-8555-555555555555';
    await render(
      <ChatShell menuOpen>
        <Named />
      </ChatShell>,
    );
    expect(host.querySelector('header nav')?.textContent).toBe(
      'Chat›Inbox›Daily suggestion · Oct 29',
    );
    // Its Inbox goes back to the Daily suggestions.
    expect(action('nav.breadcrumb')[1].getAttribute('href')).toBe(
      '/dashboard/chat/inbox?tab=suggestions',
    );
    // A chat to be: no page padding around it.
    expect(host.querySelector('.chat-scroll')?.className).not.toContain('p-6');
  });

  it('leads a chat opened as a full page back to the app page it came from (CHAT-22)', async () => {
    const id = 'cccccccc-0000-4000-8000-000000000002';
    nav.pathname = `/dashboard/chat/${id}`;
    search.value = `from=${encodeURIComponent('/dashboard/mentions?platform=chatgpt-web')}`;
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    const back = action('nav.backToPage')[0];
    expect(back.textContent).toBe('↙ Back to Mentions');
    expect(back.getAttribute('href')).toBe('/dashboard/mentions?platform=chatgpt-web');

    // Never anywhere else.
    search.value = `from=${encodeURIComponent('https://example.com/dashboard/x')}`;
    await render(<ChatShell menuOpen>{<p>page</p>}</ChatShell>);
    expect(action('nav.backToPage')).toHaveLength(0);
    search.value = '';
  });

  it('closes only the palette with Esc, and never navigates', async () => {
    await render(shell());
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    });
    const input = document.body.querySelector<HTMLInputElement>('[data-action="search.input"]')!;
    expect(input).not.toBeNull();
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(document.body.querySelector('[data-action="search.input"]')).toBeNull();
    // The menu stays as it was, and nothing went back.
    expect(slot().querySelector('#chat-menu')).not.toBeNull();
    expect(useChatRailStore.getState().open).toBe(true);
    expect(nav.push).not.toHaveBeenCalled();
    expect(saveChatMenuOpen).not.toHaveBeenCalled();
  });

  it("sets the menu in the app sidebar to the person's saved choice (menu_open)", async () => {
    useChatRailStore.setState({ open: false });
    await render(shell(true));
    expect(useChatRailStore.getState().open).toBe(true);
    await render(shell(false));
    expect(useChatRailStore.getState().open).toBe(false);
    expect(host.querySelector('#chat-menu')).toBeNull();
    // Setting it from the server saves nothing.
    expect(saveChatMenuOpen).not.toHaveBeenCalled();
  });
});
