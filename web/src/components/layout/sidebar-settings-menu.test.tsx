import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { SettingsState } from '@/lib/settings-dots';

/**
 * The sidebar on Settings' addresses (the redesign, 2026-11-30): Settings'
 * sections in place of the areas, in four groups with an icon each, the
 * gates, dots, "New" and the access requests' count the page's own list had,
 * the section shown marked, "‹ Settings" back to the home on top, no search,
 * and the bottom row, the account and the mode switch kept.
 */

vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span data-image={alt} />,
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
const nav = vi.hoisted(() => ({ pathname: '/dashboard/settings/billing' }));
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
vi.mock('@/lib/actions/prompt', () => ({ getTrackedPromptCount: vi.fn(async () => 0) }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: () => true, requiredPlanFor: () => null, isCloud: false }),
}));
vi.mock('@/hooks/use-agent-key-status', () => ({ useAgentKeyStatus: () => 'configured' }));
vi.mock('@/lib/actions/chat-prefs', () => ({ saveChatMenuOpen: vi.fn(async () => ({})) }));
vi.mock('@/components/layout/brand-switcher', () => ({ BrandSwitcher: () => null }));
vi.mock('@/components/layout/user-profile-nav-item', () => ({
  UserProfileNavItem: () => <div data-slot="user-profile" />,
}));
// Background reads run at once here; in the browser they wait for idle.
vi.mock('@/lib/when-idle', () => ({
  whenIdle: (run: () => void) => {
    run();
    return () => {};
  },
}));
// Settings' dots, read for admins and managers.
let settingsState: SettingsState | null = null;
vi.mock('@/lib/actions/settings-state', () => ({ getSettingsState: async () => settingsState }));
vi.mock('@/lib/actions/user-brand-state', () => ({ markSeen: vi.fn(async () => ({ ok: true })) }));
// The plan's cloud flag: AI Providers and Billing are the cloud's.
const plan = vi.hoisted(() => ({ isCloud: true }));
vi.mock('@/components/providers/plan-provider', async (original) => ({
  ...(await original<typeof import('@/components/providers/plan-provider')>()),
  usePlanContext: () => ({
    isCloud: plan.isCloud,
    subscriptionStatus: 'active',
    trialEndsAt: null,
  }),
}));

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

const { Sidebar } = await import('./sidebar');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');
const { ChatAgenticProvider } = await import('@/components/providers/chat-agentic-provider');
const { RoleProvider } = await import('@/components/providers/role-provider');
const { useSidebarStore } = await import('@/stores/use-sidebar-store');
const { useSettingsNavStore } = await import('@/stores/use-settings-nav-store');
const { useSettingsStateStore } = await import('@/stores/use-settings-state-store');
const { useBrandStore } = await import('@/stores/use-brand-store');
const { SETTINGS_SECTIONS } =
  await import('@/app/[locale]/(dashboard)/dashboard/settings/_sections');
const { SETTINGS_NAV_GROUPS } = await import('@/components/settings/settings-nav');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  useSidebarStore.setState({ isCollapsed: false });
  useSettingsNavStore.setState({ active: null, pendingRequests: 0 });
  useSettingsStateStore.setState({ read: null, pending: null, opened: {} });
  useBrandStore.setState({ activeBrandId: null });
  nav.pathname = '/dashboard/settings/billing';
  plan.isCloud = true;
  settingsState = null;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render({
  chatOn = true,
  canManageMenus = true,
  role = 'admin' as 'admin' | 'manager' | 'analyst',
} = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <MenuAccessProvider hidden={[]} canManageMenus={canManageMenus}>
            <ChatAgenticProvider enabled={chatOn}>
              <Sidebar />
            </ChatAgenticProvider>
          </MenuAccessProvider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

const menu = () => container.querySelector<HTMLElement>('[data-slot="sidebar-settings-menu"]');
const items = () =>
  [...(menu()?.querySelectorAll<HTMLAnchorElement>('a[data-settings-section]') ?? [])].map((a) => [
    a.getAttribute('href'),
    a.textContent,
  ]);
const link = (section: string) =>
  menu()?.querySelector<HTMLAnchorElement>(`a[data-settings-section="${section}"]`) ?? null;

describe('the sidebar on Settings', () => {
  it('lists every section in its group, in order, each with an icon, in place of the areas', async () => {
    await render();
    const groups = [...menu()!.querySelectorAll('[data-settings-group]')].map((g) => [
      g.getAttribute('data-settings-group'),
      g.firstElementChild?.textContent,
    ]);
    expect(groups).toEqual([
      ['account', 'Account'],
      ['workspace', 'Workspace'],
      ['brandData', 'Brand & data'],
      ['chatApi', 'Chat & API'],
    ]);
    expect(items()).toEqual([
      ['/dashboard/settings/account', 'Profile'],
      ['/dashboard/settings/notifications', 'Notifications'],
      ['/dashboard/settings/language', 'Language & time'],
      ['/dashboard/settings/appearance', 'Appearance'],
      ['/dashboard/settings/organization', 'Organization'],
      ['/dashboard/settings/roles-access', 'Team & access'],
      ['/dashboard/settings/menu-access', 'Menu accessNew'],
      ['/dashboard/settings/activity-log', 'Activity log'],
      ['/dashboard/settings/billing', 'Plans & billing'],
      ['/dashboard/settings/brands', 'BrandsNew'],
      ['/dashboard/settings/integrations', 'Integrations'],
      ['/dashboard/settings/ai-providers', 'AI Providers'],
      ['/dashboard/settings/content', 'Content'],
      ['/dashboard/settings/white-label', 'White label'],
      ['/dashboard/settings/trash', 'Trash'],
      ['/dashboard/settings/chat', 'Chat'],
      ['/dashboard/settings/api-keys', 'MCP & API Keys'],
    ]);
    for (const a of menu()!.querySelectorAll('a[data-settings-section]')) {
      expect(a.querySelector('svg[data-nav-motion]')).not.toBeNull();
      expect(a.getAttribute('data-nav-item')).toBe('link');
    }
    // The areas' list is not there, nor a search box.
    expect(container.querySelector('a[href="/dashboard/action-center"]')).toBeNull();
    expect(container.querySelector('aside input')).toBeNull();
    expect(container.querySelector('aside [role="searchbox"]')).toBeNull();
  });

  it('puts every section of Settings in exactly one group', () => {
    const grouped = SETTINGS_NAV_GROUPS.flatMap((g) => g.sections);
    expect([...grouped].sort()).toEqual([...SETTINGS_SECTIONS].sort());
  });

  it('keeps the gates: Team without the new Chat, Menu access for who can change menus, the cloud’s own', async () => {
    await render({ chatOn: false, canManageMenus: false });
    const hrefs = items().map(([href]) => href);
    expect(hrefs).toContain('/dashboard/settings/team');
    expect(hrefs).not.toContain('/dashboard/settings/roles-access');
    expect(hrefs).not.toContain('/dashboard/settings/chat');
    expect(hrefs).not.toContain('/dashboard/settings/menu-access');
    expect(link('team')?.textContent).toBe('Team');

    act(() => root.unmount());
    root = createRoot(container);
    plan.isCloud = false;
    await render();
    const selfHost = items().map(([href]) => href);
    expect(selfHost).not.toContain('/dashboard/settings/billing');
    expect(selfHost).not.toContain('/dashboard/settings/ai-providers');
    // The activity log is the Admins' (00602), on every plan: the page shows the lock.
    expect(selfHost).toContain('/dashboard/settings/activity-log');

    act(() => root.unmount());
    root = createRoot(container);
    await render({ role: 'manager' });
    expect(items().map(([href]) => href)).not.toContain('/dashboard/settings/activity-log');
  });

  it("marks Brands on a brand's own settings page (Settings › Brands › a brand)", async () => {
    nav.pathname = '/dashboard/settings/brands/b1';
    await render();
    expect(link('brands')?.getAttribute('aria-current')).toBe('page');
    expect(link('billing')?.getAttribute('aria-current')).toBeNull();
  });

  it('marks the section shown, from the address, then as the page says', async () => {
    await render();
    expect(link('billing')?.getAttribute('aria-current')).toBe('page');
    expect(menu()!.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    // The page moved the address in place (an in-page jump): the menu follows.
    await act(async () => useSettingsNavStore.setState({ active: 'menu-access' }));
    expect(link('menu-access')?.getAttribute('aria-current')).toBe('page');
    expect(link('billing')?.getAttribute('aria-current')).toBeNull();
  });

  it("marks Integrations at the menu's foot while Settings shows it, from the address, then as the page says", async () => {
    const foot = () =>
      container.querySelector('a[data-nav-foot][href="/dashboard/settings/integrations"]');
    await render({ role: 'analyst' });
    expect(foot()?.getAttribute('aria-current')).toBeNull();
    nav.pathname = '/dashboard/settings/integrations';
    await render({ role: 'analyst' });
    expect(foot()?.getAttribute('aria-current')).toBe('page');
    expect(link('integrations')?.getAttribute('aria-current')).toBe('page');
    // The sign-in windows return to /dashboard/settings?tab=integrations.
    nav.pathname = '/dashboard/settings';
    await render({ role: 'analyst' });
    expect(foot()?.getAttribute('aria-current')).toBeNull();
    await act(async () => useSettingsNavStore.setState({ active: 'integrations' }));
    expect(foot()?.getAttribute('aria-current')).toBe('page');
  });

  it('names each of the Account group’s pages with its own icon and the menu’s motion', async () => {
    await render();
    const icon = (section: string) => link(section)?.querySelector('svg[data-nav-motion]');
    expect(icon('language')?.getAttribute('data-nav-motion')).toBe('lift');
    expect(icon('language')?.getAttribute('class')).toContain('lucide-languages');
    expect(icon('appearance')?.getAttribute('data-nav-motion')).toBe('lift');
    expect(icon('appearance')?.getAttribute('class')).toContain('lucide-sun-moon');
  });

  it('opens Account (Profile) on /dashboard/settings with no section named', async () => {
    nav.pathname = '/dashboard/settings';
    await render();
    expect(link('account')?.getAttribute('aria-current')).toBe('page');
  });

  it('heads the menu with ‹ Back to Workspace, back to the person’s home', async () => {
    await render();
    const back = container.querySelector<HTMLAnchorElement>('[data-slot="settings-back"]')!;
    expect(back.getAttribute('href')).toBe('/dashboard');
    expect(back.textContent).toBe('Back to Workspace');
    expect(back.getAttribute('aria-label')).toBe('Leave Settings and go back to your home page');
  });

  it('shows the access requests waiting, and Settings’ dots, as the page did', async () => {
    useBrandStore.setState({ activeBrandId: '11111111-1111-4111-8111-111111111111' });
    settingsState = {
      joined: null,
      expiredInvites: 0,
      seatsFull: false,
      brokenIntegration: { provider: 'google-search-console', label: null },
      newIntegration: null,
      newClient: null,
    };
    useSettingsNavStore.setState({ pendingRequests: 3 });
    await render();
    expect(link('roles-access')?.textContent).toBe('Team & access3');
    expect(
      link('integrations')?.querySelector('[data-menu-dot]')?.getAttribute('data-menu-dot'),
    ).toBe('red');
  });

  it('keeps the account, with nothing to collapse, and shows neither mode as current', async () => {
    await render();
    expect(container.querySelector('[data-slot="user-profile"]')).not.toBeNull();
    // Always open on Settings: no collapse button there.
    expect(container.querySelector('button[aria-label="Collapse sidebar"]')).toBeNull();
    expect(container.querySelector('[data-mode="chat"]')?.getAttribute('aria-current')).toBeNull();
    expect(
      container.querySelector('[data-mode="workspace"]')?.getAttribute('aria-current'),
    ).toBeNull();
  });

  it('stays open with its sections named even when the sidebar is pinned closed', async () => {
    useSidebarStore.setState({ isCollapsed: true });
    await render();
    const back = container.querySelector('[data-slot="settings-back"]')!;
    expect(back.textContent).not.toBe('');
    expect(link('billing')?.textContent).toContain('Plans & billing');
    expect(menu()!.textContent).not.toBe('');
  });

  it('keeps its scrollbar in sight, where the areas show it only on hover (owner, 22 Dec 2026)', async () => {
    const bar = () => container.querySelector('[data-slot="scroll-area-scrollbar"]');
    await render();
    expect(bar()!.className).not.toContain('opacity-0');
    nav.pathname = '/dashboard/action-center';
    await render();
    expect(bar()!.className).toContain('opacity-0');
  });

  it('lists the areas again off Settings', async () => {
    nav.pathname = '/dashboard/action-center';
    await render();
    expect(menu()).toBeNull();
    expect(container.querySelector('[data-slot="settings-back"]')).toBeNull();
    expect(container.querySelector('[data-mode="workspace"]')?.getAttribute('aria-current')).toBe(
      'true',
    );
  });
});
