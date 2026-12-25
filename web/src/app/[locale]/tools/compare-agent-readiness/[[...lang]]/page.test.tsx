import { act } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from 'next-themes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/../messages/en.json';
import { checkedSite } from '@/lib/public-tools/checked-site';
import type { CompareAnswer, ReadSide } from '@/lib/public-tools/compare-readiness';

/** Two sites side by side (#3848): two domains in, both levels, the fixes and every check out. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const t = messages.compareTool;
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
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const { default: Page, generateMetadata } = await import('./page');
const { CHECKS } = await import('./_compare');

const PATH = '/tools/compare-agent-readiness';
const ID = '8d6f0f3e-6f5b-4f0e-9f0a-2f4f1d3c5b7a';
const props = (query: Record<string, string> = {}, ...lang: string[]) => ({
  params: Promise.resolve(lang.length ? { lang } : {}),
  searchParams: Promise.resolve(query),
});

const STATUS = { d: 'done', o: 'open', n: 'na' } as const;
type Failing = Record<string, string>;

/** A site read: its levels as `ddddo` (n: doesn't apply) and its failing checks' codes. */
function read(domain: string, levels: string, failing: Failing = {}): ReadSide {
  const keys = Object.keys(CHECKS) as (keyof typeof CHECKS)[];
  const list = keys.map((key, i) => ({ key, status: STATUS[levels[i] as keyof typeof STATUS] }));
  const applying = list.filter((l) => l.status !== 'na');
  const open = applying.findIndex((l) => l.status === 'open');
  return {
    domain,
    checkedAt: '2026-12-25T10:00:00Z',
    level: open < 0 ? applying.length : open,
    of: applying.length,
    levels: list,
    checks: applying.flatMap(({ key: level }) =>
      CHECKS[level].map(([key]) =>
        failing[key]
          ? { key, level, status: 'fail' as const, code: failing[key], params: {}, page: '/' }
          : { key, level, status: 'pass' as const },
      ),
    ),
  };
}
const brewline = read('brewline.example', 'dddoo', {
  'control-names': 'contact_none',
  contact: 'step_none',
  delivery: 'delivery_none',
});
const northbound = read('northbound.example', 'ddddo', { returns: 'returns_none' });
const ready = (over: object = {}): CompareAnswer => ({
  code: 'ready',
  id: ID,
  keptUntil: '2027-01-24T10:00:00Z',
  site: brewline,
  rival: northbound,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const fetchSpy = vi.fn();
const onError = vi.fn();

async function open(query: Record<string, string> = {}, answer?: CompareAnswer) {
  window.history.replaceState(null, '', `${PATH}?${new URLSearchParams(query)}`);
  if (answer) fetchSpy.mockResolvedValue(Response.json(answer));
  const page = await Page(props(query));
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

beforeEach(() => {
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
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

const text = () => container.textContent!;
const button = (words: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === words)!;

async function compare(
  answer: CompareAnswer | Promise<Response>,
  pair = ['brewline.example', 'northbound.example'],
) {
  fetchSpy.mockReturnValue(
    answer instanceof Promise ? answer : Promise.resolve(Response.json(answer)),
  );
  const boxes = [...container.querySelectorAll('input')];
  act(() =>
    boxes.forEach((box, i) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, pair[i]);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }),
  );
  await act(async () => container.querySelector('form')!.requestSubmit());
}

describe('/tools/compare-agent-readiness', () => {
  it('has the server’s checks, in its order', () => {
    const { levels } = JSON.parse(
      readFileSync(
        path.join(process.cwd(), '../server/src/lib/audit/agent-readiness.json'),
        'utf8',
      ),
    );
    const own = Object.entries(CHECKS).map(([level, list]) => [level, list.map(([key]) => key)]);
    expect(Object.fromEntries(own)).toEqual(levels);
    expect(Object.keys(CHECKS)).toEqual(Object.keys(levels));
  });

  it('explains what it compares first, and reads nothing on its own', async () => {
    await open();
    expect(container.querySelector('h1')?.textContent).toBe(t.title);
    expect(text()).toContain(t.five.title);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shows both levels, the fixes to get past, and every check', async () => {
    await open();
    await compare(ready());
    expect(text()).toContain('Level 3 of 5');
    expect(text()).toContain('Level 4 of 5');
    expect(text()).toContain('3 fixes to pass your competitor');
    expect(text()).toContain('Once all 3 are done, you reach Level 5.');
    expect(container.querySelectorAll('tbody th[scope="row"]')).toHaveLength(18);
    expect(text()).toContain('December 25, 2026');
    expect(text()).toContain('January 24, 2027');
    expect(onError).not.toHaveBeenCalled();
  });

  it('sends the two domains in the request, and puts only the id in the address', async () => {
    await open();
    await compare(ready());
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/public/agent-readiness/compare');
    expect(JSON.parse(init.body)).toEqual({
      site: 'brewline.example',
      rival: 'northbound.example',
    });
    expect(window.location.search).toBe(`?c=${ID}`);
    expect(container.innerHTML).not.toMatch(/href="[^"]*brewline/);
  });

  it('opens a link without reading either site, and takes no site for the visitor’s own', async () => {
    await open({ c: ID }, ready());
    expect(fetchSpy.mock.calls).toEqual([
      [`/api/public/agent-readiness/compare/${ID}`, { method: 'GET', credentials: 'omit' }],
    ]);
    expect(text()).toContain('3 fixes to pass your competitor');
    expect(container.querySelector('input')!.value).toBe('brewline.example');
    const link = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === messages.readinessTool.cta.button,
    )!;
    link.addEventListener('click', (e) => e.preventDefault());
    act(() => link.click());
    expect(checkedSite()).toBeNull();
  });

  it('keeps the visitor’s own site for setup when they ask to track it', async () => {
    await open();
    await compare(ready());
    const link = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === messages.readinessTool.cta.button,
    )!;
    link.addEventListener('click', (e) => e.preventDefault());
    act(() => link.click());
    expect(checkedSite()).toBe('brewline.example');
  });

  it('copies the English address with the id', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
    await open();
    await compare(ready());
    await act(async () => button(t.link.copy).click());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${PATH}?c=${ID}`);
    expect(text()).toContain(t.link.copied);
  });

  it('keeps the comparison in every language of the menu', async () => {
    await open({ c: ID }, ready());
    const menu = container.querySelector('[aria-label^="Language"]') as HTMLElement;
    await act(async () => menu.click());
    const links = [...document.querySelectorAll('a[hreflang]')].map((a) => a.getAttribute('href'));
    expect(links).toHaveLength(13);
    expect(links).toContain(`${PATH}?c=${ID}`);
    expect(links).toContain(`${PATH}/tr?c=${ID}`);
  });

  it('asks no one for an id that can’t be one', async () => {
    await open({ c: '../../x' });
    expect(text()).toContain(t.gone.title);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('still shows the other site when one can’t be read', async () => {
    const unread = {
      domain: 'northbound.example',
      checkedAt: '2026-12-25T10:00:00Z',
      reason: 'timeout',
    };
    await open();
    await compare(ready({ rival: unread }));
    expect(text()).toContain('Level 3 of 5');
    expect(text()).toContain(messages.readinessTool.unreadable.timeout);
    expect(text()).toContain('2 fixes to reach Level 4');
    expect(text()).not.toMatch(/\d fix(es)? to pass your competitor/);

    await compare(ready({ site: { ...unread, domain: 'brewline.example' }, rival: northbound }));
    expect(text()).toContain('Level 4 of 5');
    expect(text()).not.toMatch(/\d fix(es)? to/);
    expect(container.querySelectorAll('ol h3')).toHaveLength(0);
  });

  it('is true at a tie, ahead, and with a level that doesn’t apply', async () => {
    await open();
    await compare(ready({ rival: { ...brewline, domain: 'northbound.example' } }));
    expect(text()).toContain('2 fixes to reach Level 4');
    expect(text()).toContain(t.fixes.even);

    await compare(ready({ site: northbound, rival: brewline }));
    expect(text()).toContain('1 fix to reach Level 5');
    expect(text()).toContain(t.fixes.ahead);

    // The first sells nothing, and has every level that applies.
    await compare(ready({ site: read('brewline.example', 'ddddn') }));
    expect(text()).toContain('Level 4 of 4');
    expect(text()).toContain(t.done.title);
    expect(text()).toContain(messages.auditReadiness.na);
    expect(onError).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'invalid', field: 'rival' }, messages.readinessTool.invalid],
    [{ code: 'same' }, t.same],
    [{ code: 'hidden', domain: 'northbound.example' }, t.hidden.title],
    [{ code: 'visitor_limit', retryAfter: 1400 }, 'Try again in 24 min.'],
    [{ code: 'daily_limit' }, messages.readinessTool.daily.title],
    [{ code: 'busy' }, messages.readinessTool.busy.title],
    [{ code: 'something' }, messages.readinessTool.error.title],
  ])('words %j', async (answer, words) => {
    await open();
    await compare(answer as CompareAnswer);
    expect(text()).toContain(words);
    expect(window.location.search).toBe('');
    expect(onError).not.toHaveBeenCalled();
  });

  it('is open to search itself; a comparison isn’t, and has its picture', async () => {
    const own = await generateMetadata(props({}, 'tr'));
    expect(own.robots).toEqual({ index: true, follow: true });
    expect(own.alternates?.canonical).toBe(`${PATH}/tr`);
    const shared = await generateMetadata(props({ c: ID }));
    expect(shared.robots).toEqual({ index: false, follow: false });
    expect(shared.alternates).toBeUndefined();
    expect(shared.title).toBe(messages.toolSearch.compare.title);
    expect(shared.openGraph?.images).toEqual([
      { url: `/api/public/agent-readiness/compare/${ID}/image`, width: 1200, height: 630 },
    ]);
    const wrong = await generateMetadata(props({ c: '"><x' }));
    expect(wrong.robots).toEqual({ index: false, follow: false });
    expect(wrong.openGraph).toBeUndefined();
  });

  it('is there on the cloud only', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    await expect(Page(props())).rejects.toThrow('404');
  });
});
