import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from 'next-themes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { ChatAgenticProvider } from '@/components/providers/chat-agentic-provider';
import { MenuAccessProvider } from '@/components/providers/menu-access-provider';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { useSidebarStore } from '@/stores/use-sidebar-store';

/**
 * Settings › Appearance (the redesign, 2026-11-30): the theme is the sidebar's
 * sun/moon setting and the sidebar is its pin, each in step with the other,
 * and Open Ansvisor in is kept on the person while the new Chat is on.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const prefs = vi.hoisted(() => ({
  getOpenIn: vi.fn(),
  saveOpenIn: vi.fn(),
}));
vi.mock('@/lib/actions/chat-prefs', () => prefs);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { AppearanceSection } = await import('./appearance-section');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.documentElement.className = '';
  // next-themes asks the device for System.
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  })) as unknown as typeof window.matchMedia;
  useSidebarStore.setState({ isCollapsed: true });
  prefs.getOpenIn.mockResolvedValue('workspace');
  prefs.saveOpenIn.mockResolvedValue({ ok: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render({
  chatOn = false,
  hidden = [] as string[],
}: { chatOn?: boolean; hidden?: string[] } = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
          <ChatAgenticProvider enabled={chatOn}>
            <MenuAccessProvider hidden={hidden} canManageMenus={false}>
              <AppearanceSection />
              {/* The sidebar's sun/moon button, beside the page. */}
              <ThemeToggle />
            </MenuAccessProvider>
          </ChatAgenticProvider>
        </ThemeProvider>
      </NextIntlClientProvider>,
    );
  });
}

const radio = (name: string, value: string) =>
  container.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!;
const checked = (name: string) =>
  container.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? null;
const toggle = () => container.querySelector<HTMLButtonElement>('button[aria-label^="Switch"]')!;
async function click(element: HTMLElement) {
  await act(async () => element.click());
}

describe('AppearanceSection', () => {
  it('offers System, Light and Dark, each with a picture, and marks the theme in use', async () => {
    await render();
    const cards = [...container.querySelectorAll('[data-slot="appearance-theme"] label')];
    // System says what it does in words (owner, 1 Dec 2026).
    expect(cards.map((card) => card.textContent)).toEqual([
      "SystemFollows your computer's setting",
      'Light',
      'Dark',
    ]);
    // Each picture is drawn in its own theme's tokens.
    expect(cards[0].querySelectorAll('.light, .dark')).toHaveLength(2);
    expect(cards[1].querySelector('.light')).not.toBeNull();
    expect(cards[2].querySelector('.dark')).not.toBeNull();
    expect(checked('appearance-theme')).toBe('light');
  });

  it('keeps the theme in step with the sidebar’s sun/moon button, both ways', async () => {
    await render();
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark mode');
    // The sidebar's button: Appearance shows Dark.
    await click(toggle());
    expect(checked('appearance-theme')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    // Appearance: the button shows light, and offers dark again.
    await click(radio('appearance-theme', 'light'));
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark mode');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    // System follows the device (light here), kept as System.
    await click(radio('appearance-theme', 'system'));
    expect(checked('appearance-theme')).toBe('system');
    expect(window.localStorage.getItem('theme')).toBe('system');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark mode');
  });

  it('keeps the sidebar in step with the pin, both ways', async () => {
    await render();
    expect(checked('appearance-sidebar')).toBe('auto-hide');
    await click(radio('appearance-sidebar', 'keep-open'));
    expect(useSidebarStore.getState().isCollapsed).toBe(false);
    // The pin button at the bottom of the menu.
    await act(async () => useSidebarStore.getState().toggleCollapse());
    expect(checked('appearance-sidebar')).toBe('auto-hide');
    await act(async () => useSidebarStore.getState().toggleCollapse());
    expect(checked('appearance-sidebar')).toBe('keep-open');
  });

  it('leaves Open Ansvisor in out while the new Chat is off, or Chat is off the menu', async () => {
    await render();
    expect(container.querySelector('[data-slot="appearance-open-in"]')).toBeNull();
    expect(prefs.getOpenIn).not.toHaveBeenCalled();
    await render({ chatOn: true, hidden: ['agent'] });
    expect(container.querySelector('[data-slot="appearance-open-in"]')).toBeNull();
  });

  it('shows where a sign-in opens and saves a pick on the person', async () => {
    await render({ chatOn: true });
    const card = container.querySelector('[data-slot="appearance-open-in"]')!;
    expect(card.textContent).toContain('Open Ansvisor in');
    expect(card.textContent).toContain('Where you land after signing in.');
    expect(
      [...card.querySelectorAll('input[name="appearance-open-in"]')].map(
        (input) => input.parentElement?.textContent,
      ),
    ).toEqual(['Chat', 'Workspace', 'Last used']);
    expect(checked('appearance-open-in')).toBe('workspace');
    await click(radio('appearance-open-in', 'chat'));
    expect(prefs.saveOpenIn).toHaveBeenCalledWith('chat');
    expect(checked('appearance-open-in')).toBe('chat');
    expect(toast.success).toHaveBeenCalledWith('Saved for your next sign-in');
  });

  it('puts the choice back when it isn’t saved, and hides it when the server says Chat is off', async () => {
    prefs.saveOpenIn.mockResolvedValue({ ok: false });
    await render({ chatOn: true });
    await click(radio('appearance-open-in', 'last'));
    expect(checked('appearance-open-in')).toBe('workspace');
    expect(toast.error).toHaveBeenCalledWith('Couldn’t save it. Try again.');

    act(() => root.unmount());
    root = createRoot(container);
    prefs.getOpenIn.mockResolvedValue(null);
    await render({ chatOn: true });
    expect(container.querySelector('[data-slot="appearance-open-in"]')).toBeNull();
  });
});
