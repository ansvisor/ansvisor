import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span data-image={alt} />,
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));
// Settings' dots, for the Settings menu on Settings' addresses: none here.
vi.mock('@/lib/actions/settings-state', () => ({ getSettingsState: async () => null }));
vi.mock('@/lib/actions/menu-access', () => ({}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
const route = vi.hoisted(() => ({ pathname: '/dashboard/action-center' }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => route.pathname,
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const gate = vi.hoisted(() => ({ isCloud: false }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({
    canUse: () => true,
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
vi.mock('@/components/layout/brand-switcher', () => ({ BrandSwitcher: () => null }));
vi.mock('@/components/layout/user-profile-nav-item', () => ({ UserProfileNavItem: () => null }));
vi.mock('@/components/layout/theme-toggle', () => ({
  ThemeToggle: () => <button type="button" data-testid="theme-toggle" />,
}));
const navConfig = vi.hoisted(() => ({ dashboardNav: [] as unknown[] }));
vi.mock('@/config/dashboard', () => {
  const Icon = () => <svg />;
  const config = {
    dashboardNav: [
      {
        items: [
          { title: 'Chat', href: '/dashboard/agent', icon: Icon },
          {
            title: 'Agent Center',
            href: '/dashboard/agents',
            icon: Icon,
            requiresChatAgentic: true,
          },
        ],
      },
      {
        title: 'Analytics',
        items: [
          { title: 'Action Center', href: '/dashboard/action-center', icon: Icon },
          { title: 'Prompts', href: '/dashboard/prompts', icon: Icon },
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
  navConfig.dashboardNav = config.dashboardNav;
  // The simplified menu (SIMPLE_NAV) has tests of its own, on the real menus.
  return { ...config, simpleDashboardNav: [], navFor: () => config.dashboardNav };
});

// The brand store keeps its state in localStorage, which this jsdom lacks.
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

const { MobileNav } = await import('./mobile-nav');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');
const { ChatAgenticProvider } = await import('@/components/providers/chat-agentic-provider');
const { AdsProvider } = await import('@/components/providers/ads-provider');
const { useBrandStore } = await import('@/stores/use-brand-store');
const { DemoBrandContext } = await import('@/components/providers/demo-brand-provider');

/**
 * The mobile menu leaves the viewer's hidden sections off. The brand's
 * prompts are managed on the Prompts page, which the menu's Prompts item
 * opens: there is no second Prompts link to the brand's old page.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  route.pathname = '/dashboard/action-center';
  gate.isCloud = false;
  agentKey.status = 'configured';
  useAgentKeyStatus.mockClear();
  useBrandStore.setState({ activeBrandId: 'brand-1', brands: [] });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

async function open(
  hidden: string[],
  chatOn = false,
  isDemo = false,
  adsOn = false,
  earlyAccess = false,
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <DemoBrandContext.Provider
          value={{ isDemo, demoBrand: null, offer: 'trial', neverSubscribed: true }}
        >
          <MenuAccessProvider hidden={hidden} canManageMenus={false}>
            <ChatAgenticProvider enabled={chatOn}>
              <AdsProvider enabled={adsOn} earlyAccess={earlyAccess}>
                <MobileNav />
              </AdsProvider>
            </ChatAgenticProvider>
          </MenuAccessProvider>
        </DemoBrandContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  const toggle = document.querySelector('button[aria-label="Toggle navigation menu"]');
  await act(async () => (toggle as HTMLButtonElement).click());
}

const link = (href: string) => document.querySelector(`a[href="${href}"]`);

describe('MobileNav', () => {
  it('shows every section when nothing is hidden, the brand’s prompts on the Prompts page', async () => {
    await open([]);
    expect(link('/dashboard/prompts')).not.toBeNull();
    expect(link('/dashboard/mentions')).not.toBeNull();
    expect(link('/dashboard/brands/brand-1/prompts')).toBeNull();
    // One Prompts entry, the menu's own.
    const prompts = [...document.querySelectorAll('a')].filter((a) => a.textContent === 'Prompts');
    expect(prompts.map((a) => a.getAttribute('href'))).toEqual(['/dashboard/prompts']);
  });

  it('keeps the theme at the foot of the menu, as the sidebar does, not at its top', async () => {
    await open([]);
    const toggles = document.querySelectorAll('[data-testid="theme-toggle"]');
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest('[data-slot="mobile-nav-foot-buttons"]')).not.toBeNull();
    // After every link of the menu.
    const links = [...document.querySelectorAll('a')];
    const last = links[links.length - 1];
    expect(
      last.compareDocumentPosition(toggles[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('leaves hidden sections off', async () => {
    await open(['prompts', 'mentions']);
    expect(link('/dashboard/action-center')).not.toBeNull();
    expect(link('/dashboard/prompts')).toBeNull();
    expect(link('/dashboard/mentions')).toBeNull();
    expect(link('/dashboard/brands/brand-1/prompts')).toBeNull();
  });

  it('opens Visibility on its first shown tab when Overview is hidden, as the desktop menu does', async () => {
    await open(['insights']);
    expect(link('/dashboard/insights')).toBeNull();
    expect(link('/dashboard/mentions')).not.toBeNull();
  });

  it('lists Agent Center with the new Chat on', async () => {
    await open([], true);
    expect(link('/dashboard/agents')?.textContent).toBe('Agent Center');
  });

  // The two modes, as the sidebar has them (the redesign): Workspace and Chat
  // as icons at the top, Chat out of the areas' list.
  describe('with the new Chat on', () => {
    const mode = (key: string) => document.querySelector<HTMLAnchorElement>(`[data-mode="${key}"]`);

    it('shows Workspace and Chat at the top, and leaves Chat out of the list', async () => {
      await open([], true);
      expect(mode('workspace')?.getAttribute('href')).toBe('/dashboard');
      expect(mode('chat')?.getAttribute('href')).toBe('/dashboard/chat');
      expect(mode('workspace')?.getAttribute('aria-current')).toBe('true');
      expect(document.querySelector('nav a[href="/dashboard/chat"]')).toBeNull();
      expect(document.querySelector('[data-nav-group="Analytics"]')?.textContent).toBe(
        'Analytics & Data',
      );
      // A phone has no hover: a tap on the (i) opens a small box, never a line in the menu.
      const hint = () => document.querySelector('[data-nav-group-hint="Analytics"]');
      expect(hint()).toBeNull();
      const about = document.querySelector<HTMLButtonElement>(
        'button[aria-label="About Analytics & Data"]',
      )!;
      await act(async () => about.click());
      expect(hint()?.textContent).toBe('Track · measure · discover');
      expect(hint()?.closest('nav')).toBeNull();
    });

    it('marks Chat as the mode on Chat', async () => {
      route.pathname = '/dashboard/chat';
      await open([], true);
      expect(mode('chat')?.getAttribute('aria-current')).toBe('true');
      expect(mode('workspace')?.getAttribute('aria-current')).toBeNull();
    });

    it('keeps Chat in the list, with no modes, when the viewer’s menu hides it', async () => {
      await open(['agent'], true);
      expect(mode('chat')).toBeNull();
      expect(link('/dashboard/action-center')).not.toBeNull();
    });
  });

  it('shows no modes with the new Chat off, and Chat in the list', async () => {
    await open([]);
    expect(document.querySelector('[data-mode]')).toBeNull();
    expect(document.querySelector('nav a[href="/dashboard/agent"]')).not.toBeNull();
  });

  it('lists Settings’ sections on Settings, with Back to Workspace on top', async () => {
    route.pathname = '/dashboard/settings/account';
    await open([], true);
    const menu = document.querySelector('[data-slot="mobile-settings-menu"]')!;
    expect(menu.querySelector('[data-slot="settings-back"]')?.textContent).toBe(
      'Back to Workspace',
    );
    expect(link('/dashboard/action-center')).toBeNull();
    expect(
      document.querySelector('[data-mode="workspace"]')?.getAttribute('aria-current'),
    ).toBeNull();
  });

  it('closes when the page changes', async () => {
    await open([]);
    expect(link('/dashboard/prompts')).not.toBeNull();
    route.pathname = '/dashboard/prompts';
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <DemoBrandContext.Provider
            value={{ isDemo: false, demoBrand: null, offer: 'trial', neverSubscribed: true }}
          >
            <MenuAccessProvider hidden={[]} canManageMenus={false}>
              <ChatAgenticProvider enabled={false}>
                <AdsProvider enabled={false}>
                  <MobileNav />
                </AdsProvider>
              </ChatAgenticProvider>
            </MenuAccessProvider>
          </DemoBrandContext.Provider>
        </NextIntlClientProvider>,
      );
    });
    expect(link('/dashboard/prompts')).toBeNull();
  });

  it('leaves Agent Center off with the new Chat off', async () => {
    await open([]);
    expect(link('/dashboard/agent')).not.toBeNull();
    expect(link('/dashboard/agents')).toBeNull();
  });

  it('leaves Agent Center off when the viewer’s menu hides it', async () => {
    await open(['agents'], true);
    expect(link('/dashboard/chat')).not.toBeNull();
    expect(link('/dashboard/agents')).toBeNull();
  });

  it('leaves Ads off with Ads off', async () => {
    await open([]);
    expect(link('/dashboard/ads')).toBeNull();
    expect(link('/dashboard/mentions')).not.toBeNull();
  });

  it('lists Ads, with its New pill, with Ads on', async () => {
    await open([], false, false, true);
    const ads = link('/dashboard/ads');
    expect(ads?.textContent).toBe('AdsNew');
    expect(ads?.querySelector('[data-slot="new-pill"]')).not.toBeNull();
  });

  it('lists Ads marked Early access with Ads off on the cloud', async () => {
    await open([], false, false, false, true);
    const ads = link('/dashboard/ads');
    expect(ads?.textContent).toBe('AdsEarly access');
  });

  it('leaves Ads off when the viewer’s menu hides it', async () => {
    await open(['ads'], false, false, true);
    expect(link('/dashboard/ads')).toBeNull();
    expect(link('/dashboard/mentions')).not.toBeNull();
  });

  it('says Chat needs setting up without a key, with the new Chat off', async () => {
    gate.isCloud = true;
    agentKey.status = 'missing';
    await open([]);
    expect(useAgentKeyStatus).toHaveBeenCalledWith(true);
    expect(link('/dashboard/agent')?.textContent).toBe('ChatSet up');
  });

  it('gives Chat no Set up badge with the new Chat on, and never asks for the key', async () => {
    gate.isCloud = true;
    agentKey.status = 'missing';
    await open([], true);
    // Chat is the mode's icon there, named Chat, with no badge.
    expect(link('/dashboard/chat')?.getAttribute('aria-label')).toBe('Chat');
    expect(document.body.textContent).not.toContain('Set up');
    expect(useAgentKeyStatus).not.toHaveBeenCalledWith(true);
  });

  // The demo brand's Chat is the real one, locked as the rest of the demo.
  it.each([
    [false, '/dashboard/agent'],
    [true, '/dashboard/chat'],
  ])('gives the demo brand the Chat item any brand has (new Chat %s)', async (chatOn, href) => {
    await open([], chatOn, true);
    const chat = link(href);
    expect(chatOn ? chat?.getAttribute('aria-label') : chat?.textContent).toBe('Chat');
    expect(document.body.textContent).not.toContain('Soon');
  });

  it('has Guide last of its foot’s rows, whatever menu access hides', async () => {
    await open(['reports']);
    const guide = link('/dashboard/guide');
    expect(guide?.closest('nav')).toBeNull();
    expect(guide?.nextElementSibling?.getAttribute('data-slot')).toBe('mobile-nav-foot-buttons');
  });

  it('has Integrations right above MCP at its foot, and closes when it is picked', async () => {
    await open([], true);
    const row = link('/dashboard/settings/integrations') as HTMLAnchorElement;
    expect(row.textContent).toBe('Integrations');
    expect(row.closest('nav')).toBeNull();
    expect(row.previousElementSibling?.getAttribute('href')).toBe('/dashboard/chat');
    expect(row.nextElementSibling?.getAttribute('data-action')).toBe('connect-ai-apps.open');
    row.addEventListener('click', (e) => e.preventDefault());
    await act(async () => row.click());
    expect(link('/dashboard/settings/integrations')).toBeNull();
  });

  // Connect AI apps (MCP): under the menu, as the sidebar has it.
  describe('Connect AI apps', () => {
    const connect = () => document.querySelector('[data-action="connect-ai-apps.open"]');

    it('sits under the menu, once', async () => {
      await open([]);
      expect(document.querySelectorAll('[data-action="connect-ai-apps.open"]')).toHaveLength(1);
      expect(connect()?.closest('nav')).toBeNull();
    });

    it('stays when Chat is off the menu', async () => {
      await open(['agent']);
      expect(link('/dashboard/agent')).toBeNull();
      expect(connect()).not.toBeNull();
    });

    // Menu access can take the button off a menu; the rest of the menu stays.
    it('is off a menu that leaves its section out', async () => {
      await open(['connect-ai-apps']);
      expect(connect()).toBeNull();
      expect(link('/dashboard/agent')).not.toBeNull();
    });
  });
});
