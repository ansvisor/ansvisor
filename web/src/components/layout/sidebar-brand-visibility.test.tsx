import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * The left menu's Visibility item (the owner's mockup), on the real menu:
 * one link, current on each of its tabs' pages. Overview, Mentions and
 * Citations are the tabs on its page (BrandVisibilityTabs), which keep the
 * filters they share (brand-visibility/shell.test.tsx).
 */

// Settings' dots, for the sidebar's Settings menu: a server read, none here.
vi.mock('@/lib/actions/settings-state', () => ({ getSettingsState: async () => null }));
vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span data-image={alt} />,
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
const nav = vi.hoisted(() => ({ pathname: '/dashboard/action-center', push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push, prefetch: vi.fn() }),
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

// Where Visibility was left last is kept here (lib/visibility-address).
const session = new Map<string, string>();
Object.defineProperty(window, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => void session.set(key, String(value)),
    removeItem: (key: string) => void session.delete(key),
    clear: () => session.clear(),
  },
});

const { Sidebar } = await import('./sidebar');
const { MobileNav } = await import('./mobile-nav');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');
const { useSidebarStore } = await import('@/stores/use-sidebar-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

async function render(path: string, hidden: string[] = []) {
  const [pathname] = path.split('?');
  nav.pathname = pathname;
  window.history.replaceState(null, '', path);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MenuAccessProvider hidden={hidden} canManageMenus={false}>
          <Sidebar />
        </MenuAccessProvider>
      </NextIntlClientProvider>,
    );
  });
}

/** The menu's Visibility item: one link, found by its name. */
const visibility = () =>
  [...container.querySelectorAll<HTMLAnchorElement>('a[data-nav-item="link"]')].find(
    (a) => a.querySelector('.truncate')?.textContent === 'Visibility',
  ) ?? null;
const hrefs = () =>
  [...container.querySelectorAll<HTMLAnchorElement>('a[data-nav-item]')].map((a) =>
    a.getAttribute('href'),
  );

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  useSidebarStore.setState({ isCollapsed: false });
  stored.clear();
  session.clear();
  nav.push.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

describe('the Visibility item', () => {
  it('is the first link under ANALYTICS, before Prompts, to Overview', async () => {
    await render('/dashboard/action-center');
    expect(visibility()?.getAttribute('href')).toBe('/dashboard/insights');
    expect(visibility()?.textContent).toBe('Visibility');
    expect(hrefs().indexOf('/dashboard/prompts')).toBe(hrefs().indexOf('/dashboard/insights') + 1);
  });

  it('opens Visibility again from another page where it was left in this browser tab', async () => {
    session.set(
      'ansvisor.visibility-address',
      JSON.stringify({ tab: 'overview', search: '?range=90d&stage=choose', brandId: null }),
    );
    await render('/dashboard/prompts');
    expect(visibility()?.getAttribute('href')).toBe('/dashboard/insights?range=90d&stage=choose');

    // Left on Mentions: the Overview opens on the range it had there.
    session.set(
      'ansvisor.visibility-address',
      JSON.stringify({ tab: 'mentions', search: '?range=7d', brandId: null }),
    );
    await render('/dashboard/content');
    expect(visibility()?.getAttribute('href')).toBe('/dashboard/insights?range=7d');
  });

  it('has no entries for Mentions or Citations: they are tabs on its page', async () => {
    await render('/dashboard/mentions');
    // BrandVisibilityTabs lists them (brand-visibility/shell.test.tsx).
    expect(container.querySelectorAll('a[href^="/dashboard/insights"]')).toHaveLength(1);
    expect(container.querySelector('a[href^="/dashboard/mentions"]')).toBeNull();
    expect(container.querySelector('a[href^="/dashboard/citations"]')).toBeNull();
    expect(container.querySelector('a[href^="/dashboard/shopping"]')).toBeNull();
  });

  it('is the current item on each of its tabs’ pages, and only it', async () => {
    for (const path of [
      '/dashboard/insights',
      '/dashboard/mentions',
      '/dashboard/citations',
      '/dashboard/shopping',
    ]) {
      await render(path);
      expect(visibility()?.getAttribute('aria-current'), path).toBe('page');
      expect(container.querySelectorAll('[aria-current="page"]'), path).toHaveLength(1);
    }
  });

  it('links to the first of its pages the viewer’s menu keeps (menu access), and goes with all four off', async () => {
    await render('/dashboard/citations', ['insights', 'insights-lost', 'mentions']);
    expect(visibility()?.getAttribute('href')).toBe('/dashboard/citations');
    expect(visibility()?.getAttribute('aria-current')).toBe('page');
    // With the Overview off, Lost this week is its first page.
    await render('/dashboard/citations', ['insights']);
    expect(visibility()?.getAttribute('href')).toBe('/dashboard/insights/lost');

    await render('/dashboard/action-center', [
      'insights',
      'insights-lost',
      'mentions',
      'citations',
    ]);
    expect(visibility()).toBeNull();
    expect(container.textContent).not.toContain('Visibility');
  });
});

describe('the mobile menu', () => {
  it('lists Brand Visibility’s tabs under it, keeping the shared filters', async () => {
    nav.pathname = '/dashboard/mentions';
    window.history.replaceState(null, '', '/dashboard/mentions?range=7d&topic=t1');
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <MenuAccessProvider hidden={[]} canManageMenus={false}>
            <MobileNav />
          </MenuAccessProvider>
        </NextIntlClientProvider>,
      );
    });
    const toggle = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle navigation menu"]',
    )!;
    await act(async () => toggle.click());
    const hrefs = [...document.querySelectorAll<HTMLAnchorElement>('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs).toContain('/dashboard/insights?range=7d&topic=t1');
    expect(hrefs).toContain('/dashboard/mentions?range=7d&topic=t1');
    expect(hrefs).toContain('/dashboard/citations?preset=7d&topic=t1');
    // No Mentions or Citations items of their own.
    expect(hrefs.filter((href) => href?.startsWith('/dashboard/mentions'))).toHaveLength(1);
    act(() => root.unmount());
    root = createRoot(container);
    document.body.innerHTML = '';
    document.body.appendChild(container);
  });
});
