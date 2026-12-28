import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { LOCALES } from '@/i18n/locales';

/**
 * The account menu's Language list: there at once, whether or not the
 * person's pick could be read yet (it used to say "Loading languages…").
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const actions = vi.hoisted(() => ({ getUiLanguageState: vi.fn(), setUiLanguage: vi.fn() }));
vi.mock('@/lib/actions/ui-language', () => actions);
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));
vi.mock('@/components/settings/language-field', async () => {
  const { LOCALE_NAMES } = await import('@/i18n/locales');
  return { useLanguageLabel: () => (locale: keyof typeof LOCALE_NAMES) => LOCALE_NAMES[locale] };
});
vi.mock('@/components/settings/suggest-translation', () => ({
  useCanSuggestTranslation: () => false,
}));
vi.mock('@/components/ui/dropdown-menu', () => {
  const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    DropdownMenuSub: Box,
    DropdownMenuSubTrigger: Box,
    DropdownMenuSubContent: Box,
    DropdownMenuSeparator: Box,
    DropdownMenuItem: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button type="button" {...props} />
    ),
  };
});

const { UserMenuLanguage } = await import('./user-menu-language');

let container: HTMLDivElement;
let root: Root;
const render = () =>
  act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UserMenuLanguage open />
      </NextIntlClientProvider>,
    );
  });
const item = (locale: string) =>
  container.querySelector<HTMLButtonElement>(`[data-locale="${locale}"]`)!;
const checked = () =>
  [...container.querySelectorAll('[data-locale]')]
    .filter((el) => el.querySelector('svg'))
    .map((el) => el.getAttribute('data-locale'));
const state = { selected: 'tr', automatic: 'en', options: [...LOCALES], preview: false };

beforeEach(() => {
  vi.clearAllMocks();
  actions.setUiLanguage.mockResolvedValue(undefined);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("the account menu's languages", () => {
  it('lists them while the pick is read, then checks it', async () => {
    let arrive!: (value: typeof state) => void;
    actions.getUiLanguageState.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    await render();
    expect(container.querySelectorAll('[data-locale]')).toHaveLength(LOCALES.length + 1);
    expect(checked()).toEqual([]);
    await act(async () => arrive(state));
    expect(checked()).toEqual(['tr']);
  });

  it('still changes the language when the read failed', async () => {
    actions.getUiLanguageState.mockRejectedValue(new Error('offline'));
    await render();
    await act(async () => item('de').click());
    expect(actions.setUiLanguage).toHaveBeenCalledExactlyOnceWith('de');
    expect(router.refresh).toHaveBeenCalled();
  });

  it("doesn't let a read from before a pick put the old one back", async () => {
    let arrive!: (value: typeof state) => void;
    actions.getUiLanguageState.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    await render();
    await act(async () => item('de').click());
    await act(async () => arrive(state));
    expect(checked()).toEqual([]);
  });
});
