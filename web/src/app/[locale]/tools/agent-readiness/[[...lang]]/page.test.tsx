import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from 'next-themes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/../messages/en.json';
import type { ReadinessAnswer, SiteReadiness } from '@/lib/public-tools/agent-readiness';
import { checkedSite } from '@/lib/public-tools/checked-site';

/** The free agent readiness page (#3833): a domain in, its level and first fixes out. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const t = messages.readinessTool;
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
const props = (...lang: string[]) => ({ params: Promise.resolve(lang.length ? { lang } : {}) });

const RESULT: SiteReadiness = {
  level: 3,
  of: 5,
  levels: [
    { key: 'reachable', status: 'done' },
    { key: 'findable', status: 'done' },
    { key: 'readable', status: 'done' },
    { key: 'usable', status: 'open' },
    { key: 'buyable', status: 'open' },
  ],
  fixes: [
    { code: 'names_many', holds: true, params: { count: 52, missing: 14 }, page: '/' },
    { code: 'fields_many', holds: true, params: { count: 2, missing: 2 }, page: '/contact' },
    { code: 'delivery_none', holds: true, params: {}, page: '/products/house' },
  ],
  more: 1,
  pages: ['/', '/contact'],
};

let container: HTMLDivElement;
let root: Root;
const fetchSpy = vi.fn();
const onError = vi.fn();

beforeEach(async () => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.stubGlobal('fetch', fetchSpy);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener: () => {},
    removeListener: () => {},
  }));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  const page = await Page(props());
  await act(async () =>
    root.render(
      <ThemeProvider attribute="class" defaultTheme="light">
        <NextIntlClientProvider locale="en" messages={messages} onError={onError}>
          {page}
        </NextIntlClientProvider>
      </ThemeProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

const text = () => container.textContent!;
async function check(answer: ReadinessAnswer | Promise<Response>, site = 'brewline.example') {
  fetchSpy.mockReturnValue(
    answer instanceof Promise ? answer : Promise.resolve(Response.json(answer)),
  );
  const box = container.querySelector('input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, site);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => container.querySelector('form')!.requestSubmit());
}

describe('/tools/agent-readiness', () => {
  it('explains the five levels before a check', () => {
    expect(container.querySelector('h1')?.textContent).toBe(t.title);
    expect(text()).toContain(t.five.title);
    expect(text()).toContain(messages.auditReadiness.levels.buyable.hint);
  });

  it('says what is being read while it waits, and asks once', async () => {
    await check(new Promise<Response>(() => {}));
    expect(text()).toContain('Reading brewline.example…');
    expect(container.querySelector('input')!.disabled).toBe(true);
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('shows the level, three fixes with their pages, and the way to sign up', async () => {
    await check({ code: 'ready', domain: 'brewline.example', result: RESULT });
    expect(text()).toContain('Level 3 of 5');
    expect(text()).toContain(t.summary['3']);
    expect(text()).toContain('Without a name: 14 of 52.');
    expect(text()).toContain('On /contact');
    expect(text()).toContain('More to look at on these pages: 1');
    expect(onError).not.toHaveBeenCalled();
    // Kept only once the visitor asks to track it.
    expect(window.localStorage.length).toBe(0);
    const link = [...container.querySelectorAll('a')].find((a) => a.textContent === t.cta.button)!;
    expect(link.getAttribute('href')).toBe('/sign-up');
    link.addEventListener('click', (e) => e.preventDefault());
    act(() => link.click());
    expect(checkedSite()).toBe('brewline.example');
  });

  it('keeps the domain out of every address', async () => {
    await check({ code: 'ready', domain: 'brewline.example', result: RESULT });
    expect(window.location.href).not.toContain('brewline');
    expect(container.innerHTML).not.toMatch(/href="[^"]*brewline/);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/public/agent-readiness');
    expect(JSON.parse(init.body)).toEqual({ domain: 'brewline.example' });
  });

  it('words an empty home page and a site with nothing to fix', async () => {
    const none = { ...RESULT, level: 5, fixes: [], more: 0 };
    await check({ code: 'ready', domain: 'brewline.example', result: none });
    expect(text()).toContain(t.nothing.title);
    const empty = { ...RESULT, fixes: [{ code: 'text_none', holds: true, params: {}, page: '/' }] };
    await check({ code: 'ready', domain: 'brewline.example', result: empty });
    expect(text()).toContain(t.textNone.title);
  });

  it.each([
    [{ code: 'invalid' }, t.invalid],
    [{ code: 'unreadable', domain: 'a.example', reason: 'refused' }, t.invalid],
    [{ code: 'unreadable', domain: 'a.example', reason: 'turned_away' }, t.unreadable.turned_away],
    [{ code: 'unreadable', domain: 'a.example', reason: 'robots' }, t.unreadable.robots],
    [{ code: 'unreadable', domain: 'a.example', reason: 'new_one' }, t.unreadable.unreachable],
    [{ code: 'unreadable', domain: 'a.example', reason: 'moved', to: 'b.example' }, 'b.example'],
    [{ code: 'visitor_limit', retryAfter: 1400 }, 'Try again in 24 min.'],
    [{ code: 'daily_limit' }, t.daily.title],
    [{ code: 'busy' }, t.busy.title],
    [{ code: 'something' }, t.error.title],
  ])('words %j', async (answer, words) => {
    await check(answer as ReadinessAnswer);
    expect(text()).toContain(words);
    expect(onError).not.toHaveBeenCalled();
  });

  it('says so when the request itself fails', async () => {
    await check(Promise.reject(new TypeError('offline')));
    expect(text()).toContain(t.error.title);
  });

  it('is open to search in its language, and there on the cloud only', async () => {
    const meta = await generateMetadata(props('tr'));
    expect(meta.robots).toEqual({ index: true, follow: true });
    expect(meta.alternates?.canonical).toBe('/tools/agent-readiness/tr');
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    await expect(Page(props())).rejects.toThrow('404');
  });
});
