import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { BestSeller, BestSellers } from '@/lib/shopping/best-sellers';
import type { BestSellersView } from './_best-sellers';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: (fn: () => unknown) => fn }),
}));

const { ProductsTable } = await import('./_products-table');

/** The Products table's best sellers AI never shows (#4262), in the mockup's states. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const seller = (over: Partial<BestSeller> = {}): BestSeller => ({
  productId: 'p1',
  title: 'Espresso Machine E2',
  url: 'https://shop.example/e2',
  image: null,
  units: 1412,
  revenue: 618000,
  currency: 'USD',
  stock: 'in_stock',
  asked: 9,
  waiting: 0,
  ...over,
});
const read = (over: Partial<BestSellers> = {}): BestSellers => ({
  source: 'store',
  best: 50,
  soldOut: 0,
  unmatched: 0,
  products: [],
  ...over,
});

function open(view: Partial<BestSellersView>, onChatView = vi.fn()) {
  const props: BestSellersView = {
    read: read(),
    connected: true,
    canManage: true,
    domains: ['shop.example'],
    onImprove: vi.fn(),
    onAddPrompts: vi.fn(),
    ...view,
  };
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ProductsTable
          products={{ rows: [], total: 0 }}
          loading={false}
          bestSellers={props}
          onChatView={onChatView}
        />
      </NextIntlClientProvider>,
    ),
  );
  act(() => chip().click());
  return { ...props, onChatView };
}
const chip = () =>
  [...container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((b) =>
    b.textContent?.startsWith('Best sellers, not in AI'),
  )!;
const cells = () =>
  [...container.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => td.textContent),
  );
const text = () => container.textContent ?? '';
const press = (label: string) =>
  act(() => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());

describe('the best sellers AI never shows', () => {
  it('lists them, telling asked and never shown from never asked', () => {
    const { onChatView } = open({
      read: read({
        unmatched: 3,
        soldOut: 1,
        products: [
          seller(),
          seller({ productId: 'p2', title: 'House Blend', asked: 0, stock: 'low', currency: null }),
          seller({
            productId: 'p3',
            title: 'Mill',
            asked: 0,
            waiting: 1,
            revenue: null,
            stock: null,
          }),
        ],
      }),
    });
    expect(chip().textContent).toBe('Best sellers, not in AI3');
    expect(cells().map((row) => row.slice(1))).toEqual([
      ['1,412', '$618,000', 'In stock', '9 prompts ask about its category, never shown', 'Improve'],
      ['1,412', '618,000', 'Low stock', 'No prompt asks about its category', 'Add prompt'],
      ['1,412', '—', '—', '1 prompt about its category, no answer yet', 'Improve'],
    ]);
    expect(text()).toContain(
      "Last 30 days, all platforms and regions · Sales: your store's orders",
    );
    expect(text()).toContain(
      "3 of your 50 best-selling products. 1 more is sold out. 3 sold products aren't matched to your catalog, so not listed.",
    );
    expect(onChatView.mock.lastCall![0]).toMatchObject({
      rows: [{ ref: 'p1' }, { ref: 'p2' }, { ref: 'p3' }],
      total: 3,
    });
  });

  it('opens the page to improve, or prompts for it', () => {
    const view = open({
      read: read({ products: [seller(), seller({ productId: 'p2', title: 'Blend', asked: 0 })] }),
    });
    press('Improve the page of Espresso Machine E2');
    expect(view.onImprove).toHaveBeenCalledWith('https://shop.example/e2');
    press('Add a prompt for Blend');
    expect(view.onAddPrompts).toHaveBeenCalledWith('/e2');
  });

  it('goes to pages here for a product whose own is on a marketplace', () => {
    const url = 'https://market.example/e2';
    open({
      read: read({ products: [seller({ url }), seller({ productId: 'p2', url, asked: 0 })] }),
    });
    expect(
      [...container.querySelectorAll('td:last-child a')].map((a) => a.getAttribute('href')),
    ).toEqual(['/dashboard/shopping/products/p1', '/dashboard/prompts/tracked?add=bulk']);
  });

  it('offers adding a prompt only to who can', () => {
    open({ canManage: false, read: read({ products: [seller({ asked: 0 })] }) });
    expect(cells()[0].at(-1)).toBe('');
  });

  it('says when all of them show up', () => {
    open({ read: read() });
    expect(chip().textContent).toBe('Best sellers, not in AI0');
    expect(text()).toContain('all of your 50 best-selling products were in at least one AI answer');
    open({ read: read({ soldOut: 2 }) });
    expect(text()).toContain('every one of your best sellers that is still in stock');
    expect(text()).toContain('2 more are sold out.');
  });

  it('asks to connect sales, with the link for who can', () => {
    const none = read({ source: null, best: 0 });
    open({ connected: false, read: none });
    expect(text()).toContain('Connect your sales');
    expect(
      container.querySelector('a[href="/dashboard/settings?tab=integrations"]')?.textContent,
    ).toBe('Connect');
    // No count before there are sales: 0 would read as "all shown".
    expect(chip().textContent).toBe('Best sellers, not in AI');
    open({ connected: false, canManage: false, read: none });
    expect(container.querySelector('a')).toBeNull();
    open({ connected: true, read: none });
    expect(text()).toContain('No product sales in the last 30 days');
  });

  it('says when no sale matches the catalog, and when it could not be read', () => {
    open({ read: read({ best: 0, unmatched: 4 }) });
    expect(text()).toContain("4 aren't in your catalog by SKU, GTIN or name.");
    open({ read: 'failed' });
    expect(text()).toContain("Couldn't read your best sellers right now.");
    open({ read: undefined });
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  });
});
