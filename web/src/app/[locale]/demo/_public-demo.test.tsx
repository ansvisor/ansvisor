import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from 'next-themes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import { publicDemoSnapshot } from '@/lib/public-demo/snapshot';
import { PublicDemo } from './_public-demo';
import { DEMO_SECTIONS } from './_parts';
import { TRANSLATED_LOCALES } from '@/i18n/locales';

/** The public demo (#3839): five pages from the sample, everything else opens sign-up. */

vi.mock('next/dynamic', () => ({ default: () => () => <div data-testid="trend" /> }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const fetchSpy = vi.fn();
const onError = vi.fn();

function open(section = '', locale = 'en', texts: typeof messages = messages) {
  window.location.hash = section;
  act(() =>
    root.render(
      <ThemeProvider attribute="class" defaultTheme="light">
        <NextIntlClientProvider locale={locale} messages={texts} onError={onError}>
          <PublicDemo snapshot={publicDemoSnapshot()} />
        </NextIntlClientProvider>
      </ThemeProvider>,
    ),
  );
}
const main = () => container.querySelector('main')!;
const buttons = (within: ParentNode = container) => [
  ...within.querySelectorAll<HTMLButtonElement>('button'),
];
const button = (name: string, within: ParentNode = main()) =>
  buttons(within).find((b) => b.textContent?.trim() === name)!;
const dialog = () => document.querySelector('[role="dialog"]');

beforeEach(() => {
  vi.stubGlobal('fetch', fetchSpy);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('PublicDemo', () => {
  it('draws every page for every period, with no gap in its words or numbers and no request', () => {
    for (const section of DEMO_SECTIONS) {
      open(section);
      const periods = buttons(main()).filter((b) => /^(24h|7d|30d)$/.test(b.textContent ?? ''));
      expect(periods).toHaveLength(section === 'actions' || section === 'guide' ? 0 : 3);
      for (const pick of periods.length ? periods : [null]) {
        if (pick) act(() => pick.click());
        expect(main().querySelectorAll('h1')).toHaveLength(1);
        expect(main().textContent).not.toMatch(/NaN|undefined|null|Infinity|publicDemo\./);
      }
      act(() => root.unmount());
      root = createRoot(container);
    }
    expect(onError).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('says the data is a sample and sends Start free to sign-up', () => {
    open();
    const bar = container.querySelector('[data-slot="public-demo-bar"]')!;
    expect(bar.textContent).toContain('Sample data.');
    expect(bar.querySelector('a')?.getAttribute('href')).toBe('/sign-up');
  });

  it('only links to sign-up, sign-in and its own pages', () => {
    for (const section of DEMO_SECTIONS) {
      open(section);
      for (const link of container.querySelectorAll('a')) {
        const href = link.getAttribute('href')!;
        const own = DEMO_SECTIONS.some((s) => href === `#${s}`);
        expect(own || ['/sign-up', '/sign-in'].includes(href), href).toBe(true);
      }
    }
  });

  it('changes page with the address, so Back works', () => {
    open('prompts');
    expect(main().querySelector('h1')?.textContent).toBe('Prompts');
    act(() => {
      window.location.hash = 'competitors';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(main().querySelector('h1')?.textContent).toBe('Competitors');
    act(() => {
      window.location.hash = 'no-such-page';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(main().querySelector('h1')?.textContent).toBe('Visibility');
  });

  it('opens sign-up from every button that would change something, and closes again', () => {
    open('prompts');
    act(() => button('Add prompt').click());
    expect(dialog()?.textContent).toContain('Sign up to add your prompts');
    const hrefs = [...dialog()!.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs.sort()).toEqual(['/sign-in', '/sign-up']);
    act(() => button('Keep looking', dialog()!).click());
    expect(document.querySelector('[role="dialog"][data-open]')).toBeNull();
  });

  it('shows the whole Guide: its topics, its clips, and the way to the demo’s own pages', () => {
    open('guide');
    expect(main().querySelector('h2')?.textContent).toBe('Prompts');
    act(() => main().querySelector<HTMLElement>('[data-guide-card="answer"]')!.click());
    expect(main().querySelector('[data-guide-topic="answer"] [data-slot="guide-clip"]')).not.toBe(
      null,
    );
    const openTab = [...main().querySelectorAll('a')].find((a) => a.textContent === 'Open Tracked');
    expect(openTab?.getAttribute('href')).toBe('#prompts');
    // What the demo doesn't do asks to sign up.
    act(() => button('Do it together').click());
    expect(dialog()?.textContent).toContain('Sign up to add your prompts');
    act(() => button('Keep looking', dialog()!).click());
    // Each area has how many of its topics are done behind its name.
    const areas = [...main().querySelectorAll('nav button')].map((b) =>
      b.textContent!.replace(/0\/\d+$/, ''),
    );
    expect(areas).toEqual([
      'Action Center',
      'Content',
      'Influencers',
      'Audit',
      'Prompts',
      'Visibility',
      'Competitors',
      'AI Traffic & Revenue',
      'Reports',
      'Chat',
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('leaves no button that does nothing', () => {
    // The Guide's own buttons (areas, tabs, topics) are tested above.
    for (const section of DEMO_SECTIONS.filter((s) => s !== 'guide')) {
      open(section);
      const count = buttons().length;
      for (let i = 0; i < count; i++) {
        const b = buttons()[i];
        const isTheme = /mode/i.test(b.getAttribute('aria-label') ?? '');
        // An (i) opens its own small box.
        const isTip = b.dataset.action === 'menu.aboutGroup';
        if (isTheme || isTip || b.hasAttribute('aria-pressed')) continue;
        act(() => b.click());
        expect(dialog(), `${section}: ${b.textContent}`).not.toBeNull();
        act(() => button('Keep looking', dialog()!).click());
      }
      act(() => root.unmount());
      root = createRoot(container);
    }
  }, 30_000);

  it('counts its dates and years from the day it is opened', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2028-06-10T12:00:00Z'));
    open('actions');
    expect(main().textContent).toContain('Completed Jun 7');
    act(() => root.unmount());
    root = createRoot(container);
    open('prompts');
    expect(main().textContent).toContain('What are the best coffee subscriptions in 2028?');
  });

  it.each(TRANSLATED_LOCALES.filter((l) => l !== 'en'))(
    'is written in %s: every word of its own, with the same values and links',
    async (locale) => {
      const { default: texts } = (await import(`../../../../messages/${locale}.json`)) as {
        default: typeof messages;
      };
      const leaves = (node: object, at = ''): [string, string][] =>
        Object.entries(node).flatMap(([key, value]) =>
          typeof value === 'string'
            ? [[`${at}${key}`, value] as [string, string]]
            : leaves(value as object, `${at}${key}.`),
        );
      const parts = (text: string) =>
        [...new Set(text.match(/\{\w+(?=[,}])|<\/?\w+>/g) ?? [])].sort();
      const own = new Map(leaves(texts.publicDemo));
      for (const [key, english] of leaves(messages.publicDemo)) {
        expect(own.get(key), key).toBeTruthy();
        expect(parts(own.get(key)!), key).toEqual(parts(english));
      }
      for (const section of DEMO_SECTIONS) {
        open(section, locale, texts);
        expect(main().textContent).not.toMatch(/NaN|undefined|publicDemo\./);
      }
      act(() => button(texts.publicDemo.ask).click());
      expect(dialog()?.textContent).toContain(texts.publicDemo.lock.ask);
      // A missing or broken text, here or in the pages' shared words, is reported.
      expect(onError).not.toHaveBeenCalled();
    },
  );
});
