import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const nav = vi.hoisted(() => ({ pathname: '/dashboard/insights' }));
const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push, prefetch: vi.fn() }),
}));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: () => true, requiredPlanFor: () => null, isCloud: false }),
}));
const getPalettePrompts = vi.hoisted(() =>
  vi.fn(async (brandId: string) => [
    { id: 'p1', text: `Best running shoes (${brandId})` },
    { id: 'p2', text: 'Cheap hiking boots' },
  ]),
);
vi.mock('@/lib/actions/command-palette', () => ({ getPalettePrompts }));
vi.mock('@/config/dashboard', () => {
  const Icon = () => <svg />;
  return {
    dashboardNav: [
      {
        title: 'Analytics',
        items: [
          { title: 'Visibility', href: '/dashboard/insights', icon: Icon },
          {
            title: 'Prompts',
            href: '/dashboard/prompts',
            icon: Icon,
            children: [{ title: 'Tracked Prompts', href: '/dashboard/prompts/tracked' }],
          },
          { title: 'Mentions', href: '/dashboard/mentions', icon: Icon },
        ],
      },
    ],
  };
});

const { CommandPalette } = await import('./command-palette');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');
const { useBrandStore } = await import('@/stores/use-brand-store');

let container: HTMLDivElement;
let root: Root;

const BRAND_A = '11111111-1111-4111-8111-111111111111';
const BRAND_B = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  nav.pathname = '/dashboard/insights';
  push.mockClear();
  getPalettePrompts.mockClear();
  useBrandStore.setState({
    brands: [
      { id: BRAND_A, name: 'Acme', organizationId: 'o', slug: 'acme' },
      { id: BRAND_B, name: 'Bolt', organizationId: 'o', slug: 'bolt' },
    ] as never,
    activeBrandId: BRAND_A,
    loaded: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render(hidden: string[] = []) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MenuAccessProvider hidden={hidden} canManageMenus={false}>
          <button id="before">Before</button>
          <CommandPalette />
        </MenuAccessProvider>
      </NextIntlClientProvider>,
    ),
  );
}

async function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = window) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  });
}

/** Base UI moves the focus on its next frames. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

const input = () => document.querySelector<HTMLInputElement>('input[role="combobox"]');
const options = () =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((o) => o.textContent);
const selected = () =>
  document.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.textContent;

async function type(text: string) {
  const box = input()!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('CommandPalette', () => {
  it('opens on Ctrl+K with the menu’s pages and the brands, focus in the box', async () => {
    await render();
    expect(input()).toBeNull();
    await press('k', { ctrlKey: true });
    expect(input()).not.toBeNull();
    expect(document.activeElement).toBe(input());
    expect(options()).toEqual([
      'Visibility',
      'Prompts',
      'Prompts › Tracked Prompts',
      'Mentions',
      'Guide',
      'Integrations',
      'Acme' + messages.commandPalette.currentBrand,
      'Bolt',
    ]);
    // One read of the open brand's prompts; listed only once something is typed.
    expect(getPalettePrompts).toHaveBeenCalledTimes(1);
    expect(getPalettePrompts).toHaveBeenCalledWith(BRAND_A);
  });

  it('leaves out a page the person’s menu access hides', async () => {
    await render(['mentions']);
    await press('k', { metaKey: true });
    expect(options()).not.toContain('Mentions');
  });

  it('finds the open brand’s prompts by their words and opens one with Enter', async () => {
    await render();
    await press('k', { ctrlKey: true });
    await type('running');
    expect(options()).toEqual([`Best running shoes (${BRAND_A})`]);
    expect(document.querySelector('[role="status"]')?.textContent).toBe('1 result');
    await press('Enter', {}, input()!);
    expect(push).toHaveBeenCalledWith('/dashboard/prompts/p1');
  });

  it('moves with the arrow keys, wrapping around, and opens the page chosen', async () => {
    await render();
    await press('k', { ctrlKey: true });
    await type('prompts');
    expect(selected()).toBe('Prompts');
    await press('ArrowDown', {}, input()!);
    expect(selected()).toBe('Prompts › Tracked Prompts');
    expect(input()!.getAttribute('aria-activedescendant')).toBe(
      document.querySelector('[role="option"][aria-selected="true"]')!.id,
    );
    await press('ArrowDown', {}, input()!);
    expect(selected()).toBe('Prompts');
    await press('ArrowUp', {}, input()!);
    await press('Enter', {}, input()!);
    expect(push).toHaveBeenCalledWith('/dashboard/prompts/tracked');
  });

  it('switches brand from a brand’s page to the same page of the brand picked', async () => {
    nav.pathname = `/dashboard/settings/brands/${BRAND_A}`;
    await render();
    await press('k', { ctrlKey: true });
    await type('bolt');
    await press('Enter', {}, input()!);
    expect(useBrandStore.getState().activeBrandId).toBe(BRAND_B);
    expect(push).toHaveBeenCalledWith(`/dashboard/settings/brands/${BRAND_B}`);
  });

  it('closes on Esc and hands the focus back where it was', async () => {
    await render();
    const before = document.getElementById('before')!;
    before.focus();
    await press('k', { ctrlKey: true });
    await settle();
    expect(document.activeElement).toBe(input());
    await press('Escape', {}, input()!);
    await settle();
    expect(input()).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  it('says when nothing is found', async () => {
    await render();
    await press('k', { ctrlKey: true });
    await type('zzz');
    expect(options()).toEqual([]);
    expect(document.body.textContent).toContain('Nothing found for “zzz”');
    expect(document.querySelector('[role="status"]')?.textContent).toBe('No results');
  });

  it('leaves Cmd+K to Chat on Chat’s routes, and Ctrl Shift K to the Editor', async () => {
    nav.pathname = '/dashboard/chat/abc';
    await render();
    await press('k', { metaKey: true });
    expect(input()).toBeNull();
    nav.pathname = '/dashboard/insights';
    await render();
    await press('k', { ctrlKey: true, shiftKey: true });
    expect(input()).toBeNull();
  });
});
