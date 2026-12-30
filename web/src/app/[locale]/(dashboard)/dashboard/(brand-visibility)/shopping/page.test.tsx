import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { productRows } from '@/lib/shopping/products';

/**
 * Visibility's Product Visibility tab: each view reads only what it shows,
 * when it is opened, every read at once (they are fetches to Visibility's
 * read route, which run side by side); the plan's lock and Shopping mode off
 * read nothing they don't show.
 */

const reads = vi.hoisted(() => ({
  getBrandMarketCountries: vi.fn(),
  getShoppingFilterOptions: vi.fn(),
  getProductSources: vi.fn(),
  getShoppingAmazonShareDropAlert: vi.fn(),
  getShoppingOverview: vi.fn(),
  getShoppingShelf: vi.fn(),
  getShoppingAiOrders: vi.fn(),
  getShoppingDestinations: vi.fn(),
  getShoppingProducts: vi.fn(),
  getShoppingBestSellers: vi.fn(),
  getOwnProducts: vi.fn(),
  getShoppingCategories: vi.fn(),
  getShoppingActionResults: vi.fn(),
  getShoppingSearchAppearance: vi.fn(),
  getOpenAiIndexRead: vi.fn(),
  getCompetitorSummary: vi.fn(),
  getCompetitorProducts: vi.fn(),
}));
vi.mock('@/lib/visibility-reads', () => reads);
vi.mock('@/lib/actions/shopping', () => ({
  sendShoppingActions: vi.fn(),
  getProductMatchScores: vi.fn(),
}));
vi.mock('@/lib/actions/shopping-openai-index', () => ({ setOpenAiProductFeed: vi.fn() }));
const setBrandShoppingMode = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/brand', () => ({ setBrandShoppingMode }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
const access = vi.hoisted(() => ({ plan: true, canManage: true }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({
    canUse: (feature: string) => access.plan || feature !== 'shopping_analytics',
    requiredPlanFor: () => 'Growth',
  }),
}));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: access.canManage }),
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: (fn: () => unknown) => fn }),
}));
vi.mock('@/hooks/use-integration-connect', () => ({
  useIntegrationConnect: () => ({ connecting: false, connect: vi.fn() }),
}));
vi.mock('../../traffic/_bots-connect', () => ({ BotsSource: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => analytics);
// The brand's first run, as useFirstRun reads it; none unless a test sets one.
const firstRun = vi.hoisted(() => ({ run: null as unknown, enabled: [] as boolean[] }));
vi.mock('@/hooks/use-first-run', () => ({
  useFirstRun: ({ enabled = true }: { enabled?: boolean } = {}) => {
    firstRun.enabled.push(enabled);
    return enabled ? firstRun.run : null;
  },
}));

// The charts measure their box; this jsdom has no ResizeObserver.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

// The brand store keeps its state in localStorage, which this jsdom lacks.
vi.hoisted(() => {
  const memory = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, String(value)),
      removeItem: (key: string) => memory.delete(key),
      clear: () => memory.clear(),
    },
  });
});

const { chatPage } = vi.hoisted(() => ({ chatPage: vi.fn() }));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPageContext: chatPage,
}));
const { default: ShoppingPage } = await import('./page');
const { useBrandStore } = await import('@/stores/use-brand-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BRAND = '11111111-1111-1111-1111-111111111111';
const shop = {
  id: BRAND,
  name: 'Brewline Coffee',
  slug: 'brewline',
  domains: [],
  shoppingModeEnabled: true,
  siteType: 'ecommerce',
};

const shelf = {
  rows: [],
  stats: { slots: 10, ownSlots: 3, products: 2, fromCatalog: false, channels: [] },
  catalogProducts: null,
};

let container: HTMLDivElement;
let root: Root;

/** Every read's answer: what each view needs to draw. */
function answer() {
  reads.getBrandMarketCountries.mockResolvedValue(['US']);
  reads.getShoppingFilterOptions.mockResolvedValue({
    platforms: ['chatgpt-shopping'],
    regions: [],
  });
  reads.getProductSources.mockResolvedValue({
    catalog: [],
    google: null,
    merchantCenterOffered: false,
  });
  reads.getShoppingAmazonShareDropAlert.mockResolvedValue(null);
  reads.getShoppingOverview.mockResolvedValue({
    kpis: { shoppingCardRateSampleSize: 12 },
    charts: {
      platformCardRate: [],
      ownPresenceTrend: [{ date: '2026-11-01', ownCards: 1, totalCards: 4 }],
    },
  });
  reads.getShoppingShelf.mockResolvedValue(shelf);
  reads.getShoppingAiOrders.mockResolvedValue({
    orders: 0,
    previousOrders: 0,
    revenue: null,
    previousRevenue: null,
    channels: [],
  });
  reads.getShoppingDestinations.mockResolvedValue({
    split: null,
    priceAlerts: [],
    priceDifferences: { compared: 3, total: 0, products: [] },
    soldOut: { shown: 3, total: 0, products: [] },
  });
  reads.getShoppingProducts.mockResolvedValue(null);
  reads.getShoppingBestSellers.mockResolvedValue({
    source: null,
    best: 0,
    soldOut: 0,
    unmatched: 0,
    products: [],
  });
  reads.getOwnProducts.mockResolvedValue([]);
  reads.getShoppingCategories.mockResolvedValue(null);
  reads.getShoppingActionResults.mockResolvedValue({});
  reads.getShoppingSearchAppearance.mockResolvedValue({ state: 'not_connected', pages: [] });
  reads.getOpenAiIndexRead.mockResolvedValue({ directFeed: false, ownCards: 0 });
  reads.getCompetitorSummary.mockResolvedValue([]);
  reads.getCompetitorProducts.mockResolvedValue([]);
}

async function render(path = '/dashboard/shopping') {
  window.history.replaceState(null, '', path);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ShoppingPage />
      </NextIntlClientProvider>,
    );
  });
}

const called = () =>
  Object.entries(reads)
    .filter(([, fn]) => fn.mock.calls.length > 0)
    .map(([name]) => name)
    .sort();

beforeEach(() => {
  for (const fn of Object.values(reads)) fn.mockReset();
  setBrandShoppingMode.mockReset();
  answer();
  access.plan = true;
  access.canManage = true;
  firstRun.run = null;
  firstRun.enabled = [];
  analytics.track.mockClear();
  window.localStorage.clear();
  useBrandStore.setState({ brands: [shop as never], activeBrandId: BRAND, loaded: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

describe('the Product Visibility tab', () => {
  it('opens on the Shelf, reading only what the Shelf shows', async () => {
    await render();
    expect(called()).toEqual(
      [
        'getBrandMarketCountries',
        'getProductSources',
        'getShoppingAiOrders',
        'getShoppingAmazonShareDropAlert',
        'getShoppingDestinations',
        'getShoppingFilterOptions',
        'getShoppingOverview',
        'getShoppingShelf',
      ].sort(),
    );
    // Every one once, for this brand.
    for (const name of called()) {
      expect(reads[name as keyof typeof reads]).toHaveBeenCalledTimes(1);
      expect(reads[name as keyof typeof reads].mock.calls[0][0]).toBe(BRAND);
    }
    // The views are a second row, as Mentions'.
    expect([...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual([
      'Shelf',
      'Categories',
      'Products',
      'Readiness',
      'Competitors',
    ]);
    // "Why Ansvisor Product Visibility?" is an icon in the header, named on hover.
    const why = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Why Ansvisor Product Visibility?"]',
    )!;
    expect(why.textContent).toBe('');
    expect(why.closest('[data-slot="header-icon-action"]')).not.toBeNull();
  });

  it("sends the window's reads together, not one after another", async () => {
    // None answers: the window's reads still all go out.
    for (const fn of Object.values(reads)) fn.mockReturnValue(new Promise(() => {}));
    // The market the brand had last in this browser: no wait for its countries.
    window.localStorage.setItem(`aeo:shopping-market-default:${BRAND}`, 'us');
    await render();
    expect(reads.getShoppingShelf).toHaveBeenCalledTimes(1);
    expect(reads.getShoppingOverview).toHaveBeenCalledTimes(1);
    expect(reads.getShoppingDestinations).toHaveBeenCalledTimes(1);
    expect(reads.getShoppingAiOrders).toHaveBeenCalledTimes(1);
    expect(reads.getShoppingShelf.mock.calls[0][1]).toMatchObject({ chatgptMarket: 'us' });
  });

  it('reads a view’s own data only when it opens', async () => {
    await render();
    expect(reads.getCompetitorSummary).not.toHaveBeenCalled();
    const tab = (name: string) =>
      [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
        (t) => t.textContent === name,
      )!;
    await act(async () => tab('Competitors').click());
    expect(reads.getCompetitorSummary).toHaveBeenCalledTimes(1);
    expect(reads.getCompetitorProducts).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?tab=competitors');
    // Back on the Shelf: what it read is kept, not read again.
    await act(async () => tab('Shelf').click());
    expect(reads.getShoppingShelf).toHaveBeenCalledTimes(1);
  });

  it('opens the view its address names, without reading the Shelf first', async () => {
    await render('/dashboard/shopping?tab=categories');
    expect(reads.getShoppingCategories).toHaveBeenCalledTimes(1);
    expect(reads.getShoppingShelf).not.toHaveBeenCalled();
    expect(reads.getShoppingAiOrders).not.toHaveBeenCalled();
  });

  it('reads none of the views’ data on a plan without it', async () => {
    access.plan = false;
    await render();
    expect(reads.getShoppingShelf).not.toHaveBeenCalled();
    expect(reads.getShoppingDestinations).not.toHaveBeenCalled();
    expect(reads.getShoppingAiOrders).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Upgrade for full shopping analytics');
    // The plan gate shown, counted once, by its feature.
    expect(analytics.track.mock.calls).toEqual([
      ['upgrade_wall_shown', { feature: 'shopping_analytics', reason: 'plan', source: 'shopping' }],
    ]);
  });

  it('offers to turn Shopping mode on for an e-commerce brand that has it off, to admins and managers', async () => {
    useBrandStore.setState({
      brands: [{ ...shop, shoppingModeEnabled: false } as never],
      activeBrandId: BRAND,
    });
    setBrandShoppingMode.mockResolvedValue({ promptsUpdated: 4 });
    await render();
    const off = container.querySelector('[data-testid="shopping-off"]')!;
    expect(off.textContent).toContain('Shopping mode is off for Brewline Coffee');
    const button = [...off.querySelectorAll('button')].find(
      (b) => b.textContent === 'Turn on Shopping mode',
    )!;
    await act(async () => button.click());
    expect(setBrandShoppingMode).toHaveBeenCalledWith(BRAND, true);
    expect(useBrandStore.getState().brands[0].shoppingModeEnabled).toBe(true);
    expect(container.querySelector('[data-testid="shopping-off"]')).toBeNull();
  });

  it('tells an analyst who can turn it on, with no switch', async () => {
    access.canManage = false;
    useBrandStore.setState({
      brands: [{ ...shop, shoppingModeEnabled: false } as never],
      activeBrandId: BRAND,
    });
    await render();
    const off = container.querySelector('[data-testid="shopping-off"]')!;
    expect(off.textContent).toContain(
      "Admins and managers can turn it on in the brand's settings.",
    );
    expect(off.querySelector('button')).toBeNull();
  });
});

/**
 * A brand without a shopping card yet (a first run) and without a catalog:
 * every view says what it will show and where the answers are, with "Add
 * feed", never a bare empty table.
 */
describe('before the first shopping card', () => {
  const noCards = () =>
    reads.getShoppingOverview.mockResolvedValue({
      kpis: { shoppingCardRateSampleSize: 0 },
      charts: { platformCardRate: [], ownPresenceTrend: [] },
    });
  const tab = (name: string) =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (t) => t.textContent === name,
    )!;
  const addFeed = () => container.querySelector('[data-slot="add-feed"] a');

  it('says what each view will show, the first run’s progress and Add feed', async () => {
    noCards();
    firstRun.run = {
      brandId: BRAND,
      queued: false,
      progress: { current: 16, total: 300 },
      left: null,
    };
    await render();
    const empty = () => container.querySelector('[data-slot="shopping-no-cards"]')!;
    expect(empty().textContent).toContain('Your AI shelf will show here');
    expect(empty().textContent).toContain('Your first answers are arriving (16 of 300).');
    expect(addFeed()!.getAttribute('href')).toBe(
      '/dashboard/settings/integrations?integration=product-catalog',
    );
    // The first run is read only while there is no card.
    expect(firstRun.enabled).toContain(true);
    for (const [name, title] of [
      ['Categories', 'Your categories will show here'],
      ['Products', 'Your products will show here'],
      ['Readiness', 'Your readiness checklist will show here'],
      ['Competitors', "Your competitors' products will show here"],
    ]) {
      await act(async () => tab(name).click());
      expect(empty().textContent).toContain(title);
      expect(addFeed()).not.toBeNull();
    }
  });

  it('leaves Add feed out for a brand with a catalog', async () => {
    noCards();
    reads.getProductSources.mockResolvedValue({
      catalog: [{ id: 's1' }],
      google: null,
      merchantCenterOffered: false,
    });
    await render();
    expect(container.querySelector('[data-slot="shopping-no-cards"]')).not.toBeNull();
    expect(addFeed()).toBeNull();
  });

  it('reads no first run once the brand has cards', async () => {
    await render();
    expect(container.querySelector('[data-slot="shopping-no-cards"]')).toBeNull();
    expect(firstRun.enabled.every((on) => !on)).toBe(true);
  });

  it('offers Add feed on Categories while the brand has no catalog', async () => {
    await render('/dashboard/shopping?tab=categories');
    expect(addFeed()?.textContent).toBe('Add feed');
    expect(container.textContent).toContain('Your catalog has no categories yet.');
  });
});

describe("what Chat's side panel sees (the owner's plan, step 9)", () => {
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  it('sends its period and the view open; on Products, the catalog products on screen by id', async () => {
    await render();
    await settle();
    expect(chatPage.mock.lastCall![0]).toEqual({
      pageName: 'Product Visibility',
      dateRange: { from: '30d', to: null, label: 'Last 30 days' },
      filters: [],
      view: { tab: 'shelf' },
    });
    act(() => root.unmount());
    root = createRoot(container);
    reads.getShoppingProducts.mockResolvedValue({
      rows: productRows(
        [
          {
            id: 'p1',
            title: 'Ridge 30L Backpack',
            url: null,
            productType: 'Backpacks',
            brand: 'Northwind',
            description: null,
            image: null,
            category: null,
            price: 119,
            currency: 'USD',
            inStock: true,
            hasGtin: false,
          },
        ],
        [],
        [],
      ),
      total: 1,
    });
    await render('/dashboard/shopping?tab=products');
    await settle();
    expect(chatPage.mock.lastCall![0].view).toEqual({
      tab: 'products',
      rows: [{ ref: 'p1', label: 'Ridge 30L Backpack' }],
      total: 1,
    });
  });

  it("reads the best sellers AI never shows on Products with a catalog, not by the page's filters", async () => {
    await render('/dashboard/shopping?tab=products');
    await settle();
    expect(reads.getShoppingBestSellers).not.toHaveBeenCalled();
    act(() => root.unmount());
    root = createRoot(container);
    reads.getProductSources.mockResolvedValue({
      catalog: [{ id: 's1', kind: 'feed_url', products: 1, lastSyncedAt: null, lastStatus: 'ok' }],
      google: null,
      merchantCenterOffered: false,
    });
    await render('/dashboard/shopping?tab=products');
    await settle();
    expect(reads.getShoppingBestSellers.mock.calls).toEqual([[BRAND]]);
  });
});
