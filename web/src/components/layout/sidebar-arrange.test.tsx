import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { EMPTY_LAYOUT, type MenuLayout } from '@/lib/menu-layout';

/** A person's own menu: rows moved within their group, hidden, and put back. */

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
vi.mock('@/lib/actions/prompt', () => ({ getTrackedPromptCount: async () => 12 }));
const saveMenuLayout = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/menu-layout', () => ({ saveMenuLayout }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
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
const { MenuLayoutProvider } = await import('@/components/providers/menu-layout-provider');
const { HiddenPageNote } = await import('./hidden-page-note');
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
  saveMenuLayout.mockReset().mockResolvedValue({ ok: true });
  toast.mockClear();
  toast.error.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

async function render(
  initial: MenuLayout = EMPTY_LAYOUT,
  {
    off = [],
    mobile = false,
    edit = true,
  }: { off?: string[]; mobile?: boolean; edit?: boolean } = {},
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChatAgenticProvider enabled>
          <MenuAccessProvider hidden={off} canManageMenus={false}>
            <MenuLayoutProvider initial={initial}>
              {mobile ? <MobileNav /> : <Sidebar />}
              <HiddenPageNote />
            </MenuLayoutProvider>
          </MenuAccessProvider>
        </ChatAgenticProvider>
      </NextIntlClientProvider>,
    );
  });
  const button = container.querySelector('[data-action="menu.edit"]');
  if (edit && button) await click(button);
}

const row = (id: string) => container.querySelector<HTMLElement>(`[data-menu-row="${id}"]`);
const tool = (id: string, action: string) =>
  row(id)!.querySelector<HTMLButtonElement>(`[data-action="menu.${action}"]`)!;
const names = (group: string) =>
  [...container.querySelectorAll<HTMLElement>(`[data-menu-group="${group}"]`)].map(
    (el) => el.querySelector('.truncate')!.textContent,
  );
const click = (el: Element) =>
  act(async () => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const kept = () => saveMenuLayout.mock.lastCall?.[0] as MenuLayout;

describe("a person's own menu", () => {
  it('shows the grips and eyes only while the menu is being edited', async () => {
    await render(EMPTY_LAYOUT, { edit: false });
    const tools = () => container.querySelectorAll('[data-slot="menu-row-tools"]').length;
    const button = () => container.querySelector('[data-action="menu.edit"]')!;
    expect(tools()).toBe(0);
    expect(button().getAttribute('aria-label')).toBe('Edit menu');
    await click(button());
    expect(tools()).toBe(container.querySelectorAll('[data-menu-row]').length);
    await click(container.querySelector('[data-slot="menu-editing"] button')!);
    expect(tools()).toBe(0);
    expect(button().getAttribute('aria-pressed')).toBe('false');
  });

  it('hides an area, an area’s page and a row at the foot, and lists them behind one button', async () => {
    await render();
    expect(container.querySelector('[data-action="menu.hidden"]')).toBeNull();
    await click(tool('/dashboard/reports', 'hide'));
    await click(tool('/dashboard/insights>/dashboard/citations', 'hide'));
    await click(tool('/dashboard/settings/integrations', 'hide'));
    expect(names('Analytics')).not.toContain('Reports');
    expect(names('/dashboard/insights')).toEqual(['Overview', 'Mentions']);
    expect(names('foot')).toEqual(['Chat', 'MCP', 'Guide']);
    expect(kept().hidden).toHaveLength(3);
    const button = container.querySelector('[data-action="menu.hidden"]')!;
    expect(button.textContent).toBe('Hidden3');
    await click(button);
    const list = container.querySelector('[data-slot="hidden-rows"] ul')!;
    expect([...list.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/dashboard/citations',
      '/dashboard/reports',
      '/dashboard/settings/integrations',
    ]);
    await click(list.querySelector('[data-action="menu.show"]')!);
    expect(names('/dashboard/insights')).toEqual(['Overview', 'Mentions', 'Citations']);
    await click(container.querySelector('[data-action="menu.show_all"]')!);
    expect(kept()).toEqual(EMPTY_LAYOUT);
    expect(container.querySelector('[data-action="menu.hidden"]')).toBeNull();
  });

  it('brings a row straight back with Undo', async () => {
    await render();
    await click(tool('/dashboard/reports', 'hide'));
    const [said, { action }] = toast.mock.lastCall as [string, { action: { onClick: () => void } }];
    expect(said).toBe('Reports is hidden from your menu');
    await act(async () => action.onClick());
    expect(names('Analytics')).toContain('Reports');
    expect(kept()).toEqual(EMPTY_LAYOUT);
  });

  it('moves a row with the arrow keys, past a hidden one, and keeps the focus on it', async () => {
    await render({ order: {}, hidden: ['/dashboard/competitors'] });
    const grip = () => tool('/dashboard/traffic', 'move');
    grip().focus();
    await act(async () =>
      grip().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })),
    );
    expect(names('Analytics').slice(0, 3)).toEqual([
      'Prompts',
      'AI Traffic & Revenue',
      'Visibility',
    ]);
    expect(document.activeElement).toBe(grip());
  });

  it('moves a row dropped on another of its group, and Escape leaves it', async () => {
    await render();
    const shown = [...container.querySelectorAll<HTMLElement>('[data-menu-group="foot"]')];
    shown.forEach((el, i) => {
      el.getBoundingClientRect = () => ({ top: i * 30, height: 30 }) as DOMRect;
    });
    const drag = async (end: () => void) => {
      const grip = tool('/dashboard/chat', 'move');
      await act(async () => {
        grip.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        document.dispatchEvent(new MouseEvent('pointermove', { clientY: 80 }));
      });
      expect(row('connect-ai-apps')!.dataset.drop).toBe('after');
      await act(async () => end());
      expect(container.querySelector('[data-drop], [data-dragging]')).toBeNull();
    };
    await drag(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(saveMenuLayout).not.toHaveBeenCalled();
    await drag(() => document.dispatchEvent(new MouseEvent('pointerup')));
    expect(names('foot')).toEqual(['Integrations', 'MCP', 'Chat', 'Guide']);
  });

  it('sends only the latest of the changes made while a save is on its way', async () => {
    let done!: (answer: { ok: boolean }) => void;
    saveMenuLayout.mockImplementationOnce(() => new Promise((resolve) => (done = resolve)));
    await render();
    await click(tool('/dashboard/reports', 'hide'));
    await click(tool('/dashboard/dashboards', 'hide'));
    await click(tool('/dashboard/competitors', 'hide'));
    expect(saveMenuLayout).toHaveBeenCalledTimes(1);
    await act(async () => done({ ok: true }));
    expect(saveMenuLayout).toHaveBeenCalledTimes(2);
    expect(kept().hidden).toHaveLength(3);
  });

  it('goes back to what is kept when a change could not be saved', async () => {
    saveMenuLayout.mockResolvedValue({ ok: false });
    await render();
    await click(tool('/dashboard/reports', 'hide'));
    expect(names('Analytics')).toContain('Reports');
    expect(toast.error).toHaveBeenCalled();
  });

  it('opens an area on its first page left when its own is hidden', async () => {
    await render({ order: {}, hidden: ['/dashboard/insights>/dashboard/insights'] });
    expect(row('/dashboard/insights')!.querySelector('a')!.getAttribute('href')).toBe(
      '/dashboard/mentions',
    );
  });

  it('says on a hidden page that it is, and puts it back', async () => {
    await render({ order: {}, hidden: ['/dashboard/insights'] });
    const note = container.querySelector('[data-slot="hidden-page-note"]')!;
    expect(note.textContent).toContain('hidden from your menu');
    await click(note.querySelector('button')!);
    expect(names('Analytics')[1]).toBe('Visibility');
    expect(container.querySelector('[data-slot="hidden-page-note"]')).toBeNull();
  });

  it('never lists what menu access takes off, and has no controls as icons alone', async () => {
    await render({ order: {}, hidden: ['/dashboard/reports'] }, { off: ['reports'] });
    expect(container.querySelector('[data-action="menu.hidden"]')).toBeNull();
    await act(async () => useSidebarStore.setState({ isCollapsed: true }));
    expect(container.querySelector('[data-slot="menu-row-tools"]')).toBeNull();
    expect(container.querySelector('[data-action="menu.edit"]')).toBeNull();
  });

  const titles = () =>
    [...container.querySelectorAll('[data-nav-group]')].map((el) =>
      el.getAttribute('data-nav-group'),
    );

  it('moves a titled group with all it holds, and keeps the focus on it', async () => {
    await render();
    const grip = () => tool('Analytics', 'move');
    grip().focus();
    await act(async () =>
      grip().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })),
    );
    expect(titles()).toEqual(['Analytics', 'Execution']);
    expect(kept().order.sections).toEqual(['Analytics', 'Execution']);
    expect(row('Analytics')!.querySelector('[data-menu-row="/dashboard/prompts"]')).not.toBeNull();
    expect(document.activeElement).toBe(grip());
  });

  it('hides a titled group with all it holds; its pages open from the Hidden list', async () => {
    await render();
    await click(tool('Analytics', 'hide'));
    expect(titles()).toEqual(['Execution']);
    expect(row('/dashboard/insights')).toBeNull();
    const button = container.querySelector('[data-action="menu.hidden"]')!;
    expect(button.textContent).toBe('Hidden1');
    await click(button);
    const list = container.querySelector('[data-slot="hidden-rows"] ul')!;
    expect(list.querySelector('a[href="/dashboard/insights"]')).not.toBeNull();
    // On one of its pages: the note puts the whole group back.
    await click(container.querySelector('[data-slot="hidden-page-note"] button')!);
    expect(titles()).toEqual(['Execution', 'Analytics']);
    expect(kept()).toEqual(EMPTY_LAYOUT);
  });

  it('is the same on the phone, with its Hidden list', async () => {
    await render(
      {
        order: { Analytics: ['/dashboard/reports', '/dashboard/insights'] },
        hidden: ['/dashboard/prompts'],
      },
      { mobile: true },
    );
    await click(container.querySelector('[aria-label="Toggle navigation menu"]')!);
    const nav = document.querySelector('[data-slot="sheet-content"]')!;
    const links = [...nav.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));
    expect(links.indexOf('/dashboard/reports')).toBeLessThan(links.indexOf('/dashboard/insights'));
    expect(links).not.toContain('/dashboard/prompts');
    expect(nav.querySelector('[data-action="menu.hidden"]')!.textContent).toBe('Hidden1');
  });
});
