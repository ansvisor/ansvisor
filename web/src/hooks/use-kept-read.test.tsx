import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** A page opens with what it last read, and reads it again behind it. */

const kept = new Map<string, string>();
vi.stubGlobal('sessionStorage', {
  get length() {
    return kept.size;
  },
  key: (i: number) => [...kept.keys()][i] ?? null,
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Page = { n: number; bad?: boolean };
const read = vi.fn<(brandId: string) => Promise<Page>>();
const as = (page: Page) => (page.bad ? 'failed' : 'keep');
const seen = { current: null as unknown as import('./use-kept-read').KeptRead<Page> };
let container: HTMLDivElement;
let root: Root;
let mod: typeof import('./use-kept-read');

/** As after a refresh: nothing in memory, what the browser tab stored still there. */
const refresh = async () => {
  vi.resetModules();
  mod = await import('./use-kept-read');
};
const show = async (brandId: string, person = 'u1') => {
  const { RoleProvider: Provider } = await import('@/components/providers/role-provider');
  function Probe() {
    const hook = mod.useKeptRead('probe', read, [brandId], as);
    useEffect(() => {
      seen.current = hook;
    });
    return <p>{hook.failed ? 'failed' : (hook.value?.n ?? 'turning')}</p>;
  }
  act(() => root.unmount());
  root = createRoot(container);
  await act(async () =>
    root.render(
      <Provider role="admin" person={person}>
        <Probe />
      </Provider>,
    ),
  );
};
const text = () => container.textContent;
/** An answer given when the test says so. */
const later = () => {
  let answer!: (page: Page) => void;
  read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  return (page: Page) => act(async () => answer(page));
};

beforeEach(async () => {
  kept.clear();
  read.mockReset().mockResolvedValue({ n: 1 });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  await refresh();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('waits once, then shows what it had at once and reads it again behind', async () => {
  const first = later();
  await show('b1');
  expect(text()).toBe('turning');
  await first({ n: 1 });
  expect(text()).toBe('1');
  for (const again of [async () => {}, refresh]) {
    await again();
    const next = later();
    await show('b1');
    expect(text()).toBe('1');
    await next({ n: 2 });
    expect(text()).toBe('2');
    await act(async () => seen.current.update(() => ({ n: 1 })));
  }
});

it("never shows another brand's or another person's", async () => {
  await show('b1');
  later();
  await show('b2');
  expect(text()).toBe('turning');
  later();
  await show('b1', 'u2');
  expect(text()).toBe('turning');
});

it('says it failed only with nothing to show, and starts over', async () => {
  read.mockRejectedValueOnce(new Error('down'));
  await show('b1');
  expect(text()).toBe('failed');
  await act(async () => seen.current.retry());
  expect(text()).toBe('1');
  read.mockRejectedValueOnce(new Error('down'));
  await show('b1');
  expect(text()).toBe('1');
  read.mockResolvedValueOnce({ n: 9, bad: true });
  await show('b1');
  expect(text()).toBe('1');
});

it("doesn't open with a failed answer the next time", async () => {
  read.mockResolvedValueOnce({ n: 9, bad: true });
  await show('b1');
  expect(text()).toBe('9');
  later();
  await show('b1');
  expect(text()).toBe('turning');
});

it('keeps a change made while it was being read', async () => {
  await show('b1');
  const old = later();
  await show('b1');
  await act(async () => seen.current.update(() => ({ n: 5 })));
  vi.useFakeTimers();
  read.mockResolvedValue({ n: 6 });
  await old({ n: 1 });
  expect(text()).toBe('5');
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  expect(text()).toBe('6');
});

it('drops what is older than half a day, and everything at sign-out', async () => {
  await show('b1');
  const [key, stored] = [...kept][0];
  kept.set(key, JSON.stringify({ ...JSON.parse(stored), at: Date.now() - 13 * 3_600_000 }));
  await refresh();
  later();
  await show('b1');
  expect(text()).toBe('turning');
  await show('b2');
  expect(kept.size).toBe(1);
  (await import('@/lib/kept-reads')).forgetKept();
  expect(kept.size).toBe(0);
});
