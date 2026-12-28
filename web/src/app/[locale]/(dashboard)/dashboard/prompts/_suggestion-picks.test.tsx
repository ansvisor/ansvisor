import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { SuggestionPicksDialog } from './_suggestion-picks';

/**
 * Picked items for Find New Prompts (owner, 2026-12-22, option A): the
 * store's categories and products, searched and scrolled, up to 25 in all.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const client = vi.hoisted(() => ({
  listFocusCategories: vi.fn(),
  listPickerProducts: vi.fn(),
}));
vi.mock('@/lib/catalog-client', () => client);
const pagesClient = vi.hoisted(() => ({ listPickerPages: vi.fn() }));
vi.mock('@/lib/prompts/picker-pages', () => pagesClient);

const category = (n: number) => ({
  id: `c${n}`,
  name: `Category ${n}`,
  products: 10 + n,
  sales: 0,
  cards: 0,
  priceLow: 20,
  priceHigh: 90,
  currency: 'USD',
});
const product = (n: number) => ({
  id: `p${n}`,
  title: `Product ${n}`,
  price: 49,
  currency: 'USD',
  category: 'Tents',
});

let container: HTMLDivElement;
let root: Root;
const onFind = vi.fn();
const onCancel = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  onFind.mockReset();
  onCancel.mockReset();
  client.listFocusCategories.mockReset().mockResolvedValue({
    ok: true,
    value: { categories: [category(1), category(2)], total: 2 },
  });
  client.listPickerProducts.mockReset().mockResolvedValue({
    ok: true,
    value: { products: Array.from({ length: 30 }, (_, i) => product(i + 1)), total: 140 },
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

async function open(tabs: ('categories' | 'products' | 'pages')[] = ['categories', 'products']) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SuggestionPicksDialog
          brandId="b1"
          tabs={tabs}
          initial={{ categories: [], products: [], pages: [] }}
          onCancel={onCancel}
          onFind={onFind}
        />
      </NextIntlClientProvider>,
    );
  });
}

const dialog = () => document.body.querySelector<HTMLElement>('[data-slot="suggestion-picks"]')!;
const button = (text: string) =>
  [...dialog().querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
const tick = (id: string) =>
  dialog().querySelector<HTMLElement>(`[data-pick="${id}"] [role="checkbox"]`)!;

describe('SuggestionPicksDialog', () => {
  it('picks categories and products, then Find hands them over', async () => {
    await open();
    expect(client.listFocusCategories).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ offset: 0 }),
    );
    expect(button('Find').disabled).toBe(true);
    await act(async () => tick('c2').click());

    const productsTab = [...dialog().querySelectorAll('[role="tab"]')].find((t) =>
      t.textContent?.startsWith('Products'),
    ) as HTMLElement;
    await act(async () => {
      productsTab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      productsTab.click();
    });
    expect(client.listPickerProducts).toHaveBeenCalledWith('b1', { search: '', offset: 0 });
    expect(dialog().textContent).toContain('30 of 140 shown');
    await act(async () => tick('p3').click());

    expect(dialog().querySelector('[data-slot="suggestion-picks-count"]')?.textContent).toBe(
      '2 of 25 picked',
    );
    await act(async () => button('Find').click());
    expect(onFind).toHaveBeenCalledWith({
      categories: [{ id: 'c2', name: 'Category 2' }],
      products: [{ id: 'p3', title: 'Product 3' }],
      pages: [],
    });
  });

  it("lists a site's pages from Analytics when it has no catalog", async () => {
    pagesClient.listPickerPages.mockResolvedValue({
      pages: [
        { path: '/solutions/inventory', sessions: 1240, aiSessions: 86 },
        { path: '/pricing', sessions: 980, aiSessions: 41 },
      ],
      total: 2,
      from: 'analytics',
    });
    await open(['pages']);
    expect(client.listFocusCategories).not.toHaveBeenCalled();
    expect(pagesClient.listPickerPages).toHaveBeenCalledWith('b1', { search: '', offset: 0 });
    expect([...dialog().querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual([
      'Pages (0)',
    ]);
    await act(async () => tick('/pricing').click());
    await act(async () => button('Find').click());
    expect(onFind).toHaveBeenCalledWith({
      categories: [],
      products: [],
      pages: [{ path: '/pricing' }],
    });
  });

  it('lists them with citations and titles without Analytics, and says when there are none', async () => {
    pagesClient.listPickerPages.mockResolvedValueOnce({
      pages: [{ path: '/guide', sessions: 0, aiSessions: 0, title: 'Buying guide', citations: 7 }],
      total: 1,
      from: 'site',
    });
    await open(['pages']);
    const list = () => dialog().querySelector('[data-slot="suggestion-picks-list"]')!.textContent;
    expect(list()).toContain('PageAI citationsTitle');
    expect(list()).toContain('/guide7Buying guide');
    act(() => root.unmount());
    root = createRoot(container);
    pagesClient.listPickerPages.mockResolvedValue({ pages: [], total: 0, from: 'site' });
    await open(['pages']);
    expect(list()).toContain('No pages yet.');
  });

  it('stops at 25 picks', async () => {
    client.listFocusCategories.mockResolvedValue({
      ok: true,
      value: { categories: Array.from({ length: 30 }, (_, i) => category(i + 1)), total: 30 },
    });
    await open();
    for (let i = 1; i <= 26; i += 1) await act(async () => tick(`c${i}`).click());
    expect(dialog().querySelector('[data-slot="suggestion-picks-count"]')?.textContent).toBe(
      "25 of 25 picked: that's the most",
    );
    expect(tick('c26').getAttribute('aria-checked')).toBe('false');
  });
});
