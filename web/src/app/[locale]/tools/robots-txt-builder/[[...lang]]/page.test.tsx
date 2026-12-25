import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from 'next-themes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/../messages/en.json';
import { ROBOTS_BOTS } from '@/lib/robots-builder';
import { BOT_FACTS } from './_bot-facts';

/** The public robots.txt builder (#3838): the app's builder, open, for anyone. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => (key: string) =>
    `${namespace}.${key}`
      .split('.')
      .reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], messages),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404');
  },
}));

const { default: Page, generateMetadata } = await import('./page');
const props = (...lang: string[]) => ({
  params: Promise.resolve(lang.length > 0 ? { lang } : {}),
});

let container: HTMLDivElement;
let root: Root;
const fetchSpy = vi.fn();
const beacon = vi.fn();
const onError = vi.fn();

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.stubGlobal('fetch', fetchSpy);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { sendBeacon: beacon }));
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: () => {},
    removeListener: () => {},
  }));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

async function open(...lang: string[]) {
  const page = await Page(props(...lang));
  await act(async () =>
    root.render(
      <ThemeProvider attribute="class" defaultTheme="light">
        <NextIntlClientProvider locale="en" messages={messages} onError={onError}>
          {page}
        </NextIntlClientProvider>
      </ThemeProvider>,
    ),
  );
}
const output = () => container.querySelector('[data-slot="robots-builder-output"]')!.textContent!;

describe('/tools/robots-txt-builder', () => {
  it('shows the builder open, and what each of its bots does', async () => {
    await open();
    expect(container.querySelector('h1')?.textContent).toBe(messages.robotsTool.title);
    expect(container.textContent).not.toContain(messages.audit.robotsBuilder.toggle);
    expect(output()).toContain('User-agent: GPTBot');
    const rows = [...container.querySelectorAll('tbody td:first-child')].map((e) => e.textContent);
    expect(rows.sort()).toEqual(ROBOTS_BOTS.map((b) => b.token).sort());
    expect(onError).not.toHaveBeenCalled();
  });

  it('reads what is pasted in the browser: nothing is sent or kept', async () => {
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    await open();
    const box = container.querySelector('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        'User-agent: *\nDisallow: /secret-area/\n\nUser-agent: GPTBot\nDisallow: /',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // Left to right in Arabic too.
    expect(box.dir).toBe('ltr');
    expect(output()).toContain('Disallow: /secret-area/');
    expect(output()).toMatch(/User-agent: GPTBot\nDisallow: \/\n/);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    expect(JSON.stringify(stored.mock.calls)).not.toContain('secret-area');
    expect(document.cookie).not.toContain('secret-area');
    expect(window.location.href).not.toContain('secret-area');
    stored.mockRestore();
  });

  it('has facts and words for every bot the builder lists', () => {
    const keys = ROBOTS_BOTS.map((b) => b.key).sort();
    expect(Object.keys(BOT_FACTS).sort()).toEqual(keys);
    expect(Object.keys(messages.robotsTool.bots.what).sort()).toEqual(keys);
  });

  it('is open to search in its language, and no page elsewhere', async () => {
    const meta = await generateMetadata(props('tr'));
    expect(meta.robots).toEqual({ index: true, follow: true });
    expect(meta.alternates?.canonical).toBe('/tools/robots-txt-builder/tr');
    await expect(Page(props('xx'))).rejects.toThrow('404');
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    await expect(Page(props())).rejects.toThrow('404');
    await expect(generateMetadata(props())).rejects.toThrow('404');
  });
});
