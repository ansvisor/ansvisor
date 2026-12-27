import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { TRANSLATED_LOCALES } from '@/i18n/locales';

/** The language of the screens, asked before setup of someone who chose none. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const setUiLanguage = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/ui-language', () => ({ setUiLanguage }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

const { LanguageStep } = await import('./language-step');

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  setUiLanguage.mockReset().mockResolvedValue(undefined);
  refresh.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <LanguageStep options={TRANSLATED_LOCALES} automatic="de" />
      </NextIntlClientProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const language = (code: string) =>
  container.querySelector<HTMLButtonElement>(`[data-locale="${code}"]`)!;
const next = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Continue')!;

describe('LanguageStep', () => {
  it("lists every language in its own name, with the browser's picked", async () => {
    expect(container.querySelectorAll('[role="radio"]')).toHaveLength(13);
    expect(language('tr').textContent).toBe('Türkçe');
    expect(language('de').getAttribute('aria-checked')).toBe('true');

    await act(async () => next().click());
    expect(setUiLanguage).toHaveBeenCalledWith('de');
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('saves another one picked, and only on Continue', async () => {
    await act(async () => language('tr').click());
    expect(language('tr').getAttribute('aria-checked')).toBe('true');
    expect(setUiLanguage).not.toHaveBeenCalled();
    await act(async () => next().click());
    expect(setUiLanguage).toHaveBeenCalledWith('tr');
  });

  it('says when it could not be saved, and can be tried again', async () => {
    setUiLanguage.mockRejectedValueOnce(new Error('down'));
    await act(async () => next().click());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Try again');
    expect(refresh).not.toHaveBeenCalled();
    expect(next().disabled).toBe(false);
  });
});
