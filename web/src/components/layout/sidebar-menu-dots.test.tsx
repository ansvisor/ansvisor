import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { DotArea, MenuState } from '@/lib/menu-dots';

// Background reads run at once here; in the browser they wait for idle (lib/when-idle).
vi.mock('@/lib/when-idle', () => ({
  whenIdle: (run: () => void) => {
    run();
    return () => {};
  },
}));

/**
 * The menu's dots, on the real menus: green "New results" and yellow "Needs
 * you" on each item, its own or the strongest of its pages', and on the icon
 * when collapsed; never colour alone, no words beside them and no counts.
 * One read per brand, again only once it is 5 minutes old. Yellow for admins
 * and managers only, and none off the menu.
 */

// Settings' dots, for the sidebar's Settings menu: a server read, none here.
vi.mock('@/lib/actions/settings-state', () => ({ getSettingsState: async () => null }));
vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span data-image={alt} />,
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
const nav = vi.hoisted(() => ({ pathname: '/dashboard/action-center/today' }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/actions/prompt', () => ({ getTrackedPromptCount: vi.fn(async () => 12) }));
const menu = vi.hoisted(() => ({ state: null as MenuState | null }));
const getMenuState = vi.hoisted(() => vi.fn(async () => menu.state));
vi.mock('@/lib/actions/menu-state', () => ({ getMenuState }));
const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics', () => ({ track }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: () => true, requiredPlanFor: () => 'Growth', isCloud: false }),
}));
vi.mock('@/hooks/use-agent-key-status', () => ({ useAgentKeyStatus: () => 'configured' }));
vi.mock('@/lib/actions/chat-prefs', () => ({
  saveChatMenuOpen: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/components/layout/brand-switcher', () => ({ BrandSwitcher: () => null }));
vi.mock('@/components/layout/user-profile-nav-item', () => ({ UserProfileNavItem: () => null }));
vi.mock('@/components/layout/theme-toggle', () => ({ ThemeToggle: () => null }));

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

const { Sidebar } = await import('./sidebar');
const { MobileNav } = await import('./mobile-nav');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');
const { ChatAgenticProvider } = await import('@/components/providers/chat-agentic-provider');
const { RoleProvider } = await import('@/components/providers/role-provider');
const { DemoBrandContext } = await import('@/components/providers/demo-brand-provider');
const { useSidebarStore } = await import('@/stores/use-sidebar-store');
const { useBrandStore } = await import('@/stores/use-brand-store');
const { useMenuStateStore } = await import('@/stores/use-menu-state-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BRAND = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BEFORE = '2026-11-10T18:00:00.000Z';

/** After a night: everything new since yesterday's visits, AI traffic not connected. */
function afterNight(): MenuState {
  return {
    nightlyRunAt: '2026-11-11T03:10:00.000Z',
    newSuggestionAt: '2026-11-11T03:20:00.000Z',
    newActionAt: '2026-11-11T04:00:00.000Z',
    newOpportunityAt: '2026-11-11T04:30:00.000Z',
    traffic: { connectedAt: null },
    navSeen: {
      insights: BEFORE,
      mentions: BEFORE,
      citations: BEFORE,
      'prompts/tracked': BEFORE,
      'prompts/suggestions': BEFORE,
      'action-center/actions': BEFORE,
      content: BEFORE,
    },
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  useSidebarStore.setState({ isCollapsed: false });
  useBrandStore.setState({ activeBrandId: BRAND });
  useMenuStateStore.setState({ read: null, pending: null, opened: {}, shown: {} });
  stored.clear();
  nav.pathname = '/dashboard/action-center/today';
  menu.state = afterNight();
  getMenuState.mockClear();
  track.mockClear();
  container = document.createElement('div');
  // A click on a link goes nowhere here.
  container.addEventListener('click', (e) => e.preventDefault());
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

interface Setup {
  role?: 'admin' | 'manager' | 'analyst';
  hidden?: string[];
  demo?: boolean;
  mobile?: boolean;
}

async function render({ role = 'manager', hidden = [], demo = false, mobile = false }: Setup = {}) {
  const demoState = { isDemo: demo, demoBrand: null, offer: 'first_month', neverSubscribed: false };
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <DemoBrandContext.Provider value={demoState as never}>
            <ChatAgenticProvider enabled>
              <MenuAccessProvider hidden={hidden} canManageMenus={false}>
                {mobile ? <MobileNav /> : <Sidebar />}
              </MenuAccessProvider>
            </ChatAgenticProvider>
          </DemoBrandContext.Provider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
  // The read lands.
  await act(async () => {});
}

const link = (href: string) => container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
const dotIn = (el: Element | null) =>
  el?.querySelector<HTMLElement>('[data-menu-dot]')?.dataset.menuDot ?? null;
/** Every entry with a dot, as its route and colour. */
const dotted = (scope: ParentNode = container) =>
  Object.fromEntries(
    [...scope.querySelectorAll<HTMLElement>('[data-menu-dot]')].map((dot) => [
      dot.closest('a')?.getAttribute('href') ??
        dot.closest<HTMLElement>('[data-nav-group]')?.dataset.navGroup,
      dot.dataset.menuDot,
    ]),
  );
/** After the night, these pages opened since: their dots are out. */
function seenSince(...areas: string[]): MenuState {
  const night = afterNight();
  const later = '2026-11-11T05:00:00.000Z';
  return {
    ...night,
    navSeen: { ...night.navSeen, ...Object.fromEntries(areas.map((area) => [area, later])) },
  };
}
/** A fresh mount, the store's read dropped: the next render reads again. */
function remount() {
  act(() => root.unmount());
  useMenuStateStore.setState({ read: null, pending: null });
  root = createRoot(container);
}

describe('the dots after a nightly run', () => {
  it('reads the brand’s state once, for the areas on the menu', async () => {
    await render();
    expect(getMenuState).toHaveBeenCalledTimes(1);
    expect(getMenuState).toHaveBeenCalledWith(BRAND, {
      areas: [
        'insights',
        'mentions',
        'citations',
        'prompts/tracked',
        'prompts/suggestions',
        'traffic',
        'action-center/actions',
        'content',
        'content/editor',
        'content/library',
        'agents',
        'audit',
      ],
      waiting: true,
      red: true,
    });
  });

  it('shows green on what has new results and yellow on what needs you, on the items', async () => {
    // Off every area, so each is closed and carries its pages' dot.
    nav.pathname = '/dashboard/reports';
    await render();
    expect(dotted()).toEqual({
      // Prompt Suggestions' yellow over Tracked Prompts' green.
      '/dashboard/prompts': 'yellow',
      '/dashboard/insights': 'green',
      '/dashboard/traffic': 'yellow',
      '/dashboard/action-center': 'yellow',
      '/dashboard/content': 'yellow',
    });
  });

  it('moves an open area’s dot to its pages under it', async () => {
    await render();
    // The Action Center, shown, is open: its pages carry the dots.
    expect(dotIn(link('/dashboard/action-center'))).toBeNull();
    const pages = container.querySelector('[data-nav-pages="/dashboard/action-center"]')!;
    expect(Object.values(dotted(pages))).toContain('yellow');
  });

  it('turns Prompts yellow while prompts wait (plan full) (PR 16)', async () => {
    // Suggestions seen: Tracked Prompts' green alone lights Prompts.
    menu.state = seenSince('prompts/suggestions');
    await render();
    expect(dotIn(link('/dashboard/prompts'))).toBe('green');
    remount();
    menu.state = { ...seenSince('prompts/suggestions'), waitingPrompts: 2 };
    await render();
    expect(dotIn(link('/dashboard/prompts'))).toBe('yellow');
    expect(
      link('/dashboard/prompts')!.querySelector('[data-menu-dot]')!.getAttribute('title'),
    ).toBe('Needs you');
  });

  it('says each in words on hover and to screen readers, never colour alone', async () => {
    await render();
    const green = link('/dashboard/insights')!.querySelector('[data-menu-dot]')!;
    expect(green.getAttribute('role')).toBe('img');
    expect(green.getAttribute('aria-label')).toBe('New results');
    expect(green.getAttribute('title')).toBe('New results');
    const yellow = link('/dashboard/prompts')!.querySelector('[data-menu-dot]')!;
    expect(yellow.getAttribute('aria-label')).toBe('Needs you');
    expect(yellow.getAttribute('title')).toBe('Needs you');
  });

  it('shows dots alone: no words beside Visibility, no count, none on a group’s title', async () => {
    nav.pathname = '/dashboard/reports';
    await render();
    expect(link('/dashboard/insights')!.textContent).toBe('Visibility');
    expect(dotIn(link('/dashboard/insights'))).toBe('green');
    // Owner's feedback (14 Nov): its dots say what is new or waiting, not a number.
    expect(link('/dashboard/action-center')!.textContent).toBe('Action Center');
    expect(dotIn(link('/dashboard/action-center'))).toBe('yellow');
    expect(container.querySelector('[data-nav-group] [data-menu-dot]')).toBeNull();
  });

  it('gives an item the strongest dot of its pages, yellow over green, beside its name', async () => {
    await render();
    const prompts = () => link('/dashboard/prompts')!.querySelector<HTMLElement>('[data-menu-dot]');
    expect(prompts()?.dataset.menuDot).toBe('yellow');
    // Beside the name, not on the icon (that is for icons alone).
    expect(prompts()?.className).not.toContain('absolute');
    // Suggestions opened: Tracked Prompts' green is left.
    await act(async () =>
      useMenuStateStore
        .getState()
        .markOpened(BRAND, 'prompts/suggestions', new Date().toISOString()),
    );
    expect(prompts()?.dataset.menuDot).toBe('green');
    await act(async () =>
      useMenuStateStore.getState().markOpened(BRAND, 'prompts/tracked', new Date().toISOString()),
    );
    expect(prompts()).toBeNull();
  });

  it('draws red with a "!" and grey pulsing, each saying why, on the entry and the icon', async () => {
    menu.state = {
      ...afterNight(),
      broken: { audit: 'aiBotsBlocked' },
      working: { 'content/editor': 'writing' },
    };
    await render();
    const red = link('/dashboard/audit')!.querySelector<HTMLElement>('[data-menu-dot]')!;
    expect(red.dataset.menuDot).toBe('red');
    expect(red.getAttribute('role')).toBe('img');
    expect(red.getAttribute('aria-label')).toBe('Needs attention: your site blocks AI crawlers');
    expect(red.getAttribute('title')).toBe('Needs attention: your site blocks AI crawlers');
    expect(red.textContent).toBe('!');
    act(() => root.unmount());
    root = createRoot(container);
    // A member sees no red, and grey on Content's icon, nothing stronger there.
    await render({ role: 'analyst' });
    expect(dotIn(link('/dashboard/audit'))).toBeNull();
    const grey = container.querySelector<HTMLElement>('[data-menu-dot="grey"]')!;
    expect(grey.getAttribute('aria-label')).toBe(
      'Working on it: the Content Agent is writing a page',
    );
    expect(grey.className).toContain('motion-reduce:animate-none');
    act(() => root.unmount());
    root = createRoot(container);
    useSidebarStore.setState({ isCollapsed: true });
    await render();
    expect(link('/dashboard/audit')?.getAttribute('aria-label')).toBe('Audit, Needs attention');
  });

  it('draws tracking under way as a grey ring, "Sent · waiting for answers", apart from other work', async () => {
    menu.state = {
      ...seenSince('insights', 'mentions', 'citations', 'prompts/tracked'),
      working: { insights: 'trackingRunning', 'content/editor': 'writing' },
    };
    await render({ role: 'analyst' });
    const waiting = container.querySelector<HTMLElement>('[data-dot-waiting]')!;
    expect(waiting.dataset.menuDot).toBe('grey');
    expect(waiting.getAttribute('aria-label')).toBe('Sent · waiting for answers');
    expect(waiting.getAttribute('title')).toBe('Sent · waiting for answers');
    // A ring, not grey's filled dot, and still for less motion.
    expect(waiting.className).toContain('border-2');
    expect(waiting.className).not.toContain('bg-neutral-500');
    expect(waiting.className).toContain('motion-reduce:animate-none');
    // Grey's other work keeps its dot and words.
    const working = [
      ...container.querySelectorAll<HTMLElement>('[data-menu-dot="grey"]:not([data-dot-waiting])'),
    ];
    expect(working.map((dot) => dot.getAttribute('aria-label'))).toContain(
      'Working on it: the Content Agent is writing a page',
    );
  });

  it('puts them on the icons when collapsed, the item named with its dot', async () => {
    useSidebarStore.setState({ isCollapsed: true });
    await render();
    const visibility = link('/dashboard/insights')!;
    expect(visibility.getAttribute('aria-label')).toBe('Visibility, New results');
    expect(visibility.querySelector('[title="Visibility, New results"]')).not.toBeNull();
    expect(dotIn(visibility)).toBe('green');
    expect(link('/dashboard/action-center')?.getAttribute('aria-label')).toBe(
      'Action Center, Needs you',
    );
    expect(link('/dashboard/traffic')?.getAttribute('aria-label')).toBe(
      'AI Traffic & Revenue, Needs you',
    );
    // An icon without a dot is named plainly (UX audit CH-01).
    expect(link('/dashboard/audit')?.getAttribute('aria-label')).toBe('Audit');
  });

  it('clears a dot at once when its pages are opened here', async () => {
    await render();
    const opened = (area: DotArea) =>
      act(async () =>
        useMenuStateStore.getState().markOpened(BRAND, area, new Date().toISOString()),
      );
    await opened('mentions');
    // Overview and Citations still have new results.
    expect(dotIn(link('/dashboard/insights'))).toBe('green');
    await opened('insights');
    await opened('citations');
    expect(dotIn(link('/dashboard/insights'))).toBeNull();
  });

  it('reads again on a page change only once the read is 5 minutes old, or on a brand switch', async () => {
    await render();
    nav.pathname = '/dashboard/mentions';
    await render();
    expect(getMenuState).toHaveBeenCalledTimes(1);
    const read = useMenuStateStore.getState().read!;
    await act(async () =>
      useMenuStateStore.setState({ read: { ...read, at: Date.now() - 6 * 60_000 } }),
    );
    nav.pathname = '/dashboard/citations';
    await render();
    expect(getMenuState).toHaveBeenCalledTimes(2);
    const other = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await act(async () => useBrandStore.setState({ activeBrandId: other }));
    await act(async () => {});
    expect(getMenuState).toHaveBeenLastCalledWith(other, expect.anything());
  });

  it('tracks a dot shown once per area, and a click on one', async () => {
    await render();
    await render();
    const shown = track.mock.calls.filter(([event]) => event === 'menu_dot_shown');
    expect(shown).toHaveLength(8);
    expect(shown).toContainEqual([
      'menu_dot_shown',
      { area: 'mentions', colour: 'green', collapsed: false },
    ]);
    // Visibility's dot is its first page's with new results: Overview's.
    await act(async () => link('/dashboard/insights')!.click());
    expect(track).toHaveBeenCalledWith('menu_dot_clicked', {
      area: 'insights',
      colour: 'green',
      collapsed: false,
    });
  });
});

describe('who sees which dot', () => {
  it('shows a member the green ones alone, and reads nothing only yellow would use', async () => {
    await render({ role: 'analyst' });
    expect(dotted()).toEqual({
      '/dashboard/prompts': 'green',
      '/dashboard/insights': 'green',
    });
    expect(getMenuState).toHaveBeenCalledWith(BRAND, {
      // No Library: it is only ever red, and red is for admins and managers.
      areas: [
        'insights',
        'mentions',
        'citations',
        'prompts/tracked',
        'traffic',
        'content/editor',
        'agents',
        'audit',
      ],
      waiting: false,
      red: false,
    });
  });

  it('shows the demo brand the green ones alone', async () => {
    await render({ demo: true });
    expect(Object.values(dotted())).toEqual(['green', 'green']);
  });

  it('shows no dot for a section off the person’s menu, on itself or its item', async () => {
    // Mentions' green would be Visibility's only dot, Content's yellow Content's.
    menu.state = seenSince('insights', 'citations', 'action-center/actions');
    await render();
    expect(dotIn(link('/dashboard/insights'))).toBe('green');
    remount();
    await render({ hidden: ['mentions', 'content'] });
    expect(link('/dashboard/content')).toBeNull();
    expect(dotIn(link('/dashboard/insights'))).toBeNull();
    expect(dotIn(link('/dashboard/action-center'))).toBeNull();
  });
});

describe('the mobile menu', () => {
  it('shows the same dots on its entries, "New results" by Visibility, and no count', async () => {
    await render({ mobile: true });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Toggle navigation menu"]')!
        .click(),
    );
    const sheet = document.body;
    expect(dotted(sheet)).toEqual({
      '/dashboard/action-center/actions': 'yellow',
      '/dashboard/prompts/tracked': 'green',
      '/dashboard/prompts/suggestions': 'yellow',
      '/dashboard/insights': 'green',
      '/dashboard/mentions': 'green',
      '/dashboard/citations': 'green',
      '/dashboard/traffic': 'yellow',
      '/dashboard/content': 'yellow',
    });
    expect(sheet.querySelector('a[href="/dashboard/insights"]')?.textContent).toContain(
      'New results',
    );
    expect(sheet.querySelector('a[href="/dashboard/action-center"]')?.textContent).toBe(
      'Action Center',
    );
  });
});
