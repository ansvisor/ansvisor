import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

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
const saveChatRailOpen = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('@/lib/actions/chat-prefs', () => ({ saveChatRailOpen }));
vi.mock('@/components/layout/brand-switcher', () => ({ BrandSwitcher: () => null }));
vi.mock('@/components/layout/user-profile-nav-item', () => ({ UserProfileNavItem: () => null }));
// The theme button is the real one: the bottom row draws it with no hover label.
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

const { Sidebar } = await import('./sidebar');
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
  useChatRailStore.setState({ open: false });
  nav.pathname = '/dashboard/action-center';
  gate.isCloud = false;
  gate.features = null;
  agentKey.status = 'configured';
  useAgentKeyStatus.mockClear();
  saveChatRailOpen.mockClear();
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

    it('is one link, like any other item, with no submenu to open', async () => {
      await renderSidebar();
      for (const href of ['/dashboard/content', '/dashboard/prompts']) {
        const links = container.querySelectorAll<HTMLElement>(`a[href="${href}"]`);
        expect(links, href).toHaveLength(1);
        expect(links[0].dataset.navItem, href).toBe('link');
      }
      // Its pages aren't on the menu.
      expect(container.querySelector('a[href="/dashboard/content/plan"]')).toBeNull();
      expect(container.querySelector('a[href="/dashboard/prompts/tracked"]')).toBeNull();
      // Nothing opens or folds.
      expect(container.querySelector('aside ul')).toBeNull();
      expect(container.querySelector('aside [aria-expanded]')).toBeNull();
      expect(
        container.querySelector(
          '[data-nav-item="parent"], [data-nav-item="child"], [data-submenu]',
        ),
      ).toBeNull();
    });

    it('is the current item on any of its pages', async () => {
      nav.pathname = '/dashboard/content/plan';
      await renderSidebar();
      expect(
        [...container.querySelectorAll('[aria-current="page"]')].map((a) => a.getAttribute('href')),
      ).toEqual(['/dashboard/content']);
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

  it("is the rail on Chat's screens until the logo expands it, kept on the person; elsewhere as pinned", async () => {
    nav.pathname = '/dashboard/chat/all';
    const render = async (chatOn: boolean) =>
      act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <ChatAgenticProvider enabled={chatOn}>
              <Sidebar />
            </ChatAgenticProvider>
          </NextIntlClientProvider>,
        );
      });
    // Pinned open elsewhere (beforeEach), the rail here.
    await render(true);
    const logo = container.querySelector<HTMLButtonElement>('[data-action="rail.toggle"]')!;
    expect(logo.getAttribute('aria-expanded')).toBe('false');
    expect(logo.getAttribute('aria-label')).toBe('Expand the Ansvisor menu');
    expect(container.querySelector('aside')?.className).toContain('w-16');

    await act(async () => logo.click());
    expect(saveChatRailOpen).toHaveBeenCalledWith(true);
    expect(useChatRailStore.getState().open).toBe(true);
    expect(logo.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('aside')?.className).toContain('w-60');
    // The pinned state elsewhere is untouched.
    expect(useSidebarStore.getState().isCollapsed).toBe(false);

    await act(async () => logo.click());
    expect(saveChatRailOpen).toHaveBeenLastCalledWith(false);
    expect(container.querySelector('aside')?.className).toContain('w-16');

    // With the new Chat off, the logo goes home as before.
    await render(false);
    expect(container.querySelector('[data-action="rail.toggle"]')).toBeNull();
    expect(container.querySelector('a[href="/dashboard"]')).not.toBeNull();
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

    it("never opens over Chat's own menu: the rail stays icons on Chat's screens", async () => {
      nav.pathname = '/dashboard/chat/all';
      await render();
      await hover(1000);
      expect(aside().className).toContain('w-16');
      // Its icons say their names.
      expect(
        container.querySelector('a[href="/dashboard/action-center"]')?.getAttribute('aria-label'),
      ).toBe('Action Center (New)');
    });

    it('elsewhere opens after the pointer rests on it, and closes on Escape or a click outside', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await render();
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

    it('sits right under Chat, there only with the new Chat on', async () => {
      await render(false);
      expect(link('/dashboard/agents')).toBeNull();
      expect(container.textContent).not.toContain('Agent Center');

      await render(true);
      const items = [...container.querySelectorAll('a[data-nav-item]')].map((a) =>
        a.getAttribute('href'),
      );
      expect(items.slice(0, 2)).toEqual(['/dashboard/chat', '/dashboard/agents']);
      expect(link('/dashboard/agents')?.textContent).toBe('Agent Center');
    });

    it('is its own page: current on its pages, and the sidebar no rail there', async () => {
      nav.pathname = '/dashboard/agents/aaaaaaaa-0000-4000-8000-000000000001';
      await render(true);
      expect(link('/dashboard/agents')?.getAttribute('aria-current')).toBe('page');
      expect(link('/dashboard/chat')?.getAttribute('aria-current')).toBeNull();
      expect(container.querySelector('[data-action="rail.toggle"]')).toBeNull();
      expect(container.querySelector('aside')?.className).toContain('w-60');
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
      expect(link('/dashboard/chat')).not.toBeNull();
    });
  });

  // Ads (ADS-01), in development: only with ADS_ENABLED on, as the layout
  // hands it down; there, an item like the others, with an outlined New pill.
  describe('Ads', () => {
    const render = (adsOn: boolean | null, hidden: string[] = []) =>
      act(async () => {
        const sidebar = (
          <MenuAccessProvider hidden={hidden} canManageMenus={false}>
            <Sidebar />
          </MenuAccessProvider>
        );
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            {adsOn === null ? sidebar : <AdsProvider enabled={adsOn}>{sidebar}</AdsProvider>}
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
      expect(chatLink('/dashboard/chat')?.textContent).toBe('Chat');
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
      expect(chatLink('/dashboard/chat')?.textContent).toBe('Chat');
      expect(container.textContent).not.toContain('Soon');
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
      expect(title.tagName).toBe('DIV');
      expect(title.textContent).toBe('Analytics');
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
      // Last of the links the arrow keys reach, out of the menu that scrolls.
      expect(items().at(-1)).toBe(connect());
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
      expect(items().at(-1)).toBe(connect());
    });

    it('is its icon alone when collapsed, named by its label', async () => {
      useSidebarStore.setState({ isCollapsed: true });
      await renderWith();
      expect(connect()!.textContent).toBe('');
      expect(connect()!.getAttribute('aria-label')).toBe('MCP, Connect AI apps');
      expect(connect()!.getAttribute('title')).toBe('MCP');
    });
  });

  // Collapse, theme and pin, side by side at the foot (one under another as
  // icons alone), named for screen readers only: no hover labels.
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
    const pin = () => container.querySelector<HTMLButtonElement>('aside button[aria-pressed]');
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

    it('holds the theme button, with no hover label, open or as icons alone', async () => {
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
});
