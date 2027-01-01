import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * The left menu, on the real menus, analytics before execution (the owner's
 * mockup, 2026-11-17): Chat (with the new Chat on, the Chat / Workspace
 * switch at the top, not a row); ANALYTICS (Visibility, Prompts, Competitors,
 * AI Referral Traffic, Ads last); EXECUTION (the Action Center, Content,
 * Audit); Guide, Chat and Connect AI apps at its foot. One line per area: the
 * Action Center's Today, Actions, Signals, Agents and History are the tabs
 * on its page (ActionCenterTabs, tested there). Every other behaviour of
 * the menu stays: collapsing to icons, opening on hover, pinning, the arrow
 * keys, plan locks and menu access.
 */

// Settings' dots, for the sidebar's Settings menu: a server read, none here.
vi.mock('@/lib/actions/settings-state', () => ({ getSettingsState: async () => null }));
vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span data-image={alt} />,
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
const nav = vi.hoisted(() => ({ pathname: '/dashboard/insights' }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const getTrackedPromptCount = vi.hoisted(() => vi.fn(async () => 12));
vi.mock('@/lib/actions/prompt', () => ({ getTrackedPromptCount }));
// Every feature, self-hosted, unless a test narrows the plan on the cloud.
const gate = vi.hoisted(() => ({ isCloud: false, features: null as string[] | null }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({
    canUse: (feature: string) => gate.features === null || gate.features.includes(feature),
    requiredPlanFor: () => 'Growth',
    isCloud: gate.isCloud,
  }),
}));
vi.mock('@/hooks/use-agent-key-status', () => ({ useAgentKeyStatus: () => 'configured' }));
vi.mock('@/lib/actions/chat-prefs', () => ({
  saveChatMenuOpen: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/components/layout/brand-switcher', () => ({ BrandSwitcher: () => null }));
vi.mock('@/components/layout/user-profile-nav-item', () => ({ UserProfileNavItem: () => null }));
vi.mock('@/components/layout/theme-toggle', () => ({ ThemeToggle: () => null }));

// The sidebar's store keeps its state in localStorage, which this jsdom lacks.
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
const { AdsProvider } = await import('@/components/providers/ads-provider');
const { useSidebarStore } = await import('@/stores/use-sidebar-store');
const { useBrandStore } = await import('@/stores/use-brand-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  useSidebarStore.setState({ isCollapsed: false });
  useBrandStore.setState({ activeBrandId: 'brand-1' });
  stored.clear();
  nav.pathname = '/dashboard/insights';
  gate.isCloud = false;
  gate.features = null;
  getTrackedPromptCount.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

interface Setup {
  chatAgentic?: boolean;
  ads?: boolean;
  hidden?: string[];
  mobile?: boolean;
}

async function render({
  chatAgentic = true,
  ads = false,
  hidden = [],
  mobile = false,
}: Setup = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChatAgenticProvider enabled={chatAgentic}>
          <AdsProvider enabled={ads}>
            <MenuAccessProvider hidden={hidden} canManageMenus={false}>
              {mobile ? <MobileNav /> : <Sidebar />}
            </MenuAccessProvider>
          </AdsProvider>
        </ChatAgenticProvider>
      </NextIntlClientProvider>,
    );
  });
}

/** The menu's rows, top to bottom: group titles in capitals' place, then items. */
function rows(): string[] {
  return [...container.querySelectorAll<HTMLElement>('[data-nav-group], [data-nav-item]')].map(
    (el) => {
      const label = (el.querySelector('.truncate') ?? el).textContent ?? '';
      return el.dataset.navGroup ? `# ${label}` : label;
    },
  );
}

const link = (href: string) => container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
const groupHeader = (title: string) =>
  container.querySelector<HTMLElement>(`[data-nav-group="${title}"]`);

describe('the menu', () => {
  it('is EXECUTION with the Action Center first, ANALYTICS with Prompts first, and Guide last at its foot, Chat the switch above', async () => {
    await render();
    // With the new Chat on, Chat is a mode beside the logo, not a row (the redesign).
    expect(container.querySelector('[data-mode="chat"]')?.getAttribute('href')).toBe(
      '/dashboard/chat',
    );
    // Visibility, the area shown, with its pages open under it (owner, 2026-12-16).
    expect(rows()).toEqual([
      '# Execution',
      'Action Center',
      'Content',
      'Influencers',
      'Audit',
      '# Analytics & Data',
      'Prompts',
      'Visibility',
      'Overview',
      'Mentions',
      'Citations',
      'Competitors',
      'AI Traffic & Revenue',
      'Reports',
      'Dashboards',
      'Chat',
      'Integrations',
      'MCP',
      'Guide',
    ]);
    expect(container.textContent).not.toContain('More');
    // Agent Center is no item of its own: Agents is the Action Center's tab (ActionCenterTabs).
    expect(container.textContent).not.toContain('Agent Center');
    expect(link('/dashboard/agents')).toBeNull();
    expect(link('/dashboard/action-center/today')).toBeNull();
  });

  it('shows Dashboards under Reports, closing ANALYTICS', async () => {
    await render();
    const all = rows();
    expect(all.indexOf('Dashboards')).toBe(all.indexOf('Reports') + 1);
    expect(all.indexOf('Chat')).toBe(all.indexOf('Dashboards') + 1);
    expect(link('/dashboard/reports')?.closest('nav')).not.toBeNull();
  });

  /** The rows at the foot, top to bottom. */
  const foot = () => [...container.querySelectorAll('[data-menu-group="foot"] > [data-nav-item]')];

  it('shows Chat, Integrations and MCP at the foot, then Guide in gold', async () => {
    await render();
    const guide = link('/dashboard/guide');
    const chat = container.querySelector('a[data-nav-foot][href="/dashboard/chat"]');
    expect(guide?.closest('nav')).toBeNull();
    expect(guide?.className).toContain('bg-gold/15');
    expect(chat?.className).not.toContain('bg-gold/15');
    const integrations = container.querySelector(
      'a[data-nav-foot][href="/dashboard/settings/integrations"]',
    );
    expect(foot()).toEqual([
      chat,
      integrations,
      container.querySelector('[data-action="connect-ai-apps.open"]'),
      guide,
    ]);
  });

  it('leaves Chat off the foot when it is off the menu', async () => {
    await render({ hidden: ['agent'] });
    expect(link('/dashboard/chat')).toBeNull();
    expect(foot()[0]).toBe(
      container.querySelector('a[data-nav-foot][href="/dashboard/settings/integrations"]'),
    );
  });

  it('keeps Ads after AI Traffic & Revenue, Reports and Dashboards after it, with its New pill, only with Ads on', async () => {
    await render({ ads: true });
    const all = rows();
    expect(all.indexOf('Ads')).toBe(all.indexOf('AI Traffic & Revenue') + 1);
    expect(all.indexOf('Reports')).toBe(all.indexOf('Ads') + 1);
    expect(all.indexOf('Dashboards')).toBe(all.indexOf('Reports') + 1);
    expect(link('/dashboard/ads')?.querySelector('[data-slot="new-pill"]')?.textContent).toBe(
      'New',
    );
    await render({ ads: false });
    expect(link('/dashboard/ads')).toBeNull();
  });

  it('keeps the Action Center one link without the new Chat too, Chat the first row then', async () => {
    await render({ chatAgentic: false });
    const all = rows();
    expect(all[0]).toBe('Chat');
    expect(container.querySelector('[data-mode]')).toBeNull();
    const at = all.indexOf('Action Center');
    expect(all.slice(at - 1, at + 2)).toEqual(['# Execution', 'Action Center', 'Content']);
    expect(link('/dashboard/action-center')?.dataset.navItem).toBe('link');
    expect(link('/dashboard/agents')).toBeNull();
  });

  it('counts Agents off the menu when its section is, the Action Center staying', async () => {
    await render({ hidden: ['agents'] });
    expect(link('/dashboard/action-center')).not.toBeNull();
    expect(container.textContent).toContain('1 section off your menu.');
  });

  it('never takes the Action Center off a menu, and drops a group all off it', async () => {
    await render({
      hidden: [
        'agents',
        'content',
        'audit',
        'reports',
        'prompts',
        'insights',
        'mentions',
        'citations',
        'shopping',
        'competitors',
        'traffic',
        'dashboards',
      ],
    });
    // Execution keeps the Action Center, so its title stays; Analytics goes.
    expect(groupHeader('Analytics')).toBeNull();
    expect(groupHeader('Execution')).not.toBeNull();
    expect(link('/dashboard/action-center')).not.toBeNull();
    expect(link('/dashboard/content')).toBeNull();
  });

  it('locks Chat and AI Referral Traffic with the plan they need, the Action Center open', async () => {
    gate.isCloud = true;
    gate.features = ['basic_insights', 'content_optimization', 'competitor_tracking'];
    await render();
    expect(link('/dashboard/chat')).toBeNull();
    // Locked items show the plan they need, with the crown.
    expect(container.textContent).toContain('ChatGrowth');
    expect(container.textContent).toContain('AI Traffic & RevenueGrowth');
    const locked = [...container.querySelectorAll('aside span.cursor-not-allowed')];
    expect(locked.map((el) => el.querySelector('[data-slot="badge"]')?.textContent)).toEqual([
      'Growth',
      'Growth',
    ]);
    for (const el of locked) expect(el.querySelector('[data-slot="badge"] svg')).not.toBeNull();
    expect(link('/dashboard/action-center')).not.toBeNull();
  });

  it('opens the Action Center on each of its pages, the page shown its entry: Agents’ too, and KPIs Actions’', async () => {
    for (const [path, entry] of [
      ['/dashboard/action-center/today', '/dashboard/action-center/today'],
      ['/dashboard/action-center/signals', '/dashboard/action-center/signals'],
      ['/dashboard/agents/new', '/dashboard/agents'],
      ['/dashboard/action-center/playbook', '/dashboard/action-center/today'],
      ['/dashboard/action-center/actions', '/dashboard/action-center/today'],
      ['/dashboard/action-center/kpis', '/dashboard/action-center/today'],
    ]) {
      nav.pathname = path;
      await render();
      expect(
        [...container.querySelectorAll('[aria-current="page"]')].map((a) => a.getAttribute('href')),
        path,
      ).toEqual([entry]);
      // The area keeps the current page's words, without its card.
      expect(link('/dashboard/action-center')!.firstElementChild!.className, path).toContain(
        'font-semibold',
      );
    }
  });

  it('shows no count beside Prompts, and reads none', async () => {
    await render();
    expect(getTrackedPromptCount).not.toHaveBeenCalled();
    expect(link('/dashboard/prompts')?.textContent).toBe('Prompts');
  });

  it('moves between the links with the up and down arrows, to Guide at the foot', async () => {
    await render();
    const press = (key: string) =>
      act(async () => {
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
      });
    link('/dashboard/audit')!.focus();
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('href')).toBe('/dashboard/prompts');
    await press('ArrowUp');
    await press('ArrowUp');
    await press('ArrowUp');
    expect(document.activeElement?.getAttribute('href')).toBe('/dashboard/content');
    container.querySelector<HTMLElement>('a[data-nav-foot][href="/dashboard/chat"]')!.focus();
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('href')).toBe('/dashboard/settings/integrations');
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('data-action')).toBe('connect-ai-apps.open');
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('href')).toBe('/dashboard/guide');
    // The last stays where it is.
    await press('ArrowDown');
    expect(document.activeElement?.getAttribute('href')).toBe('/dashboard/guide');
  });

  it('collapses to icons, the Action Center one link, and opens on hover', async () => {
    vi.useFakeTimers();
    useSidebarStore.setState({ isCollapsed: true });
    await render();
    const aside = container.querySelector('aside')!;
    expect(aside.className).toContain('w-16');
    expect(groupHeader('More')).toBeNull();
    expect(
      link('/dashboard/action-center')!.querySelector('[title="Action Center"]'),
    ).not.toBeNull();

    await act(async () => {
      aside.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: null }));
    });
    // It opens once the pointer rests on it (300 ms, UX audit CH-01).
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(aside.className).toContain('w-60');
    expect(link('/dashboard/action-center')?.textContent).toBe('Action Center');
    expect(link('/dashboard/action-center/today')).toBeNull();
  });

  it('lists the icons alone in the same order, Execution before Analytics', async () => {
    useSidebarStore.setState({ isCollapsed: true });
    await render();
    expect(groupHeader('Analytics')).toBeNull();
    const icons = [...container.querySelectorAll<HTMLAnchorElement>('a[data-nav-item="link"]')].map(
      (a) => a.getAttribute('href'),
    );
    expect(icons).toEqual([
      '/dashboard/action-center',
      '/dashboard/content',
      '/dashboard/influencers',
      '/dashboard/audit',
      '/dashboard/prompts',
      '/dashboard/insights',
      '/dashboard/competitors',
      '/dashboard/traffic',
      '/dashboard/reports',
      '/dashboard/dashboards',
      '/dashboard/chat',
      '/dashboard/settings/integrations',
      '/dashboard/guide',
    ]);
  });

  it('is pinned open or closed with the button at its foot, as before', async () => {
    await render();
    const pin = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse sidebar"]',
    )!;
    await act(async () => pin.click());
    expect(useSidebarStore.getState().isCollapsed).toBe(true);
    expect(container.querySelector('aside')?.className).toContain('w-16');
  });
});

describe('the mobile menu', () => {
  it('lists the same menu in the same order, the Action Center’s tabs under it', async () => {
    await render({ mobile: true, ads: true });
    const trigger = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle navigation menu"]',
    )!;
    await act(async () => trigger.click());
    const hrefs = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    const at = (href: string) => hrefs.indexOf(href);
    // The menu's items, top to bottom, as the sidebar lists them.
    const items = [
      '/dashboard/chat',
      '/dashboard/action-center',
      '/dashboard/content',
      '/dashboard/audit',
      '/dashboard/prompts',
      '/dashboard/insights',
      '/dashboard/competitors',
      '/dashboard/traffic',
      '/dashboard/ads',
      '/dashboard/reports',
      '/dashboard/dashboards',
      '/dashboard/guide',
    ];
    const positions = items.map(at);
    expect(positions.every((p) => p > -1)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(
      hrefs.slice(at('/dashboard/action-center') + 1, at('/dashboard/action-center') + 4),
    ).toEqual([
      '/dashboard/action-center/today',
      '/dashboard/action-center/signals',
      '/dashboard/agents',
    ]);
    expect(document.body.textContent).not.toContain('Agent Center');
  });
});
