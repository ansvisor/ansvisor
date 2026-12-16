import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { FocusCategory, SuggestionFocus } from '@/lib/catalog-client';
import { CatalogFocus } from './_catalog-focus';

/**
 * Focus categories for catalog suggestions (scale PR 24): the strip says
 * which categories come first, which are next in turn and where the round
 * is; admins and managers pick the focus and the order in the dialog, up to
 * the plan's limit. A brand without a catalog sees nothing.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const client = vi.hoisted(() => ({
  getSuggestionFocus: vi.fn(),
  listFocusCategories: vi.fn(),
  saveSuggestionFocus: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/catalog-client', () => ({
  getSuggestionFocus: client.getSuggestionFocus,
  listFocusCategories: client.listFocusCategories,
  saveSuggestionFocus: client.saveSuggestionFocus,
}));
vi.mock('sonner', () => ({ toast: client.toast }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

const category = (id: string, name: string, extra: Partial<FocusCategory> = {}): FocusCategory => ({
  id,
  name,
  products: 12,
  sales: 4,
  cards: 1,
  priceLow: 100,
  priceHigh: 900,
  currency: 'TRY',
  ...extra,
});

const STATE: SuggestionFocus = {
  focus: [category('f1', 'Phones')],
  order: 'best_selling',
  next: [category('n1', 'Headphones'), category('n2', 'Smart watches')],
  position: 10,
  rotationTotal: 1245,
  round: 0,
  products: 38420,
  categories: 1248,
  limits: { maxFocus: 2, perRefresh: 5 },
};

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

async function render(canManage = true, locked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked: locked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <CatalogFocus brandId="b1" canManage={canManage} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const strip = () => container.querySelector('[data-slot="catalog-focus"]');
const button = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const click = async (el: Element | undefined | null) => {
  expect(el).toBeTruthy();
  await act(async () => (el as HTMLElement).click());
};
const wait = () => act(async () => new Promise((r) => setTimeout(r, 350)));

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  client.getSuggestionFocus.mockReset().mockResolvedValue({ ok: true, value: STATE });
  client.listFocusCategories.mockReset().mockResolvedValue({
    ok: true,
    value: { categories: [category('c1', 'Laptops'), category('c2', 'Televisions')], total: 1247 },
  });
  client.saveSuggestionFocus.mockReset().mockResolvedValue({ ok: true, value: true });
  client.toast.success.mockReset();
  client.toast.error.mockReset();
  openUpgrade.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('CatalogFocus', () => {
  it('shows nothing for a brand without a catalog, or when the read fails', async () => {
    client.getSuggestionFocus.mockResolvedValue({ ok: true, value: { ...STATE, categories: 0 } });
    await render();
    expect(strip()).toBeNull();
    client.getSuggestionFocus.mockResolvedValue({ ok: false, code: 'failed' });
    await render();
    expect(strip()).toBeNull();
  });

  it('shows the focus, the next in turn and the round', async () => {
    await render();
    const text = strip()?.textContent ?? '';
    expect(text).toContain('1,248 categories, 38,420 products');
    expect(text).toContain('Phones');
    expect(text).toContain('Next in turn, best-selling first:');
    expect(text).toContain('Headphones · Smart watches');
    expect(text).toContain('Round 1: 10 of 1,245 categories had their turn');
    expect(button('Choose focus categories')).toBeTruthy();
  });

  it('leaves the choice to admins and managers', async () => {
    await render(false);
    expect(strip()).not.toBeNull();
    expect(button('Choose focus categories')).toBeUndefined();
  });

  it('saves the categories picked and the order, then reads the strip again', async () => {
    await render();
    await click(button('Choose focus categories'));
    await wait();
    // The saved focus apart: the pages leave it out.
    expect(client.listFocusCategories).toHaveBeenCalledWith('b1', {
      search: '',
      order: 'best_selling',
      offset: 0,
      exclude: ['f1'],
    });
    expect(document.body.textContent).toContain('2 of 1,247 categories shown');
    await click(document.querySelector('[aria-label="Laptops"]'));
    // At the plan's limit, the others can't be ticked.
    expect(document.body.textContent).toContain("2 of 2 focus categories: your plan's most");
    expect(
      document.querySelector('[aria-label="Televisions"]')?.hasAttribute('data-disabled'),
    ).toBe(true);
    await click(document.querySelector('[role="radio"][aria-checked="false"]'));
    await wait();
    expect(client.listFocusCategories).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ order: 'largest' }),
    );
    await click(button('Save'));
    expect(client.saveSuggestionFocus).toHaveBeenCalledWith('b1', ['f1', 'c1'], 'largest');
    expect(client.toast.success).toHaveBeenCalled();
    expect(client.getSuggestionFocus).toHaveBeenCalledTimes(2);
  });

  it('says the categories come from the feed and links to the catalog', async () => {
    await render();
    await click(button('Choose focus categories'));
    await wait();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain(
      'Categories come from your product feed: it has 1,248 categories.',
    );
    const link = [...(dialog?.querySelectorAll('a') ?? [])].find(
      (a) => a.textContent === 'Manage catalog',
    );
    expect(link?.getAttribute('href')).toBe(
      '/dashboard/settings/integrations?integration=product-catalog',
    );
  });

  it("says the plan's limit when the server refuses more", async () => {
    client.saveSuggestionFocus.mockResolvedValue({ ok: false, code: 'too_many' });
    await render();
    await click(button('Choose focus categories'));
    await wait();
    await click(button('Save'));
    expect(client.toast.error).toHaveBeenCalledWith('Your plan keeps 2 focus categories at most.');
  });

  it('opens the upgrade dialog in a read-only workspace', async () => {
    await render(true, true);
    await click(button('Choose focus categories'));
    await wait();
    await click(button('Save'));
    expect(client.saveSuggestionFocus).not.toHaveBeenCalled();
    expect(openUpgrade).toHaveBeenCalledWith('Changing the focus categories needs a plan');
  });
});
