import { act } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

// Settings' dots, for the sidebar's Settings menu: a server read, none here.
vi.mock('@/lib/actions/settings-state', () => ({ getSettingsState: async () => null }));
vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span data-image={alt} />,
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
const nav = vi.hoisted(() => ({ pathname: '/dashboard/action-center' }));
const prefetch = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), prefetch }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const getTrackedPromptCount = vi.hoisted(() => vi.fn(async () => 0));
vi.mock('@/lib/actions/prompt', () => ({ getTrackedPromptCount }));
// Every feature, self-hosted, unless a test narrows the plan on the cloud.
const gate = vi.hoisted(() => ({ isCloud: false, features: null as string[] | null }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({
    canUse: (feature: string) => gate.features === null || gate.features.includes(feature),
    requiredPlanFor: () => null,
    isCloud: gate.isCloud,
  }),
}));
// The org's provider key for Chat: there, unless a test says otherwise.
const agentKey = vi.hoisted(() => ({ status: 'configured' as 'configured' | 'missing' }));
const useAgentKeyStatus = vi.hoisted(() =>
  vi.fn((probe: boolean) => (probe ? agentKey.status : 'configured')),
);
vi.mock('@/hooks/use-agent-key-status', () => ({ useAgentKeyStatus }));
const saveChatMenuOpen = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('@/lib/actions/chat-prefs', () => ({ saveChatMenuOpen }));
// The brand menu's open/close, as the switcher reports it to the sidebar.
const brand = vi.hoisted(() => ({ onOpenChange: null as null | ((open: boolean) => void) }));
vi.mock('@/components/layout/brand-switcher', () => ({
  BrandSwitcher: (props: { onOpenChange?: (open: boolean) => void }) => {
    brand.onOpenChange = props.onOpenChange ?? null;
    return null;
  },
}));
// The account menu's open/close, as the name at the bottom reports it.
const account = vi.hoisted(() => ({ onOpenChange: null as null | ((open: boolean) => void) }));
vi.mock('@/components/layout/user-profile-nav-item', () => ({
  UserProfileNavItem: (props: { onOpenChange?: (open: boolean) => void }) => {
    account.onOpenChange = props.onOpenChange ?? null;
    return null;
  },
}));
// The theme button is the real one: the bottom row draws it with two words on hover.
// A menu of its own, so the test pins how the sidebar shows a badge, not
// which items the product marks new today.
vi.mock('@/config/dashboard', () => {
  const Icon = () => <svg />;
  const config = {
    dashboardNav: [
      {
        items: [
          { title: 'Chat', href: '/dashboard/agent', icon: Icon, requiredFeature: 'ai_agent' },
          {
            title: 'Agent Center',
            href: '/dashboard/agents',
            icon: Icon,
            requiredFeature: 'ai_agent',
            requiresChatAgentic: true,
          },
        ],
      },
      {
        title: 'Execution',
        items: [
          { title: 'Action Center', href: '/dashboard/action-center', icon: Icon, badge: 'New' },
          {
            title: 'Content',
            href: '/dashboard/content',
            icon: Icon,
            badge: 'New',
            children: [
              { title: 'Opportunities', href: '/dashboard/content' },
              { title: 'Plan', href: '/dashboard/content/plan' },
            ],
          },
        ],
      },
      {
        title: 'Analytics',
        items: [
          {
            title: 'Prompts',
            href: '/dashboard/prompts',
            icon: Icon,
            children: [{ title: 'Tracked Prompts', href: '/dashboard/prompts/tracked' }],
          },
          { title: 'Mentions', href: '/dashboard/mentions', icon: Icon },
          {
            title: 'Ads',
            href: '/dashboard/ads',
            icon: Icon,
            requiresAds: true,
            newPill: true,
          },
        ],
      },
    ],
  };
  // The simplified menu (SIMPLE_NAV) has tests of its own, on the real menus.
  return { ...config, simpleDashboardNav: [], navFor: () => config.dashboardNav };
});

// The sidebar's store keeps its state in localStorage, which this jsdom lacks.
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

// Menu access's preview, beside the sidebar it previews: no settings to read.
vi.mock('@/lib/actions/menu-access', () => ({}));

const { Sidebar } = await import('./sidebar');
const { MenuPreview } = await import('@/components/settings/menu-access-section');
const { menuSectionsFor } = await import('@/lib/menu-access');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');
const { useSidebarStore } = await import('@/stores/use-sidebar-store');
const { useChatRailStore } = await import('@/stores/use-chat-rail-store');
const { useConnectAiAppsStore } = await import('@/stores/use-connect-ai-apps-store');
const { ChatAgenticProvider } = await import('@/components/providers/chat-agentic-provider');
const { AdsProvider } = await import('@/components/providers/ads-provider');
const { useBrandStore } = await import('@/stores/use-brand-store');
const { DemoBrandContext } = await import('@/components/providers/demo-brand-provider');

/** The dashboard sidebar, expanded (it opens collapsed). */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  // jsdom has none: the sidebar scrolls the current item into view.
  Element.prototype.scrollIntoView = vi.fn();
  // Expanded: a collapsed sidebar shows icons alone.
  useSidebarStore.setState({ isCollapsed: false });
  useBrandStore.setState({ activeBrandId: null });
  useChatRailStore.setState({ open: false, slot: null });
  nav.pathname = '/dashboard/action-center';
  gate.isCloud = false;
  gate.features = null;
  agentKey.status = 'configured';
  useAgentKeyStatus.mockClear();
  saveChatMenuOpen.mockClear();
  getTrackedPromptCount.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Sidebar', () => {
  // The page moved 176 pixels aside on every load for a person who keeps the
  // menu open: the server drew the icon rail, and the browser opened it.
  it.each([
    [false, 'w-60'],
    [true, 'w-16'],
  ])('arrives at the width it keeps (collapsed: %s)', async (collapsed, width) => {
    const page = (
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <Sidebar initialCollapsed={collapsed} />
      </NextIntlClientProvider>
    );
    useSidebarStore.setState({ isCollapsed: collapsed });
    const host = document.createElement('div');
    host.innerHTML = renderToString(page);
    const place = () => host.querySelector('div[aria-hidden].shrink-0')!;
    expect(place().className).toContain(width);
    const drawn = place();
    let hydrated: Root;
    await act(async () => {
      hydrated = hydrateRoot(host, page);
    });
    // The same element, never redrawn at another width.
    expect(place()).toBe(drawn);
    expect(place().className).toContain(width);
    // Told to the server for the next page.
    expect(document.cookie).toContain(`ansvisor_menu=${collapsed ? 'closed' : 'open'}`);
    act(() => hydrated.unmount());
  });

  it('marks an item with pages new, as a plain item (#1603)', async () => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Sidebar />
        </NextIntlClientProvider>,
      );
    });
    const content = container.querySelector<HTMLElement>('a[href="/dashboard/content"]');
    expect(content?.dataset.navItem).toBe('link');
    expect(content!.querySelector('[data-slot="badge"]')?.textContent).toBe('New');
    // A plain item keeps its own.
    const actions = container.querySelector('a[href="/dashboard/action-center"]');
    expect(actions!.querySelector('[data-slot="badge"]')?.textContent).toBe('New');
  });

  it('leaves the viewer’s hidden sections off, and says where to change it', async () => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <MenuAccessProvider hidden={['content']} canManageMenus={false}>
            <Sidebar />
          </MenuAccessProvider>
        </NextIntlClientProvider>,
      );
    });
    expect(container.querySelector('a[href="/dashboard/content"]')).toBeNull();
    expect(container.querySelector('a[href="/dashboard/action-center"]')).not.toBeNull();
    expect(container.textContent).toContain('1 section off your menu. Change');
    expect(container.querySelector('a[href="/dashboard/settings/account"]')?.textContent).toBe(
      'Change',
    );
  });

  it('drops a group whose sections are all off the menu, title and all', async () => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <MenuAccessProvider hidden={['prompts', 'mentions']} canManageMenus={false}>
            <Sidebar />
          </MenuAccessProvider>
        </NextIntlClientProvider>,
      );
    });
    expect(container.textContent).toContain('Execution');
    expect(container.textContent).not.toContain('Analytics');
    expect(container.querySelector('a[href="/dashboard/mentions"]')).toBeNull();
  });

  it('reads a page ahead only when the pointer or the keyboard reaches its link (Content test 2026-11-19)', async () => {
    prefetch.mockClear();
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Sidebar />
        </NextIntlClientProvider>,
      );
    });
    // Not as the menu shows: none read ahead on its own.
    expect(prefetch).not.toHaveBeenCalled();
    const link = container.querySelector<HTMLAnchorElement>('a[href="/dashboard/mentions"]')!;
    await act(async () => {
      link.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(prefetch).toHaveBeenCalledWith('/dashboard/mentions');
    await act(async () => link.focus());
    expect(prefetch).toHaveBeenCalledTimes(2);
  });

  it('shows the whole menu without a menu to go by', async () => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Sidebar />
        </NextIntlClientProvider>,
      );
    });
    expect(container.querySelector('a[href="/dashboard/content"]')).not.toBeNull();
    expect(container.querySelector('a[href="/dashboard/mentions"]')).not.toBeNull();
    expect(container.textContent).not.toContain('off your menu');
  });

  // The menu has no submenus: an area's pages are the tabs on its own page
  // (SectionTabs, ActionCenterTabs, BrandVisibilityTabs, Prompts' tabs).
  describe('an item with pages', () => {
    const renderSidebar = () =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <Sidebar />
          </NextIntlClientProvider>,
        );
      });

    beforeEach(() => localStorage.removeItem('ansvisor.sidebar.openAreas'));

    const hrefs = (selector: string) =>
      [...container.querySelectorAll(selector)].map((a) => a.getAttribute('href'));
    const chevron = (label: string) =>
      container.querySelector<HTMLButtonElement>(`button[aria-label="Show or hide ${label}"]`)!;

    it('shows the pages of the area shown under it, each other area closed (owner, 2026-12-16)', async () => {
      nav.pathname = '/dashboard/content/plan';
      await renderSidebar();
      // Each item is one link still, to its first page.
      for (const href of ['/dashboard/content', '/dashboard/prompts']) {
        expect(
          container.querySelectorAll(`a[href="${href}"][data-nav-item="link"]`),
          href,
        ).toHaveLength(1);
      }
      expect(hrefs('[data-nav-pages="/dashboard/content"] a')).toEqual([
        '/dashboard/content',
        '/dashboard/content/plan',
      ]);
      expect(chevron('Content').getAttribute('aria-expanded')).toBe('true');
      // The page shown is its entry, not the area's link.
      expect(hrefs('[aria-current="page"]')).toEqual(['/dashboard/content/plan']);
      // Another area's pages wait behind its chevron.
      expect(container.querySelector('a[href="/dashboard/prompts/tracked"]')).toBeNull();
      expect(chevron('Prompts').getAttribute('aria-expanded')).toBe('false');
      // An item with no pages has no chevron.
      expect(container.querySelector('button[aria-label="Show or hide Reports"]')).toBeNull();
    });

    it('opens and closes an area with its chevron, and keeps the choice', async () => {
      nav.pathname = '/dashboard/content/plan';
      await renderSidebar();
      await act(async () => chevron('Prompts').click());
      expect(hrefs('[data-nav-pages="/dashboard/prompts"] a')).toEqual([
        '/dashboard/prompts/tracked',
      ]);
      await act(async () => chevron('Content').click());
      expect(container.querySelector('[data-nav-pages="/dashboard/content"]')).toBeNull();
      // Closed, the area's link is the page shown's.
      expect(hrefs('[aria-current="page"]')).toEqual(['/dashboard/content']);
      expect(JSON.parse(localStorage.getItem('ansvisor.sidebar.openAreas')!)).toEqual({
        '/dashboard/prompts': true,
        '/dashboard/content': false,
      });

      // Another visit: Prompts still open; Content, shown, opens again.
      act(() => root.unmount());
      root = createRoot(container);
      await renderSidebar();
      expect(container.querySelector('[data-nav-pages="/dashboard/prompts"]')).not.toBeNull();
      expect(container.querySelector('[data-nav-pages="/dashboard/content"]')).not.toBeNull();
    });

    it('shows no pages and no chevrons as icons alone', async () => {
      nav.pathname = '/dashboard/content/plan';
      useSidebarStore.setState({ isCollapsed: true });
      await renderSidebar();
      expect(container.querySelector('[data-nav-pages]')).toBeNull();
      expect(container.querySelector('aside [aria-expanded]')).toBeNull();
      expect(hrefs('[aria-current="page"]')).toEqual(['/dashboard/content']);
    });

    it('moves between the links with the up and down arrows alone', async () => {
      await renderSidebar();
      const press = (key: string) =>
        act(async () => {
          document.activeElement!.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
          );
        });
      const focused = () => document.activeElement?.getAttribute('href');
      container.querySelector<HTMLElement>('a[href="/dashboard/action-center"]')!.focus();
      await press('ArrowDown');
      expect(focused()).toBe('/dashboard/content');
      // Right and left open nothing, and leave the focus where it is.
      await press('ArrowRight');
      expect(focused()).toBe('/dashboard/content');
      await press('ArrowLeft');
      expect(focused()).toBe('/dashboard/content');
      await press('ArrowUp');
      expect(focused()).toBe('/dashboard/action-center');
    });
  });

  it('reads no tracked prompts’ count, with Prompts on the menu or off it', async () => {
    useBrandStore.setState({ activeBrandId: 'brand-1' });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <MenuAccessProvider hidden={['prompts']} canManageMenus={false}>
            <Sidebar />
          </MenuAccessProvider>
        </NextIntlClientProvider>,
      );
    });
    expect(getTrackedPromptCount).not.toHaveBeenCalled();

    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Sidebar />
        </NextIntlClientProvider>,
      );
    });
    expect(getTrackedPromptCount).not.toHaveBeenCalled();
  });

  // On Chat's screens (the new Chat on) Chat's own menu (New chat, Inbox, the
  // chats…) is the sidebar's, in place of the areas' list: shown, or the icon
  // rail, as the person left it on any device (chat_user_prefs.menu_open). The
  // Chat shell draws the menu in the place the sidebar keeps for it.
  describe("on Chat's screens", () => {
    const render = (chatOn = true) =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ChatAgenticProvider enabled={chatOn}>
              <Sidebar />
            </ChatAgenticProvider>
          </NextIntlClientProvider>,
        );
      });
    const aside = () => container.querySelector('aside')!;
    const slot = () =>
      container.querySelector<HTMLElement>('aside [data-slot="sidebar-chat-menu"]');
    const button = (label: string) =>
      container.querySelector<HTMLButtonElement>(`aside button[aria-label="${label}"]`);
    const areas = () => container.querySelectorAll('aside nav a[data-nav-item]');

    beforeEach(() => {
      nav.pathname = '/dashboard/chat/all';
    });

    it("keeps the menu's place, as wide as Chat's menu, in place of the areas' list while shown", async () => {
      useChatRailStore.setState({ open: true });
      await render();
      expect(slot()).not.toBeNull();
      // Where the Chat shell draws its menu.
      expect(useChatRailStore.getState().slot).toBe(slot());
      expect(areas()).toHaveLength(0);
      expect(container.querySelector('a[href="/dashboard/action-center"]')).toBeNull();
      expect(aside().className).toContain('w-64');
      // The page's room beside it is as wide.
      expect(aside().previousElementSibling!.className).toContain('w-64');
    });

    it('stays the icon rail while the brand menu is open, the menu hidden: no empty panel', async () => {
      await render();
      expect(aside().className).toContain('w-16');
      await act(async () => brand.onOpenChange!(true));
      expect(aside().className).toContain('w-16');
      expect(slot()).toBeNull();
      await act(async () => brand.onOpenChange!(false));
      expect(aside().className).toContain('w-16');
    });

    it('is the icon rail, with no list and no place for the menu, while the menu is hidden', async () => {
      // Pinned open elsewhere (beforeEach), the rail here.
      await render();
      expect(aside().className).toContain('w-16');
      expect(aside().previousElementSibling!.className).toContain('w-16');
      expect(slot()).toBeNull();
      expect(useChatRailStore.getState().slot).toBeNull();
      expect(areas()).toHaveLength(0);
      expect(container.querySelector('a[href="/dashboard/action-center"]')).toBeNull();

      // The menu's own toggle (or its shortcut) shows it: one switch.
      await act(async () => useChatRailStore.getState().setOpen(true));
      expect(slot()).not.toBeNull();
      expect(aside().className).toContain('w-64');
      expect(saveChatMenuOpen).not.toHaveBeenCalled();
    });

    it('hides the menu with the collapse button and shows it again, kept on the person (menu_open)', async () => {
      useChatRailStore.setState({ open: true });
      await render();
      await act(async () => button('Collapse sidebar')!.click());
      expect(saveChatMenuOpen).toHaveBeenCalledWith(false);
      expect(useChatRailStore.getState().open).toBe(false);
      expect(aside().className).toContain('w-16');
      expect(slot()).toBeNull();
      expect(useChatRailStore.getState().slot).toBeNull();
      // The pinned state elsewhere is untouched.
      expect(useSidebarStore.getState().isCollapsed).toBe(false);

      await act(async () => button('Keep sidebar open')!.click());
      expect(saveChatMenuOpen).toHaveBeenLastCalledWith(true);
      expect(saveChatMenuOpen).toHaveBeenCalledTimes(2);
      expect(useChatRailStore.getState().open).toBe(true);
      expect(useChatRailStore.getState().slot).toBe(slot());
      expect(aside().className).toContain('w-64');
      expect(useSidebarStore.getState().isCollapsed).toBe(false);
    });

    it('has no pin, and its logo goes home as everywhere', async () => {
      useChatRailStore.setState({ open: true });
      await render();
      expect(container.querySelector('aside button[aria-pressed]:not([data-action])')).toBeNull();
      expect(button('Let the sidebar hide')).toBeNull();
      expect(container.querySelector('[data-action="rail.toggle"]')).toBeNull();
      const logo = () => container.querySelector('aside [data-image]')!.closest('a')!;
      expect(logo().getAttribute('href')).toBe('/dashboard');
      await act(async () => useChatRailStore.getState().setOpen(false));
      expect(logo().getAttribute('href')).toBe('/dashboard');
    });

    it('is the usual sidebar there with the new Chat off', async () => {
      useChatRailStore.setState({ open: false });
      await render(false);
      expect(slot()).toBeNull();
      expect(useChatRailStore.getState().slot).toBeNull();
      // Pinned open, with the areas' list, Chat an item on it.
      expect(aside().className).toContain('w-60');
      expect(container.querySelector('a[href="/dashboard/action-center"]')).not.toBeNull();
      expect(container.querySelector('a[data-nav-item][href="/dashboard/agent"]')).not.toBeNull();
      expect(
        container.querySelector('aside button[aria-pressed]:not([data-action])'),
      ).not.toBeNull();
    });
  });
  describe('a collapsed sidebar opening over the page (UX audit CH-01)', () => {
    const render = async () =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ChatAgenticProvider enabled>
              <Sidebar />
            </ChatAgenticProvider>
          </NextIntlClientProvider>,
        );
      });
    const aside = () => container.querySelector('aside')!;
    const hover = (ms: number) =>
      act(async () => {
        aside().dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        vi.advanceTimersByTime(ms);
      });

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("never opens over the page on Chat's screens: the rail stays icons, Chat's menu hidden", async () => {
      nav.pathname = '/dashboard/chat/all';
      await render();
      await hover(1000);
      expect(aside().className).toContain('w-16');
      expect(container.querySelector('[data-slot="sidebar-chat-menu"]')).toBeNull();
    });

    it('elsewhere opens after the pointer rests on it, and closes on Escape or a click outside', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await render();
      // Its icons say their names.
      expect(
        container.querySelector('a[href="/dashboard/action-center"]')?.getAttribute('aria-label'),
      ).toBe('Action Center (New)');
      // Passing over it opens nothing.
      await hover(200);
      expect(aside().className).toContain('w-16');
      await act(async () => vi.advanceTimersByTime(150));
      expect(aside().className).toContain('w-60');

      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      expect(aside().className).toContain('w-16');

      await hover(400);
      expect(aside().className).toContain('w-60');
      await act(async () => {
        // jsdom has no PointerEvent; the listener reads only the target.
        document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      });
      expect(aside().className).toContain('w-16');
    });

    // The account menu (and the brand menu) is drawn outside the sidebar, so
    // moving into it left the sidebar and folded it back to icons under the
    // open menu (owner, 2026-12-21).
    it('stays open while the account menu is open, and closes after once the pointer is off it', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await render();
      const leave = () =>
        act(async () => {
          aside().dispatchEvent(
            new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
          );
        });
      // jsdom has no PointerEvent, and its sidebar has no size: (0, 0) is on it.
      const move = (x: number) =>
        act(async () => {
          document.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: x }));
        });

      await hover(400);
      expect(aside().className).toContain('w-60');
      await act(async () => account.onOpenChange!(true));
      // Into the menu, a click on its items, Escape for the menu: still open.
      await leave();
      await act(async () => {
        document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      expect(aside().className).toContain('w-60');

      // Closed with the pointer back on the sidebar: it stays open.
      await act(async () => account.onOpenChange!(false));
      await move(0);
      expect(aside().className).toContain('w-60');

      // Closed with the pointer off it: it folds back to icons.
      await act(async () => account.onOpenChange!(true));
      await leave();
      await act(async () => account.onOpenChange!(false));
      expect(aside().className).toContain('w-60');
      await move(500);
      expect(aside().className).toContain('w-16');
    });

    it('opens when Tab brings the focus in, not when a closing panel hands it back', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await render();
      const link = container.querySelector<HTMLElement>('a[href="/dashboard/action-center"]')!;
      // The action drawer closes on a click and gives its focus back.
      await act(async () => {
        document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        link.focus();
      });
      expect(aside().className).toContain('w-16');

      await act(async () => link.blur());
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        link.focus();
      });
      expect(aside().className).toContain('w-60');
    });

    it("stays open on Settings' pages, with nothing to collapse or pin, and folds again after", async () => {
      useSidebarStore.setState({ isCollapsed: true });
      nav.pathname = '/dashboard/settings/account';
      await render();
      expect(aside().className).toContain('w-60');
      expect(container.querySelector('button[aria-label="Collapse sidebar"]')).toBeNull();
      expect(useSidebarStore.getState().isCollapsed).toBe(true);

      nav.pathname = '/dashboard/action-center';
      await render();
      expect(aside().className).toContain('w-16');
    });
  });
  describe('Agent Center', () => {
    const render = (chatOn: boolean, hidden: string[] = []) =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <MenuAccessProvider hidden={hidden} canManageMenus={false}>
              <ChatAgenticProvider enabled={chatOn}>
                <Sidebar />
              </ChatAgenticProvider>
            </MenuAccessProvider>
          </NextIntlClientProvider>,
        );
      });
    const link = (href: string) => container.querySelector<HTMLElement>(`a[href="${href}"]`);

    it('heads the list with the new Chat on (Chat being the switch above it), and is off it otherwise', async () => {
      await render(false);
      expect(link('/dashboard/agents')).toBeNull();
      expect(container.textContent).not.toContain('Agent Center');

      await render(true);
      const items = [...container.querySelectorAll('a[data-nav-item]:not([data-nav-foot])')].map(
        (a) => a.getAttribute('href'),
      );
      expect(items[0]).toBe('/dashboard/agents');
      expect(items).not.toContain('/dashboard/chat');
      expect(link('/dashboard/agents')?.textContent).toBe('Agent Center');
    });

    it("is its own page: current on its pages, in Workspace, and no Chat's menu there", async () => {
      nav.pathname = '/dashboard/agents/aaaaaaaa-0000-4000-8000-000000000001';
      await render(true);
      expect(link('/dashboard/agents')?.getAttribute('aria-current')).toBe('page');
      expect(container.querySelector('[data-mode="workspace"]')?.getAttribute('aria-current')).toBe(
        'true',
      );
      expect(
        container.querySelector('[data-mode="chat"]')?.getAttribute('aria-current'),
      ).toBeNull();
      expect(container.querySelector('[data-slot="sidebar-chat-menu"]')).toBeNull();
      expect(container.querySelector('aside')?.className).toContain('w-60');
      // Its hovers use the menu's own cream (globals.css, `menu-surface`).
      expect(container.querySelector('aside')?.className).toContain('menu-surface');
    });

    it('is locked as Chat is, on a plan without Chat', async () => {
      gate.isCloud = true;
      gate.features = [];
      await render(true);
      expect(link('/dashboard/agents')).toBeNull();
      expect(link('/dashboard/chat')).toBeNull();
      expect(container.textContent).toContain('Agent Center');
      gate.features = ['ai_agent'];
      await render(true);
      expect(link('/dashboard/agents')).not.toBeNull();
    });

    it('leaves the menu when the viewer’s menu hides it, Chat staying', async () => {
      await render(true, ['agents']);
      expect(link('/dashboard/agents')).toBeNull();
      expect(container.querySelector('[data-mode="chat"]')?.getAttribute('href')).toBe(
        '/dashboard/chat',
      );
    });
  });

  // Ads (ADS-01), in development: only with ADS_ENABLED on, as the layout
  // hands it down; there, an item like the others, with an outlined New pill.
  describe('Ads', () => {
    const render = (adsOn: boolean | null, hidden: string[] = [], earlyAccess = false) =>
      act(async () => {
        const sidebar = (
          <MenuAccessProvider hidden={hidden} canManageMenus={false}>
            <Sidebar />
          </MenuAccessProvider>
        );
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            {adsOn === null ? (
              sidebar
            ) : (
              <AdsProvider enabled={adsOn} earlyAccess={earlyAccess}>
                {sidebar}
              </AdsProvider>
            )}
          </NextIntlClientProvider>,
        );
      });
    const link = (href: string) => container.querySelector<HTMLElement>(`a[href="${href}"]`);

    it('is on no menu with Ads off, or without the layout saying', async () => {
      await render(null);
      expect(link('/dashboard/ads')).toBeNull();
      await render(false);
      expect(link('/dashboard/ads')).toBeNull();
      expect(container.textContent).not.toContain('Ads');
      // Nothing else changes.
      expect(link('/dashboard/mentions')).not.toBeNull();
    });

    it('closes Analytics with Ads on, with its outlined New pill', async () => {
      await render(true);
      const ads = link('/dashboard/ads');
      expect(ads?.textContent).toBe('AdsNew');
      expect(ads?.querySelector('[data-slot="new-pill"]')?.textContent).toBe('New');
      expect(ads?.querySelector('[data-slot="badge"]')).toBeNull();
      const items = [...container.querySelectorAll('a[data-nav-item]')].map((a) =>
        a.getAttribute('href'),
      );
      expect(items.indexOf('/dashboard/ads')).toBe(items.indexOf('/dashboard/mentions') + 1);
    });

    it('stays on the menu with Ads off on the cloud, marked Early access (owner, 2026-12-05)', async () => {
      await render(false, [], true);
      const ads = link('/dashboard/ads');
      expect(ads?.textContent).toBe('AdsEarly access');
      expect(ads?.querySelector('[data-slot="new-pill"]')?.textContent).toBe('Early access');
      // Hidden by the viewer's menu, it goes as with Ads on.
      await render(false, ['ads'], true);
      expect(link('/dashboard/ads')).toBeNull();
    });

    it('says New, not Early access, once Ads is on', async () => {
      await render(true, [], true);
      expect(link('/dashboard/ads')?.textContent).toBe('AdsNew');
    });

    it('is the current page on its page', async () => {
      nav.pathname = '/dashboard/ads';
      await render(true);
      expect(link('/dashboard/ads')?.getAttribute('aria-current')).toBe('page');
    });

    it('leaves the menu when the viewer’s menu hides it, and counts as off it', async () => {
      await render(true, ['ads']);
      expect(link('/dashboard/ads')).toBeNull();
      expect(link('/dashboard/mentions')).not.toBeNull();
      expect(container.textContent).toContain('1 section off your menu.');
    });

    it('opens on Starter: the plan gate is on its page, not the menu', async () => {
      gate.isCloud = true;
      gate.features = ['basic_insights'];
      await render(true);
      expect(link('/dashboard/ads')).not.toBeNull();
    });
  });

  describe("Chat's Set up badge", () => {
    const render = (chatOn: boolean) =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ChatAgenticProvider enabled={chatOn}>
              <Sidebar />
            </ChatAgenticProvider>
          </NextIntlClientProvider>,
        );
      });
    const chatLink = (href: string) => container.querySelector<HTMLElement>(`a[href="${href}"]`);

    it('says Chat needs setting up without a key while the new Chat is off', async () => {
      gate.isCloud = true;
      agentKey.status = 'missing';
      await render(false);
      expect(useAgentKeyStatus).toHaveBeenCalledWith(true);
      expect(chatLink('/dashboard/agent')?.textContent).toBe('ChatSet up');
    });

    it('shows none with the new Chat on, and never asks for the key', async () => {
      gate.isCloud = true;
      agentKey.status = 'missing';
      await render(true);
      // Chat is the mode switch's icon, named Chat alone.
      expect(chatLink('/dashboard/chat')?.dataset.mode).toBe('chat');
      expect(chatLink('/dashboard/chat')?.getAttribute('aria-label')).toBe('Chat');
      expect(container.textContent).not.toContain('Set up');
      expect(useAgentKeyStatus).not.toHaveBeenCalledWith(true);
    });
  });

  // The demo brand's Chat is the real one, locked as the rest of the demo:
  // its menu item is the one any brand has, with the new Chat off (the old
  // Agent Chat's page, Set up without a key) or on (/dashboard/chat).
  describe('Chat on the demo brand', () => {
    const render = (chatOn: boolean) =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <DemoBrandContext.Provider
              value={{ isDemo: true, demoBrand: null, offer: 'trial', neverSubscribed: true }}
            >
              <ChatAgenticProvider enabled={chatOn}>
                <Sidebar />
              </ChatAgenticProvider>
            </DemoBrandContext.Provider>
          </NextIntlClientProvider>,
        );
      });
    const chatLink = (href: string) => container.querySelector<HTMLElement>(`a[href="${href}"]`);

    it('is the same item as on any brand, with the new Chat off or on', async () => {
      await render(false);
      expect(chatLink('/dashboard/agent')?.textContent).toBe('Chat');
      gate.isCloud = true;
      agentKey.status = 'missing';
      await render(false);
      expect(chatLink('/dashboard/agent')?.textContent).toBe('ChatSet up');
      await render(true);
      // With the new Chat on, the mode switch's Chat, as on any brand.
      expect(chatLink('/dashboard/chat')?.dataset.mode).toBe('chat');
      expect(chatLink('/dashboard/chat')?.getAttribute('aria-label')).toBe('Chat');
      expect(container.textContent).not.toContain('Set up');
      expect(container.textContent).not.toContain('Soon');
    });
  });

  // Chat and Workspace, the two modes (the redesign): with the new Chat on, and
  // Chat on the person's menu and plan, two icons at the top switch between
  // them, and Chat leaves the areas' list. Otherwise nothing changes.
  describe('Chat and Workspace', () => {
    const render = (chatOn: boolean, hidden: string[] = []) =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <MenuAccessProvider hidden={hidden} canManageMenus={false}>
              <ChatAgenticProvider enabled={chatOn}>
                <Sidebar />
              </ChatAgenticProvider>
            </MenuAccessProvider>
          </NextIntlClientProvider>,
        );
      });
    const modes = () =>
      container.querySelector<HTMLElement>('aside [role="group"][aria-label="Chat or Workspace"]');
    const mode = (key: string) => modes()?.querySelector<HTMLElement>(`a[data-mode="${key}"]`);
    const chatItem = () =>
      container.querySelector(
        'aside nav [href="/dashboard/chat"], aside nav [href="/dashboard/agent"]',
      );

    it("switches between Workspace and Chat beside the logo, Workspace first, and takes Chat off the areas' list", async () => {
      await render(true);
      // Workspace first: Ansvisor opens there unless the person picks Chat.
      expect(
        [...modes()!.querySelectorAll('a')].map((a) => [
          a.dataset.mode,
          a.getAttribute('href'),
          a.getAttribute('aria-label'),
        ]),
      ).toEqual([
        ['workspace', '/dashboard', 'Workspace'],
        ['chat', '/dashboard/chat', 'Chat'],
      ]);
      // At the top, with the logo; side by side.
      expect(modes()!.closest('aside > div:first-child')).not.toBeNull();
      expect(modes()!.className).not.toContain('flex-col');
      expect(chatItem()).toBeNull();
      expect(
        container.querySelector('a[data-nav-item][href="/dashboard/chat"]:not([data-nav-foot])'),
      ).toBeNull();
      expect(container.querySelector('a[href="/dashboard/agents"]')).not.toBeNull();
    });

    it("marks Workspace current among the areas, and Chat on Chat's pages", async () => {
      await render(true);
      expect(mode('workspace')?.getAttribute('aria-current')).toBe('true');
      expect(mode('chat')?.getAttribute('aria-current')).toBeNull();

      useChatRailStore.setState({ open: true });
      for (const path of ['/dashboard/chat', '/dashboard/chat/all', '/dashboard/chat/settings']) {
        nav.pathname = path;
        await render(true);
        expect(mode('chat')?.getAttribute('aria-current'), path).toBe('true');
        expect(mode('workspace')?.getAttribute('aria-current'), path).toBeNull();
      }
    });

    it('sits under the logo, one above the other, as icons alone', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await render(true);
      expect(modes()!.className).toContain('flex-col');
      expect(modes()!.closest('aside > div:first-child')).toBeNull();
      // Right under the logo's row, above the brand switcher's.
      const logoRow = container.querySelector('aside')!.firstElementChild!;
      expect(logoRow.nextElementSibling!.contains(modes())).toBe(true);
      expect(
        container.querySelectorAll('aside [role="group"][aria-label="Chat or Workspace"]'),
      ).toHaveLength(1);

      // The rail on Chat's pages: the same.
      nav.pathname = '/dashboard/chat';
      useSidebarStore.setState({ isCollapsed: false });
      await render(true);
      expect(modes()!.className).toContain('flex-col');
      expect(mode('chat')?.getAttribute('aria-current')).toBe('true');
    });

    it('is not there with the new Chat off: Chat stays an item', async () => {
      await render(false);
      expect(modes()).toBeNull();
      expect(container.querySelector('[data-mode]')).toBeNull();
      expect(
        container.querySelector('a[data-nav-item][href="/dashboard/agent"]')?.textContent,
      ).toBe('Chat');
    });

    it("is not there with Chat off the person's menu", async () => {
      await render(true, ['agent']);
      expect(modes()).toBeNull();
      expect(chatItem()).toBeNull();
      // The rest of the menu as before.
      expect(container.querySelector('a[href="/dashboard/action-center"]')).not.toBeNull();
    });

    it('is not there with Chat locked on the plan: Chat stays an item, with its crown', async () => {
      gate.isCloud = true;
      gate.features = [];
      await render(true);
      expect(modes()).toBeNull();
      const locked = [...container.querySelectorAll<HTMLElement>('aside nav .cursor-not-allowed')];
      const chat = locked.find((item) => item.textContent?.startsWith('Chat'));
      expect(chat).toBeDefined();
      expect(chat!.querySelector('[data-slot="badge"] svg')).not.toBeNull();

      // Self-hosted, nothing is locked: the switch.
      gate.isCloud = false;
      await render(true);
      expect(modes()).not.toBeNull();
    });
  });

  describe('a titled group', () => {
    const renderSidebar = () =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <Sidebar />
          </NextIntlClientProvider>,
        );
      });
    /** The keys where the sidebar used to remember its folds. */
    const foldKeys = () => [...stored.keys()].filter((key) => key.startsWith('ansvisor.sidebar.'));
    afterEach(() => {
      for (const key of foldKeys()) stored.delete(key);
    });

    it('is a plain title that never folds, and a fold stored before hides nothing', async () => {
      // Folds remembered by the menu before it stopped folding.
      stored.set('ansvisor.sidebar.group.analyticsOpen', '0');
      stored.set('ansvisor.sidebar.contentOpen', '0');
      await renderSidebar();
      const title = container.querySelector('[data-nav-group="Analytics"]')!;
      expect(title.tagName).toBe('SPAN');
      expect(title.textContent).toBe('Analytics & Data');
      // Beside each title, an (i) says what the group helps a team do; no line under it.
      const hint = (group: string) => document.querySelector(`[data-nav-group-hint="${group}"]`);
      expect(hint('Analytics')).toBeNull();
      for (const [group, name, words] of [
        ['Analytics', 'Analytics & Data', 'Track · measure · discover'],
        ['Execution', 'Execution', 'Act · improve · win'],
      ]) {
        const about = container.querySelector<HTMLElement>(`button[aria-label="About ${name}"]`)!;
        await act(async () => about.click());
        expect(hint(group)?.textContent).toBe(words);
        expect(container.contains(hint(group))).toBe(false);
        await act(async () => about.click());
      }
      // As written, not in capitals (owner, 30 Dec 2026).
      expect(title.className).not.toContain('uppercase');
      // Near-black and semibold in light mode (option D), gold in dark.
      expect(title.className).toContain('text-foreground');
      expect(title.className).toContain('font-semibold');
      expect(title.className).toContain('dark:text-gold');
      // No chevron, nothing to press.
      expect(title.querySelector('svg')).toBeNull();
      expect(container.querySelector('button[data-nav-group]')).toBeNull();
      expect(container.querySelector('a[href="/dashboard/mentions"]')).not.toBeNull();
      expect(container.querySelector('a[href="/dashboard/content"]')).not.toBeNull();
      // Nothing more is stored.
      expect(foldKeys().sort()).toEqual([
        'ansvisor.sidebar.contentOpen',
        'ansvisor.sidebar.group.analyticsOpen',
      ]);
    });

    it('shows every item as icons alone, with no titles', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await renderSidebar();
      expect(container.querySelector('[data-nav-group]')).toBeNull();
      expect(container.querySelector('a[href="/dashboard/mentions"]')).not.toBeNull();
    });
  });

  // A click on Integrations' icon opened Chat: the foot's rows moved down as
  // the menu opened under the pointer (28 Dec 2026). jsdom lays nothing out,
  // so this pins what keeps them still.
  it('keeps the rows at its foot in place as it opens: the same heights as icons alone', async () => {
    const parts = () => {
      const buttons = container.querySelector('[data-slot="sidebar-foot-buttons"]')!;
      const rows = [...container.querySelectorAll('[data-menu-group="foot"] > [data-nav-item]')];
      return {
        rows: rows.map((el) => [el.getAttribute('href'), el.className.includes('min-h-8')]),
        stacked: buttons.outerHTML.includes('flex-col'),
        heights: [...buttons.querySelectorAll('button')].map((b) => b.className.includes('h-8')),
      };
    };
    const show = () =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ChatAgenticProvider enabled>
              <Sidebar />
            </ChatAgenticProvider>
          </NextIntlClientProvider>,
        );
      });
    const rows = [
      ['/dashboard/chat', true],
      ['/dashboard/settings/integrations', true],
      [null, true], // MCP, a button.
      ['/dashboard/guide', true],
    ];
    await show();
    expect(parts()).toEqual({ rows, stacked: false, heights: [true, true, true, true] });
    act(() => useSidebarStore.setState({ isCollapsed: true }));
    expect(parts()).toEqual({ rows, stacked: false, heights: [true, true] });
  });

  // Settings › Integrations, at the foot of the sidebar right above MCP.
  describe('Integrations', () => {
    const renderIn = async (locale: string, texts: typeof messages, hidden: string[] = []) => {
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale={locale} messages={texts} timeZone="UTC">
            <MenuAccessProvider hidden={hidden} canManageMenus={false}>
              <ChatAgenticProvider enabled>
                <Sidebar />
              </ChatAgenticProvider>
            </MenuAccessProvider>
          </NextIntlClientProvider>,
        );
      });
    };
    const row = () =>
      container.querySelector<HTMLAnchorElement>(
        'a[data-nav-foot][href="/dashboard/settings/integrations"]',
      );

    it('sits between Chat and MCP, with its own icon and no tooltip', async () => {
      await renderIn('en', messages);
      expect(row()!.textContent).toBe('Integrations');
      const foot = [...container.querySelectorAll('[data-menu-group="foot"] > [data-nav-item]')];
      const at = foot.indexOf(row()!);
      expect(foot[at - 1]?.getAttribute('href')).toBe('/dashboard/chat');
      expect(foot[at + 1]?.getAttribute('data-action')).toBe('connect-ai-apps.open');
      expect(row()!.querySelector('svg.lucide-blocks')).not.toBeNull();
      expect(row()!.getAttribute('title')).toBeNull();
      expect(row()!.getAttribute('aria-current')).toBeNull();
      // The keyboard's focus shows, as on its neighbours.
      expect(row()!.className).toContain('focus-visible:ring-2');
    });

    it('is its icon alone when collapsed, named by its tooltip', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await renderIn('en', messages);
      expect(row()!.textContent).toBe('');
      expect(row()!.getAttribute('title')).toBe('Integrations');
      expect(row()!.getAttribute('aria-label')).toBe('Integrations');
    });

    it('takes the name its Settings section has in the language', async () => {
      const turkish = (await import('../../../messages/tr.json')).default;
      await renderIn('tr', turkish as unknown as typeof messages);
      expect(row()!.textContent).toBe(turkish.settings.integrations);
      expect(row()!.textContent).toBe('Entegrasyonlar');
    });

    // Every role has the section in Settings, and menu access has no line for it.
    it('stays whatever menu access hides', async () => {
      await renderIn('en', messages, ['agent', 'connect-ai-apps', 'content']);
      expect(row()).not.toBeNull();
    });
  });

  // Connect AI apps (MCP), at the foot of the sidebar above its bottom row:
  // a button that opens its window, not a page, hovering like the menu's links.
  describe('Connect AI apps', () => {
    const renderWith = async (hidden: string[] = []) => {
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <MenuAccessProvider hidden={hidden} canManageMenus={false}>
              <Sidebar />
            </MenuAccessProvider>
          </NextIntlClientProvider>,
        );
      });
    };
    const items = () => [...container.querySelectorAll<HTMLElement>('[data-nav-item]')];
    const connect = () =>
      container.querySelector<HTMLButtonElement>('[data-action="connect-ai-apps.open"]');

    beforeEach(() => useConnectAiAppsStore.setState({ open: false }));

    it('sits at the foot as MCP, under the menu and above the bottom row, with no tooltip, and opens the window', async () => {
      await renderWith();
      // Right above Guide, the last of the links the arrow keys reach, out of the menu that scrolls.
      expect(items().at(-2)).toBe(connect());
      expect(items().at(-1)?.getAttribute('href')).toBe('/dashboard/guide');
      expect(connect()!.closest('[data-slot="scroll-area"]')).toBeNull();
      expect(connect()!.closest('nav')).toBeNull();
      // Above the bottom row's buttons.
      const collapse = container.querySelector('button[aria-label="Collapse sidebar"]')!;
      expect(connect()!.compareDocumentPosition(collapse)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(connect()!.textContent).toBe('MCP');
      expect(connect()!.getAttribute('title')).toBeNull();
      expect(connect()!.getAttribute('aria-haspopup')).toBe('dialog');
      act(() => connect()!.click());
      expect(useConnectAiAppsStore.getState().open).toBe(true);
    });

    it('stays at the foot when Chat is off the menu', async () => {
      await renderWith(['agent']);
      expect(container.querySelector('a[href="/dashboard/agent"]')).toBeNull();
      expect(items().at(-2)).toBe(connect());
    });

    // Menu access (Connect AI apps (MCP)): off the viewer's menu, only the
    // button goes; it counts as a section off the menu.
    it('is off a menu that leaves its section out, the rest of the foot staying', async () => {
      await renderWith(['connect-ai-apps']);
      expect(connect()).toBeNull();
      expect(container.querySelector('button[aria-label="Collapse sidebar"]')).not.toBeNull();
      expect(container.querySelector('a[href="/dashboard/action-center"]')).not.toBeNull();
      expect(container.textContent).toContain('1 section off your menu. Change');
      useSidebarStore.setState({ isCollapsed: true });
      await renderWith(['connect-ai-apps']);
      expect(connect()).toBeNull();
    });

    it('is its icon alone when collapsed, named by its label', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await renderWith();
      expect(connect()!.textContent).toBe('');
      expect(connect()!.getAttribute('aria-label')).toBe('MCP, Connect AI apps');
      expect(connect()!.getAttribute('title')).toBe('MCP');
    });
  });

  // Settings › Menu access previews a role's menu from the same rules the
  // sidebar hides by: for the same sections off, the same items, and the
  // Connect AI apps button or none.
  describe("Menu access's preview", () => {
    const sidebarItems = () =>
      [...container.querySelectorAll<HTMLElement>('aside nav [data-nav-item]')].map((a) =>
        a.getAttribute('href'),
      );
    const previewItems = () =>
      [...container.querySelectorAll('[data-slot="menu-preview"] [data-preview-item]')].map((el) =>
        el.getAttribute('data-preview-item'),
      );
    const renderBoth = async (hidden: string[]) => {
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <MenuAccessProvider hidden={hidden} canManageMenus={false}>
              <Sidebar />
            </MenuAccessProvider>
            <MenuPreview
              settings={{
                roles: { manager: [], analyst: hidden, agency_partner: [] },
                members: [],
                viewerIsAdmin: true,
              }}
              sections={menuSectionsFor(false, false)}
            />
          </NextIntlClientProvider>,
        );
      });
    };

    it.each([
      [[]],
      [['mentions', 'content']],
      [['agent', 'prompts', 'connect-ai-apps']],
      [['mentions', 'prompts']],
    ])('shows the menu the sidebar shows with %j off it', async (hidden) => {
      await renderBoth(hidden);
      const shown = sidebarItems();
      expect(previewItems().filter((item) => item !== 'connect-ai-apps')).toEqual(shown);
      // The button and its preview line come and go together.
      expect(previewItems().includes('connect-ai-apps')).toBe(
        container.querySelector('[data-action="connect-ai-apps.open"]') !== null,
      );
    });
  });

  // Collapse, theme and pin, side by side at the foot (one under another as
  // icons alone). Theme, edit and pin say what they do on hover.
  describe('the bottom row', () => {
    const renderSidebar = () =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <Sidebar />
          </NextIntlClientProvider>,
        );
      });
    const aside = () => container.querySelector('aside')!;
    const button = (label: string) =>
      container.querySelector<HTMLButtonElement>(`aside button[aria-label="${label}"]`);
    const pin = () =>
      container.querySelector<HTMLButtonElement>('aside button[aria-pressed]:not([data-action])');
    const hover = () =>
      act(async () => {
        aside().dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        vi.advanceTimersByTime(300);
      });

    afterEach(() => vi.useRealTimers());

    it('collapses a pinned sidebar to icons, and the expand button opens it again', async () => {
      await renderSidebar();
      const collapse = button('Collapse sidebar')!;
      expect(collapse.getAttribute('title')).toBeNull();
      await act(async () => collapse.click());
      expect(useSidebarStore.getState().isCollapsed).toBe(true);
      expect(aside().className).toContain('w-16');

      // Icons alone: the expand button in its place, and no pin.
      expect(button('Collapse sidebar')).toBeNull();
      expect(pin()).toBeNull();
      const expand = button('Keep sidebar open')!;
      expect(expand.getAttribute('title')).toBeNull();
      await act(async () => expand.click());
      expect(useSidebarStore.getState().isCollapsed).toBe(false);
      expect(aside().className).toContain('w-60');
    });

    it('pins with the pin, pressed while pinned: the state the collapse button sets', async () => {
      vi.useFakeTimers();
      await renderSidebar();
      expect(pin()!.getAttribute('aria-pressed')).toBe('true');
      expect(pin()!.getAttribute('aria-label')).toBe('Let the sidebar hide');
      expect(pin()!.getAttribute('title')).toBeNull();
      await act(async () => pin()!.click());
      expect(useSidebarStore.getState().isCollapsed).toBe(true);
      expect(aside().className).toContain('w-16');

      // Open over the page, it isn't pressed, and pins the sidebar open.
      await hover();
      expect(aside().className).toContain('w-60');
      expect(pin()!.getAttribute('aria-pressed')).toBe('false');
      expect(pin()!.getAttribute('aria-label')).toBe('Keep sidebar open');
      await act(async () => pin()!.click());
      expect(useSidebarStore.getState().isCollapsed).toBe(false);
      expect(pin()!.getAttribute('aria-pressed')).toBe('true');
    });

    it('closes a sidebar open over the page with the collapse button, leaving it unpinned', async () => {
      vi.useFakeTimers();
      useSidebarStore.setState({ isCollapsed: true });
      await renderSidebar();
      await hover();
      expect(aside().className).toContain('w-60');
      await act(async () => button('Collapse sidebar')!.click());
      expect(aside().className).toContain('w-16');
      expect(useSidebarStore.getState().isCollapsed).toBe(true);
    });

    it('holds the theme button, open or as icons alone', async () => {
      await renderSidebar();
      const theme = button('Switch to dark mode')!;
      expect(theme).not.toBeNull();
      expect(theme.getAttribute('title')).toBeNull();
      // In the bottom row, not beside the logo.
      expect(theme.compareDocumentPosition(button('Collapse sidebar')!)).toBe(
        Node.DOCUMENT_POSITION_PRECEDING,
      );
      expect(container.querySelector('aside > div:first-child button')).toBeNull();

      useSidebarStore.setState({ isCollapsed: true });
      await renderSidebar();
      expect(button('Switch to dark mode')?.getAttribute('title')).toBeNull();
    });

    it('says in two words what theme and pin do, on hover', async () => {
      vi.useFakeTimers();
      await renderSidebar();
      const hint = async (el: HTMLElement) => {
        await act(async () => {
          el.focus();
          vi.advanceTimersByTime(400);
        });
        const text = document.querySelector('[data-slot="tooltip-content"]')?.textContent;
        await act(async () => {
          el.blur();
          vi.advanceTimersByTime(400);
        });
        return text;
      };
      expect(await hint(button('Switch to dark mode')!)).toBe('Dark mode');
      expect(await hint(pin()!)).toBe('Unpin menu');
      await act(async () => pin()!.click());
      await hover();
      expect(await hint(pin()!)).toBe('Pin menu');
    });

    it('widens the page’s room at once, only the sidebar over it sliding', async () => {
      await renderSidebar();
      // Animating the room reflowed the page on every frame (9 layouts in 200ms).
      const room = container.querySelector('aside')!.previousElementSibling!;
      expect(room.getAttribute('aria-hidden')).toBe('true');
      expect(room.className).toContain('w-60');
      expect(room.className).not.toContain('transition');
      expect(aside().className).toContain('transition-[width]');
    });
  });

  // Focus mode: a draft open in the editor starts with the sidebar as the icon
  // rail, the person's pinned choice untouched; opened for the visit, it is
  // their usual sidebar again once they leave the editor.
  describe('focus mode in the Content Editor', () => {
    const DRAFT = '/dashboard/content/editor/d1';
    const renderAt = (path: string) => {
      nav.pathname = path;
      return act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <Sidebar />
          </NextIntlClientProvider>,
        );
      });
    };
    const aside = () => container.querySelector('aside')!;
    // The page's room beside it: the editor gets the width the sidebar leaves.
    const room = () => aside().previousElementSibling!;
    const button = (label: string) =>
      container.querySelector<HTMLButtonElement>(`aside button[aria-label="${label}"]`);
    const pin = () =>
      container.querySelector<HTMLButtonElement>('aside button[aria-pressed]:not([data-action])');
    const pinned = () => useSidebarStore.getState().isCollapsed;

    afterEach(() => vi.useRealTimers());

    it('folds a pinned sidebar to the icon rail while a draft is open, leaving the pin as it is', async () => {
      // Pinned open (beforeEach).
      await renderAt(DRAFT);
      expect(aside().className).toContain('w-16');
      expect(room().className).toContain('w-16');
      expect(aside().dataset.iconsOnly).toBe('true');
      expect(pinned()).toBe(false);
    });

    it('opens for the visit with the expand button, and folds again with collapse, the pin untouched', async () => {
      await renderAt(DRAFT);
      await act(async () => button('Keep sidebar open')!.click());
      expect(aside().className).toContain('w-60');
      expect(room().className).toContain('w-60');
      expect(pinned()).toBe(false);
      // The pin says it is open, and folds it for the visit too.
      expect(pin()!.getAttribute('aria-pressed')).toBe('true');
      await act(async () => button('Collapse sidebar')!.click());
      expect(aside().className).toContain('w-16');
      expect(pinned()).toBe(false);
      await act(async () => button('Keep sidebar open')!.click());
      await act(async () => pin()!.click());
      expect(aside().className).toContain('w-16');
      expect(pinned()).toBe(false);
    });

    it('returns to the person’s usual state on leaving the editor, and folds on each new visit', async () => {
      // Pinned open: opened for the visit, then elsewhere, still open as pinned.
      await renderAt(DRAFT);
      await act(async () => button('Keep sidebar open')!.click());
      await renderAt('/dashboard/content/library');
      expect(aside().className).toContain('w-60');
      await renderAt(DRAFT);
      expect(aside().className).toContain('w-16');
      await renderAt('/dashboard/action-center');
      expect(aside().className).toContain('w-60');

      // Left to hide: opened for the visit, then folded again elsewhere, as they keep it.
      useSidebarStore.setState({ isCollapsed: true });
      await renderAt(DRAFT);
      expect(aside().className).toContain('w-16');
      await act(async () => button('Keep sidebar open')!.click());
      expect(aside().className).toContain('w-60');
      expect(pinned()).toBe(true);
      await renderAt('/dashboard/content/library');
      expect(aside().className).toContain('w-16');
      expect(pinned()).toBe(true);
    });

    it('stays open for the visit from one draft to another', async () => {
      await renderAt(DRAFT);
      await act(async () => button('Keep sidebar open')!.click());
      await renderAt('/dashboard/content/editor/d2');
      expect(aside().className).toContain('w-60');
    });

    it('still opens over the page while the pointer rests on the rail', async () => {
      vi.useFakeTimers();
      await renderAt(DRAFT);
      await act(async () => {
        aside().dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        vi.advanceTimersByTime(300);
      });
      expect(aside().className).toContain('w-60');
      // Over the page: the editor keeps its room.
      expect(room().className).toContain('w-16');
      expect(pinned()).toBe(false);
    });

    it('is the usual sidebar on Content’s own pages, the Editor tab among them', async () => {
      for (const path of [
        '/dashboard/content/editor',
        '/dashboard/content',
        '/dashboard/content/library',
        '/dashboard/content/123',
      ]) {
        await renderAt(path);
        expect(aside().className, path).toContain('w-60');
      }
    });
  });
});
