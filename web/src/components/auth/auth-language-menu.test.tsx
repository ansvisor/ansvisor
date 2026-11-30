import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { AnyUiLocale } from '@/i18n/locales';

/**
 * The language button on sign-up and log-in: the language of the screens
 * before signing in, kept in the visitor's cookie by setSignUpUiLanguage
 * (as the sign-up form's Language field did), then the page reloads in it.
 */

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));
const action = vi.hoisted(() => ({
  fn: async (locale: string): Promise<void> => void locale,
}));
vi.mock('@/lib/actions/ui-language', () => ({
  setSignUpUiLanguage: (locale: string) => action.fn(locale),
}));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { AuthLanguageMenu } = await import('./auth-language-menu');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  router.refresh.mockReset();
  toast.error.mockReset();
  action.fn = async () => {};
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render(options: AnyUiLocale[], selected: AnyUiLocale) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AuthLanguageMenu options={options} selected={selected} />
      </NextIntlClientProvider>,
    ),
  );
}

const trigger = () => container.querySelector<HTMLButtonElement>('[data-slot="auth-language"]');

async function openMenu() {
  await act(async () => {
    trigger()!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    trigger()!.click();
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

async function pick(name: string) {
  const item = (await openMenu()).find((el) => el.textContent === name)!;
  await act(async () => item.click());
}

describe('AuthLanguageMenu', () => {
  it('is hidden while only one language is offered', async () => {
    await render(['en'], 'en');
    expect(trigger()).toBeNull();
    expect(container.innerHTML).toBe('');
  });

  it('is a button with a globe, the current language in its own name and a chevron', async () => {
    await render(['en', 'tr', 'de'], 'tr');
    const button = trigger()!;
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-label')).toBe('Language: Türkçe');
    expect(button.textContent).toBe('Türkçe');
    expect(button.querySelector('span')!.getAttribute('lang')).toBe('tr');
    const icons = [...button.querySelectorAll('svg')].map((svg) => svg.getAttribute('class'));
    expect(icons).toHaveLength(2);
    expect(icons[0]).toContain('lucide-globe');
    expect(icons[1]).toContain('lucide-chevron-down');
    // Room between the name and the chevron, and inside the button's edges.
    expect(button.getAttribute('class')).toMatch(/(^| )gap-2( |$)/);
    expect(icons[1]).toMatch(/(^| )ms-0\.5( |$)/);
    expect(button.getAttribute('class')).toMatch(/(^| )ps-2\.5( |$)/);
    expect(button.getAttribute('class')).toMatch(/(^| )pe-3( |$)/);
  });

  it('lists each offered language in its own name, a check on the current one', async () => {
    await render(['en', 'tr', 'de'], 'tr');
    const items = await openMenu();
    expect(items.map((item) => item.textContent)).toEqual(['English', 'Türkçe', 'Deutsch']);
    expect(items.map((item) => item.getAttribute('lang'))).toEqual(['en', 'tr', 'de']);
    expect(items.map((item) => Boolean(item.querySelector('.lucide-check')))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('keeps a pick through the action, then reloads the page in it', async () => {
    const picked: string[] = [];
    action.fn = async (locale) => {
      picked.push(locale);
    };
    await render(['en', 'tr'], 'en');
    await pick('Türkçe');
    expect(picked).toEqual(['tr']);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(trigger()!.textContent).toBe('Türkçe');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('goes back to the earlier language, and says so, when the pick fails', async () => {
    action.fn = async () => {
      throw new Error('Unknown language');
    };
    await render(['en', 'tr'], 'en');
    await pick('Türkçe');
    expect(trigger()!.textContent).toBe('English');
    expect(router.refresh).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Couldn't change the language. Try again.");
  });

  it('does nothing when the current language is picked again', async () => {
    const picked: string[] = [];
    action.fn = async (locale) => {
      picked.push(locale);
    };
    await render(['en', 'tr'], 'en');
    await pick('English');
    expect(picked).toEqual([]);
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
