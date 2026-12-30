import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { SOON_INTEGRATIONS } from '@/config/integrations-soon';
import { GUIDE_INTEGRATIONS } from '@/config/integrations-guides';
import type { IntegrationReport } from './integration-status';
import type { Brand } from '@/types';

// An in-memory localStorage for the brand store, before it loads: the test environment has none.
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

/**
 * Each provider's status as the API answers it: a failure is a read that
 * didn't come back (timed out or failed), a promise one still on its way.
 */
type StatusAnswer =
  | string
  | { ok: false; reason: 'timeout' | 'failed' }
  | Promise<{ ok: true; value: string }>;
const statuses: Record<string, StatusAnswer> = {};
/** The server's config: whether it offers Merchant Center, null when it can't be read. */
const config = vi.hoisted(() => ({
  answer: { googleMerchantCenter: true } as
    | { googleMerchantCenter: boolean }
    | null
    | Promise<{ googleMerchantCenter: boolean } | null>,
}));
const integrations = vi.hoisted(() => ({
  disconnectIntegration: vi.fn(),
  getGscBrandMappings: vi.fn(),
  setBrandGscProperty: vi.fn(),
  getGaBrandMappings: vi.fn(),
  setBrandGaProperty: vi.fn(),
  // Google per brand (PR 15): one brand, so the overview stays out of the way.
  getGoogleAccountsOverview: vi.fn(async () => []),
}));
vi.mock('@/lib/actions/integrations', () => integrations);
// The Built in cards and the Google-per-brand overview link with it.
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const client = vi.hoisted(() => ({
  readIntegrationStatus: vi.fn(),
  readIntegrationsConfig: vi.fn(),
  readGscProperties: vi.fn(),
  readGaProperties: vi.fn(),
  INTEGRATION_READ_TIMEOUT_MS: 10_000,
  withReadTimeout: <T,>(promise: Promise<T>) => promise,
  isTimeout: (err: unknown) => (err as { name?: string })?.name === 'TimeoutError',
}));
vi.mock('@/lib/integrations-client', () => client);
/** Where each provider's sign-in comes back to, as its panel asks for it. */
const returnsTo = vi.hoisted(() => ({}) as Record<string, () => string>);
vi.mock('@/hooks/use-integration-connect', () => ({
  useIntegrationConnect: (provider: string, { callbackUrl }: { callbackUrl: () => string }) => {
    returnsTo[provider] = callbackUrl;
    return { connecting: false, connect: vi.fn() };
  },
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
const plan = vi.hoisted(() => ({ isCloud: true, ownPlanId: 'growth' }));
vi.mock('@/components/providers/plan-provider', () => ({ usePlanContext: () => plan }));
// Coming soon's requests (tested beside them): none asked for yet.
const requests = vi.hoisted(() => ({
  readIntegrationRequests: vi.fn(),
  setIntegrationRequest: vi.fn(),
  sendIntegrationRequest: vi.fn(),
}));
vi.mock('@/lib/actions/integration-requests', () => requests);

/**
 * The panels read on their own (tested beside them): here they stand by their
 * names and report the state each test gives them, as the real ones report
 * theirs. The catalog card keeps how it reports its reads and its stores.
 */
const panelStates = vi.hoisted(
  () => ({}) as Record<string, { state: string; label?: string; meta?: string } | null>,
);
const catalogCard = vi.hoisted(() => ({
  onSources: null as null | ((read: { brandId: string; sources: unknown[] | null } | null) => void),
  onStores: null as null | ((stores: unknown) => void),
}));
vi.mock('./catalog-sources-card', () => ({
  CatalogSourcesCard: ({
    onSources,
    onStores,
  }: {
    onSources: typeof catalogCard.onSources;
    onStores: typeof catalogCard.onStores;
  }) => {
    catalogCard.onSources = onSources;
    catalogCard.onStores = onStores;
    return <div data-card="catalog">Product catalog</div>;
  },
}));
vi.mock('./merchant-center-accounts', () => ({ MerchantCenterAccounts: () => null }));
vi.mock('./catalog-category-pages', () => ({
  CatalogCategoryPages: ({ refreshKey }: { refreshKey: number }) => (
    <div data-card="categories">{refreshKey}</div>
  ),
}));
vi.mock('./topic-categories', () => ({ TopicCategories: () => null }));
for (const [file, name, key] of [
  ['./webflow-card', 'WebflowCard', 'webflow'],
  ['./wordpress-card', 'WordPressCard', 'wordpress'],
  ['./framer-card', 'FramerCard', 'framer'],
  ['./wix-card', 'WixCard', 'wix'],
  ['./indexnow-card', 'IndexNowCard', 'indexnow'],
  ['./bing-webmaster-card', 'BingWebmasterCard', 'bing-webmaster-tools'],
  ['./slack-card', 'SlackCard', 'slack'],
  ['./hubspot-card', 'HubspotCard', 'hubspot'],
] as const) {
  vi.doMock(file, async () => {
    const { useReportIntegration } = await import('./integration-status');
    return {
      [name]: () => {
        useReportIntegration(key, (panelStates[key] as IntegrationReport | undefined) ?? null);
        return (
          <div data-card={key}>
            <a href={`#${key}`}>{key}</a>
          </div>
        );
      },
    };
  });
}
// Data warehouse export (00645): its own panel, which reads with server actions.
vi.doMock('./warehouse-export-card', async () => {
  const { useReportIntegration } = await import('./integration-status');
  return {
    WAREHOUSE_EXPORT_KEY: 'warehouse-export',
    WarehouseExportCard: () => {
      useReportIntegration(
        'warehouse-export',
        (panelStates['warehouse-export'] as IntegrationReport | undefined) ?? null,
      );
      return <div data-card="warehouse-export" />;
    },
  };
});
// ChatGPT Business Hub (BUSINESS_HUB_ENABLED, read on the server): off unless a test turns it on.
const businessHub = vi.hoisted(() => ({ readBusinessHubSetup: vi.fn() }));
vi.mock('@/lib/actions/business-hub-setup', () => businessHub);

const { IntegrationsSection } = await import('./integrations-section');
const { DemoBrandContext } = await import('@/components/providers/demo-brand-provider');
const { useBrandStore } = await import('@/stores/use-brand-store');
const { toast } = await import('sonner');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Settings › Integrations as cards and a drawer: a card per live integration
 * with its state as its panel read it, filter tabs, the panels in a drawer
 * (kept mounted, each reading on its own), Built in and Coming soon.
 */

const brand: Brand = {
  id: '11111111-1111-4111-8111-111111111111',
  organizationId: 'org1',
  name: 'Acme',
  slug: 'acme',
  shoppingModeEnabled: false,
  isActive: true,
  isDemo: false,
  domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.example', isPrimary: true }],
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
};

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(statuses)) delete statuses[key];
  for (const key of Object.keys(panelStates)) delete panelStates[key];
  catalogCard.onSources = null;
  catalogCard.onStores = null;
  plan.isCloud = true;
  config.answer = { googleMerchantCenter: true };
  client.readIntegrationsConfig.mockImplementation(async () => config.answer);
  businessHub.readBusinessHubSetup.mockResolvedValue({ enabled: false });
  requests.readIntegrationRequests.mockResolvedValue({ ok: true, keys: [], sentToday: 0 });
  client.readIntegrationStatus.mockImplementation(async (provider: string) => {
    const status = statuses[provider] ?? 'not_connected';
    if (typeof status === 'string') return { ok: true, value: status };
    return status;
  });
  useBrandStore.setState({ brands: [brand], activeBrandId: brand.id });
  window.history.replaceState(null, '', '/dashboard/settings/integrations');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

/** `isLocked`: a read-only workspace (plan not active). `isDemo`: the demo brand on screen. */
async function render(isLocked = false, isDemo = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <DemoBrandContext.Provider
          value={{ isDemo, demoBrand: null, offer: 'trial', neverSubscribed: false }}
        >
          <UpgradeDialogContext.Provider
            value={{
              isLocked: isLocked || isDemo,
              isDemo,
              reason: isDemo ? 'demo' : 'ended',
              adminName: null,
              openUpgrade,
            }}
          >
            <IntegrationsSection />
          </UpgradeDialogContext.Provider>
        </DemoBrandContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

/** A card on the page, by its key. */
const tile = (key: string) =>
  container.querySelector<HTMLButtonElement>(`[data-integration-tile="${key}"]`);
const tileKeys = () =>
  [...container.querySelectorAll<HTMLElement>('[data-integration-tile]')].map(
    (t) => t.dataset.integrationTile,
  );
/** A card's state: its badge's state, its words and its meta line. */
const stateOf = (key: string) => {
  const card = tile(key)!;
  const badge = card.querySelector<HTMLElement>('[data-slot="integration-status"]')!;
  return {
    state: badge.dataset.state,
    badge: badge.textContent,
    meta: card.querySelector('[data-slot="integration-meta"]')?.textContent ?? null,
  };
};
/** A panel in the drawer, by its first key. */
const panel = (key: string) =>
  document.querySelector<HTMLElement>(`[data-integration-panel="${key}"]`);
const drawer = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const drawerOpen = () => !!drawer() && !drawer()!.hasAttribute('hidden');
/** The filter tabs: each one's words and count. */
const filters = () =>
  [...container.querySelectorAll<HTMLButtonElement>('[data-filter]')].map((b) => b.textContent);
const filter = (name: string) =>
  container.querySelector<HTMLButtonElement>(`[data-filter="${name}"]`)!;
const byText = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('p')].find((p) => p.textContent === text) ?? null;

describe('IntegrationsSection cards', () => {
  it('shows a card per live integration, in its group, with the filter tabs and their counts', async () => {
    await render();
    expect(tileKeys()).toEqual([
      'warehouse-export',
      'google-search-console',
      'google-analytics',
      'google-sheets',
      'google-docs',
      'notion',
      'merchant-center',
      'product-catalog',
      'webflow',
      'wordpress',
      'framer',
      'wix',
      'github',
      'ghost',
      'contentful',
      'strapi',
      'directus',
      'payload',
      'sanity',
      'indexnow',
      'bing-webmaster-tools',
      'slack',
      'hubspot',
    ]);
    expect(tile('webflow')!.textContent).toContain('CMS');
    expect(tile('slack')!.textContent).toContain('Alerts & CRM');
    expect(tile('product-catalog')!.textContent).toContain('Store');
    expect(filters()).toEqual([
      `All${23 + 3 + GUIDE_INTEGRATIONS.length}`,
      'Connected0',
      'Built in3',
      'Data',
      'Stores',
      'CMS',
      'Workflow',
      'Reporting',
      'Alerts & CRM',
      'Security',
      'AI builders',
      `Soon${SOON_INTEGRATIONS.length - 1}`,
    ]);
    expect(filter('all').getAttribute('aria-pressed')).toBe('true');
  });

  it('says each card’s state from what its panel read', async () => {
    statuses['google-search-console'] = 'connected';
    statuses['google-analytics'] = 'not_configured';
    panelStates.webflow = { state: 'connected', meta: 'Site: Acme · Blog Posts' };
    panelStates.slack = { state: 'not_configured' };
    panelStates.indexnow = { state: 'off', label: 'Off for this brand', meta: 'Webflow' };
    panelStates.hubspot = { state: 'attention', label: 'Reconnect' };
    await render();
    expect(stateOf('google-search-console')).toMatchObject({
      state: 'connected',
      badge: 'Connected',
    });
    expect(stateOf('google-analytics')).toEqual({
      state: 'soon',
      badge: 'Coming soon',
      meta: null,
    });
    expect(stateOf('merchant-center')).toMatchObject({
      state: 'not_connected',
      badge: 'Not connected',
    });
    expect(tile('merchant-center')!.textContent).toContain('Connect');
    expect(stateOf('webflow')).toEqual({
      state: 'connected',
      badge: 'Connected',
      meta: 'Site: Acme · Blog Posts',
    });
    expect(tile('webflow')!.textContent).toContain('Manage');
    expect(stateOf('slack')).toMatchObject({ state: 'soon', meta: null });
    expect(stateOf('indexnow')).toMatchObject({ badge: 'Off for this brand', meta: 'Webflow' });
    expect(stateOf('hubspot')).toMatchObject({ state: 'attention', badge: 'Reconnect' });
    // Coloured by state, with a dark-theme pair.
    const ok = tile('webflow')!.querySelector('[data-slot="integration-status"]')!;
    expect(ok.className).toContain('dark:text-emerald-400');
    const warn = tile('hubspot')!.querySelector('[data-slot="integration-status"]')!;
    expect(warn.className).toContain('dark:text-amber-400');
    // Connected: Search Console and Webflow.
    expect(filter('connected').textContent).toBe('Connected2');
  });

  it("says the product catalog's state and each store's from the catalog card's reads", async () => {
    await render();
    expect(stateOf('product-catalog').state).toBe('checking');
    await act(async () => {
      catalogCard.onStores!({
        connectors: [
          { kind: 'woocommerce', label: 'WooCommerce', fields: [] },
          { kind: 'bigcommerce', label: 'BigCommerce', fields: [] },
        ],
        ready: true,
        signIns: [],
      });
      catalogCard.onSources!({ brandId: brand.id, sources: [] });
    });
    expect(stateOf('product-catalog')).toMatchObject({ state: 'empty', badge: 'No catalog yet' });
    expect(tile('product-catalog')!.textContent).toContain('Add feed');
    expect(stateOf('woocommerce')).toMatchObject({ state: 'not_connected' });
    expect(tileKeys()).toContain('bigcommerce');

    await act(async () =>
      catalogCard.onSources!({
        brandId: brand.id,
        sources: [
          { id: 's1', kind: 'feed_url', products: 3, lastStatus: 'ok' },
          {
            id: 's2',
            kind: 'woocommerce',
            account: 'shop.acme.example',
            products: 2,
            lastStatus: 'ok',
          },
        ],
      }),
    );
    expect(stateOf('product-catalog')).toEqual({
      state: 'connected',
      badge: 'Connected',
      meta: '2 sources · 5 products',
    });
    expect(stateOf('woocommerce')).toEqual({
      state: 'connected',
      badge: 'Connected',
      meta: 'shop.acme.example',
    });
    expect(stateOf('bigcommerce').state).toBe('not_connected');
  });

  it('filters by group, Connected, Built in and Soon, and keeps the filter in the address', async () => {
    panelStates.slack = { state: 'connected' };
    await render();
    await act(async () => filter('cms').click());
    expect(tileKeys()).toEqual([
      'webflow',
      'wordpress',
      'framer',
      'wix',
      'github',
      'ghost',
      'contentful',
      'strapi',
      'directus',
      'payload',
      'sanity',
      'indexnow',
      'bing-webmaster-tools',
    ]);
    expect(window.location.search).toBe('?filter=cms');
    // Built in has no CMS; Soon's CMSs are there, without "Don't see yours?".
    expect(container.querySelector('[data-built-in]')).toBeNull();
    const soonCms = [...container.querySelectorAll<HTMLElement>('[data-soon]')].map(
      (s) => s.dataset.soon,
    );
    expect(soonCms).toEqual(
      SOON_INTEGRATIONS.filter((item) => item.category === 'cms').map((item) => item.key),
    );

    await act(async () => filter('connected').click());
    expect(tileKeys()).toEqual(['slack']);
    expect(container.querySelector('[data-soon]')).toBeNull();

    await act(async () => filter('builtin').click());
    expect(tileKeys()).toEqual([]);
    expect(
      [...container.querySelectorAll<HTMLElement>('[data-built-in]')].map((b) => b.dataset.builtIn),
    ).toEqual(['dataforseo', 'keyword-planner', 'mcp']);

    await act(async () => filter('soon').click());
    expect(tileKeys()).toEqual([]);
    expect(container.querySelector('[data-soon="other"]')).not.toBeNull();

    await act(async () => filter('all').click());
    expect(window.location.search).toBe('');
  });

  it('opens on the filter the address names', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/integrations?filter=alerts');
    await render();
    expect(tileKeys()).toEqual(['slack', 'hubspot']);
    expect(filter('alerts').getAttribute('aria-pressed')).toBe('true');
  });

  it('says so when nothing is connected yet', async () => {
    await render();
    await act(async () => filter('connected').click());
    expect(container.textContent).toContain('Nothing is connected yet.');
  });
});

describe('IntegrationsSection drawer', () => {
  it('keeps every panel mounted, hidden, and opens a card’s own panel in the drawer', async () => {
    await render();
    // Every panel read already, before any is open.
    expect(client.readIntegrationStatus).toHaveBeenCalledWith('google-search-console');
    expect(client.readIntegrationStatus).toHaveBeenCalledWith('google-analytics');
    expect(document.querySelector('[data-card="webflow"]')).not.toBeNull();
    expect(drawerOpen()).toBe(false);

    await act(async () => tile('webflow')!.click());
    expect(drawerOpen()).toBe(true);
    expect(drawer()!.querySelector('[data-slot="sheet-title"]')!.textContent).toBe('Webflow');
    expect(panel('webflow')!.hidden).toBe(false);
    expect(panel('webflow')!.querySelector('[data-card="webflow"]')).not.toBeNull();
    // The others stay mounted, hidden.
    expect(panel('slack')!.hidden).toBe(true);
    expect(panel('google-search-console')!.hidden).toBe(true);
    expect(window.location.search).toBe('?integration=webflow');
    expect(tile('webflow')!.getAttribute('aria-expanded')).toBe('true');
  });

  it("shows Search Console's own panel: its Connect, set-up line and Google per brand", async () => {
    plan.isCloud = false;
    statuses['google-search-console'] = 'not_configured';
    await render();
    await act(async () => tile('google-search-console')!.click());
    const gsc = panel('google-search-console')!;
    expect(gsc.textContent).toContain('COMPOSIO_GSC_AUTH_CONFIG_ID');
    expect(gsc.textContent).toContain('Real search queries and impressions');
    // Google per brand is under both Google panels.
    expect(panel('google-accounts')!.hidden).toBe(false);
    await act(async () => tile('google-analytics')!.click());
    expect(panel('google-accounts')!.hidden).toBe(false);
    expect(panel('google-search-console')!.hidden).toBe(true);
    await act(async () => tile('webflow')!.click());
    expect(panel('google-accounts')!.hidden).toBe(true);
  });

  it('opens the product catalog, with Merchant Center’s panel above it, and a store’s card on it', async () => {
    await render();
    await act(async () => {
      catalogCard.onStores!({
        connectors: [{ kind: 'woocommerce', label: 'WooCommerce', fields: [] }],
        ready: true,
        signIns: [],
      });
    });
    await act(async () => tile('merchant-center')!.click());
    expect(panel('merchant-center')!.hidden).toBe(false);
    expect(panel('product-catalog')!.hidden).toBe(false);
    // The catalog's card opens the same group: Merchant Center, then the catalog.
    await act(async () => tile('product-catalog')!.click());
    expect(panel('merchant-center')!.hidden).toBe(false);
    expect(panel('product-catalog')!.hidden).toBe(false);

    await act(async () => tile('woocommerce')!.click());
    expect(panel('merchant-center')!.hidden).toBe(true);
    expect(panel('product-catalog')!.hidden).toBe(false);
    expect(drawer()!.textContent).toContain('Connect WooCommerce under Connect a store, below.');
  });

  it.each([
    ['?integration=hubspot', 'hubspot'],
    ['#slack', 'slack'],
    ['#google-analytics', 'google-analytics'],
    ['#product-catalog', 'product-catalog'],
  ])('opens the panel an address names (%s)', async (address, key) => {
    window.history.replaceState(null, '', `/dashboard/settings/integrations${address}`);
    await render();
    expect(drawerOpen()).toBe(true);
    expect(panel(key)!.hidden).toBe(false);
    // The address names it as ?integration=, with no anchor left.
    expect(window.location.search).toBe(`?integration=${key}`);
    expect(window.location.hash).toBe('');
  });

  it("opens Merchant Center's panel once the server's config offers it", async () => {
    let offer!: (answer: { googleMerchantCenter: boolean }) => void;
    config.answer = new Promise((resolve) => (offer = resolve));
    window.history.replaceState(null, '', '/dashboard/settings/integrations#merchant-center');
    await render();
    expect(drawerOpen()).toBe(false);
    await act(async () => offer({ googleMerchantCenter: true }));
    expect(drawerOpen()).toBe(true);
    expect(panel('merchant-center')!.hidden).toBe(false);
  });

  it('opens the product catalog for a store link when the store has no card here', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/integrations#woocommerce');
    await render();
    expect(drawerOpen()).toBe(false);
    await act(async () => catalogCard.onStores!(null));
    expect(drawerOpen()).toBe(true);
    expect(panel('product-catalog')!.hidden).toBe(false);
  });

  it("opens a panel from a link to its anchor on this page (Chat's Connections)", async () => {
    await render();
    const link = document.createElement('a');
    link.href = '/dashboard/settings/integrations#hubspot';
    link.textContent = 'Connect HubSpot';
    // As Next's Link does: the router changes the address, not the browser.
    link.addEventListener('click', (event) => event.preventDefault());
    container.appendChild(link);
    await act(async () =>
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })),
    );
    expect(drawerOpen()).toBe(true);
    expect(panel('hubspot')!.hidden).toBe(false);
  });

  it('closes, taking the integration out of the address', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/integrations?integration=slack');
    await render();
    const close = drawer()!.querySelector<HTMLButtonElement>('[data-slot="sheet-close"]')!;
    await act(async () => close.click());
    expect(window.location.search).toBe('');
    expect(tile('slack')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('comes back from a sign-in to the panel it started in, its property to pick on screen', async () => {
    await render();
    const providers = {
      'google-analytics': 'google-analytics',
      'google-search-console': 'google-search-console',
      'google-sheets': 'google-sheets',
      'google-merchant-center': 'merchant-center',
    };
    for (const [provider, key] of Object.entries(providers)) {
      const back = new URL(returnsTo[provider]());
      expect(back.origin).toBe(window.location.origin);
      expect(back.pathname + back.search).toBe(
        `/dashboard/settings/integrations?integration=${key}`,
      );
    }

    // The window was blocked: this tab went to Google and lands on that address.
    act(() => root.unmount());
    root = createRoot(container);
    statuses['google-analytics'] = 'connected';
    integrations.getGaBrandMappings.mockResolvedValue([]);
    client.readGaProperties.mockResolvedValue({ ok: true, value: [] });
    window.history.replaceState(null, '', returnsTo['google-analytics']());
    await render();
    expect(drawerOpen()).toBe(true);
    expect(panel('google-analytics')!.hidden).toBe(false);
    expect(panel('google-analytics')!.textContent).toContain(
      messages.settings.integrations_propertyMapping,
    );
  });

  it('stays open on the click that only comes back to the page, and closes on the next one', async () => {
    window.history.replaceState(null, '', '/dashboard/settings/integrations?integration=slack');
    await render();
    const now = vi.spyOn(performance, 'now');
    const clickOutside = () =>
      act(async () => {
        const overlay = document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]')!;
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          overlay.dispatchEvent(
            new MouseEvent(type, { bubbles: true, cancelable: true, composed: true }),
          );
        }
      });
    const expanded = () => tile('slack')!.getAttribute('aria-expanded');
    now.mockReturnValue(10_000);
    window.dispatchEvent(new Event('focus'));
    now.mockReturnValue(10_100);
    await clickOutside();
    expect(expanded()).toBe('true');
    now.mockReturnValue(12_000);
    await clickOutside();
    expect(expanded()).toBe('false');
    now.mockRestore();
  });

  it('carries each card’s old anchor, which the tour outlines', async () => {
    await render();
    for (const key of ['google-search-console', 'webflow', 'slack', 'hubspot', 'product-catalog']) {
      expect(document.getElementById(key)).toBe(tile(key));
    }
  });
});

describe('IntegrationsSection panels, as before', () => {
  it('has no ChatGPT Business Hub card or panel with the flag off', async () => {
    await render();
    expect(businessHub.readBusinessHubSetup).toHaveBeenCalled();
    expect(tile('chatgpt-business-hub')).toBeNull();
    expect(document.querySelector('[data-integration="chatgpt-business-hub"]')).toBeNull();
    expect(document.body.textContent).not.toContain('ChatGPT Business Hub');
  });

  it('shows ChatGPT Business Hub as a manual setup with the flag on', async () => {
    businessHub.readBusinessHubSetup.mockResolvedValue({
      enabled: true,
      actionHref: '/dashboard/action-center/actions/AC-7',
      failed: false,
    });
    await render();
    expect(stateOf('chatgpt-business-hub')).toMatchObject({
      state: 'manual',
      badge: 'Manual setup',
    });
    await act(async () => tile('chatgpt-business-hub')!.click());
    const hub = panel('chatgpt-business-hub')!;
    expect(hub.hidden).toBe(false);
    expect(hub.querySelector('[data-integration="chatgpt-business-hub"]')).not.toBeNull();
    // A manual setup: no Connect, no Connected.
    expect(hub.textContent).not.toMatch(/\bConnect(ed)?\b/);
  });

  it("has no Merchant Center card where the server doesn't offer it; on Cloud it's in Coming soon", async () => {
    config.answer = { googleMerchantCenter: false };
    await render();
    expect(tile('merchant-center')).toBeNull();
    expect(panel('merchant-center')).toBeNull();
    expect(document.body.textContent).not.toContain('COMPOSIO_GMC_AUTH_CONFIG_ID');
    // Its status isn't read at all.
    expect(client.readIntegrationStatus).not.toHaveBeenCalledWith('google-merchant-center');
    expect(container.querySelector('[data-soon="google-merchant-center"]')).not.toBeNull();
    expect(filter('soon').textContent).toBe(`Soon${SOON_INTEGRATIONS.length}`);
  });

  it('lists no Merchant Center anywhere on a self-hosted server without it', async () => {
    plan.isCloud = false;
    config.answer = { googleMerchantCenter: false };
    await render();
    expect(tile('merchant-center')).toBeNull();
    expect(container.querySelector('[data-soon="google-merchant-center"]')).toBeNull();
  });

  it("has no Merchant Center card when the config can't be read: an older API offers nothing", async () => {
    config.answer = null;
    await render();
    expect(tile('merchant-center')).toBeNull();
    expect(tile('google-search-console')).not.toBeNull();
    expect(tile('product-catalog')).not.toBeNull();
  });

  it("shows no Merchant Center card while the config is read, and doesn't wait on a status", async () => {
    let offer!: (answer: { googleMerchantCenter: boolean }) => void;
    config.answer = new Promise((resolve) => (offer = resolve));
    // Search Console's status still on its way: the config doesn't wait for it.
    statuses['google-search-console'] = new Promise(() => {});
    await render();
    expect(tile('merchant-center')).toBeNull();
    // Nor in Coming soon until the config says.
    expect(container.querySelector('[data-soon="google-merchant-center"]')).toBeNull();

    await act(async () => offer({ googleMerchantCenter: true }));
    expect(tile('merchant-center')).not.toBeNull();
    expect(stateOf('google-search-console').state).toBe('checking');
    expect(panel('google-search-console')!.querySelector('[data-slot="skeleton"]')).not.toBeNull();
  });

  it('says Coming soon on the cloud, with no server settings, until it has credentials', async () => {
    statuses['notion'] = 'not_configured';
    await render();
    await act(async () => tile('notion')!.click());
    expect(stateOf('notion')).toEqual({ state: 'soon', badge: 'Coming soon', meta: null });
    expect(tile('notion')!.textContent).not.toContain('on this server');
    expect(panel('notion')!.hidden).toBe(true);
    expect(drawer()!.textContent).toContain("Notion isn't open yet.");
  });

  it('shows the Sheets setup hint on a server without credentials', async () => {
    plan.isCloud = false;
    statuses['google-sheets'] = 'not_configured';
    await render();
    await act(async () => tile('google-sheets')!.click());
    expect(stateOf('google-sheets')).toEqual({
      state: 'not_configured',
      badge: 'Not configured',
      meta: 'on this server',
    });
    expect(panel('google-sheets')!.textContent).toContain('COMPOSIO_SHEETS_AUTH_CONFIG_ID');
  });

  it('shows the Google Docs setup hint on a server without credentials (#2173)', async () => {
    plan.isCloud = false;
    statuses['google-docs'] = 'not_configured';
    await render();
    await act(async () => tile('google-docs')!.click());
    expect(stateOf('google-docs').state).toBe('not_configured');
    expect(panel('google-docs')!.textContent).toContain('COMPOSIO_DOCS_AUTH_CONFIG_ID');
    expect(container.querySelector('[data-soon="google-docs"]')).toBeNull();
  });

  it('shows the Notion setup hint on a server without credentials (#2174)', async () => {
    plan.isCloud = false;
    statuses['notion'] = 'not_configured';
    await render();
    await act(async () => tile('notion')!.click());
    expect(stateOf('notion').state).toBe('not_configured');
    expect(panel('notion')!.textContent).toContain('COMPOSIO_NOTION_AUTH_CONFIG_ID');
    expect(container.querySelector('[data-soon="notion"]')).toBeNull();
  });

  it('reads each panel on its own: a status that hangs leaves the others ready', async () => {
    statuses['google-analytics'] = new Promise(() => {});
    await render();
    // Analytics waits on its own skeleton, its card checking…
    expect(panel('google-analytics')!.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(stateOf('google-analytics')).toMatchObject({ state: 'checking', badge: 'Checking…' });
    // …while Search Console and Merchant Center can connect.
    for (const key of ['google-search-console', 'merchant-center']) {
      expect([...panel(key)!.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
        'Connect',
      ]);
    }
  });

  it.each([
    ['timeout', 'Checking Google Analytics took too long. Try again in a moment.'],
    ['failed', "Couldn't check whether Google Analytics is connected. Try again in a moment."],
  ] as const)(
    "says a status that %s couldn't be checked, with Try again in place of the skeleton",
    async (reason, message) => {
      statuses['google-analytics'] = { ok: false, reason };
      await render();
      const ga = panel('google-analytics')!;
      expect(ga.querySelector('[data-slot="skeleton"]')).toBeNull();
      expect(ga.querySelector('[role="status"]')?.textContent).toBe(message);
      expect(stateOf('google-analytics')).toMatchObject({ state: 'unavailable' });
      // Not a Connect that may not be needed, nor a toast.
      const retry = [...ga.querySelectorAll('button')];
      expect(retry.map((b) => b.textContent)).toEqual(['Try again']);
      expect(toast.error).not.toHaveBeenCalled();

      // Try again reads it again.
      statuses['google-analytics'] = 'not_connected';
      await act(async () => retry[0].click());
      expect(client.readIntegrationStatus).toHaveBeenLastCalledWith('google-analytics');
      expect([...ga.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Connect']);
      expect(ga.querySelector('[role="status"]')).toBeNull();
      expect(stateOf('google-analytics').state).toBe('not_connected');
    },
  );

  it('connects Merchant Center as before where the server offers it', async () => {
    statuses['google-merchant-center'] = 'not_connected';
    await render();
    const gmc = () => panel('merchant-center')!;
    expect([...gmc().querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Connect']);
    expect(gmc().textContent).not.toContain('Coming soon');

    act(() => root.unmount());
    root = createRoot(container);
    statuses['google-merchant-center'] = 'connected';
    await render();
    expect(byText(gmc(), 'Google Merchant Center')).not.toBeNull();
    expect(gmc().textContent).toContain('Connected');
    expect(gmc().textContent).toContain('Disconnect');
    expect(stateOf('merchant-center').state).toBe('connected');
  });

  it("reads the category pages again on each read of a brand's sources after its first", async () => {
    await render();
    const key = () => document.querySelector('[data-card="categories"]')?.textContent;
    const report = async (read: { brandId: string; sources: [] | null } | null) => {
      await act(async () => catalogCard.onSources!(read));
    };
    // The brand's first read: the category pages read with it already.
    await report({ brandId: 'b1', sources: [] });
    expect(key()).toBe('0');
    // A feed added, synced or uploaded: the sources read again.
    const again = { brandId: 'b1', sources: [] as [] };
    await report(again);
    expect(key()).toBe('1');
    // The same read heard twice counts once.
    await report(again);
    expect(key()).toBe('1');
    // Another brand: its first read, while loading, then back.
    await report(null);
    await report({ brandId: 'b2', sources: null });
    expect(key()).toBe('1');
    await report({ brandId: 'b2', sources: [] });
    expect(key()).toBe('2');
  });
});

describe('IntegrationsSection Built in and Coming soon', () => {
  it('shows the Built in cards with their links, and the Cloud-only ones only on Cloud', async () => {
    await render();
    const builtIn = (key: string) => container.querySelector(`[data-built-in="${key}"]`)!;
    expect(builtIn('mcp').querySelector('a')!.getAttribute('href')).toBe(
      '/dashboard/settings/api-keys',
    );
    expect(builtIn('looker-studio').querySelector('a')!.getAttribute('href')).toBe(
      'https://docs.ansvisor.com/guides/looker-studio',
    );
    expect(builtIn('looker-studio').querySelector('a')!.getAttribute('target')).toBe('_blank');
    expect(builtIn('dataforseo').textContent).toContain('Included');

    act(() => root.unmount());
    root = createRoot(container);
    plan.isCloud = false;
    await render();
    expect(
      [...container.querySelectorAll<HTMLElement>('[data-built-in]')].map((b) => b.dataset.builtIn),
    ).toEqual(['mcp', ...GUIDE_INTEGRATIONS.map((item) => item.key)]);
    expect(filter('builtin').textContent).toBe('Built in1');
  });

  it('shows More tools with a guide or a page each, and the plan the Enterprise ones need', async () => {
    await render();
    const card = (key: string) => container.querySelector(`[data-built-in="${key}"]`)!;
    expect(card('tableau').querySelector('a')!.getAttribute('href')).toBe(
      'https://docs.ansvisor.com/guides/tableau',
    );
    expect(card('cloudflare').querySelector('a')!.getAttribute('href')).toBe(
      '/dashboard/traffic?tab=bots',
    );
    expect(card('okta').textContent).toContain('Enterprise plan');
    // The AI bot report comes with Growth: only Starter reads the plan on a log source.
    expect(card('google-cloud-cdn').querySelector('a')!.getAttribute('href')).toBe(
      '/dashboard/traffic?tab=bots',
    );
    expect(card('google-cloud-cdn').textContent).not.toContain('Growth plan');
    await act(async () => filter('builders').click());
    expect(
      [...container.querySelectorAll<HTMLElement>('[data-built-in]')].map((b) => b.dataset.builtIn),
    ).toEqual(['lovable', 'bolt', 'v0', 'replit', 'base44']);
    expect(card('base44').textContent).toContain('Builder plan or higher');
    await act(async () => (card('bolt') as HTMLButtonElement).click());
    expect(document.querySelector('[data-ai-builder="bolt"]')).not.toBeNull();
    expect(new URL(window.location.href).searchParams.get('integration')).toBe('bolt');
  });

  it('says on Starter that AI bot logs need Growth, and never on a self-hosted server', async () => {
    const card = () => container.querySelector('[data-built-in="google-cloud-cdn"]')!;
    plan.ownPlanId = 'starter';
    await render();
    expect(card().textContent).toContain('Growth plan');
    await act(async () => root.unmount());
    root = createRoot(container);
    plan.isCloud = false;
    await render();
    expect(card().textContent).not.toContain('Growth plan');
    plan.ownPlanId = 'growth';
  });

  it('searches every card from any tab, by name or by what it covers, and says when none matches', async () => {
    await render();
    const box = () => container.querySelector<HTMLInputElement>('input[type="search"]')!;
    const type = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          box(),
          value,
        );
        box().dispatchEvent(new Event('input', { bubbles: true }));
      });
    const shownKeys = () => [
      ...tileKeys(),
      ...[...container.querySelectorAll<HTMLElement>('[data-built-in]')].map(
        (b) => b.dataset.builtIn,
      ),
    ];
    await act(async () => filter('stores').click());
    await type('tableau');
    expect(filter('all').getAttribute('aria-pressed')).toBe('true');
    expect(shownKeys()).toEqual(['tableau']);
    await type('claude');
    expect(shownKeys()).toEqual(['mcp']);
    await type('zzz');
    expect(shownKeys()).toEqual([]);
    expect(container.textContent).toContain('No integration matches “zzz”.');
    expect(container.querySelector('[data-soon="other"]')).not.toBeNull();
    await act(async () => filter('cms').click());
    expect(box().value).toBe('');
    expect(tileKeys()).toContain('webflow');
  });

  it('lists Coming soon from its config, each with I want this, then Don’t see yours?', async () => {
    await render();
    const soon = [...container.querySelectorAll<HTMLElement>('[data-soon]')].map(
      (s) => s.dataset.soon,
    );
    // Merchant Center is live here, so not in Coming soon.
    expect(soon).toEqual([
      ...SOON_INTEGRATIONS.filter((item) => !item.whereNotOffered).map((item) => item.key),
      'other',
    ]);
    const amazon = container.querySelector('[data-soon="amazon"]')!;
    expect(amazon.textContent).toContain('Amazon');
    expect(amazon.textContent).toContain('Soon');
    expect(amazon.querySelector('button')!.textContent).toBe('I want this');
  });

  it('lists Shopify, and the tools people run themselves, as ready to set up', async () => {
    await render();
    const card = (key: string) => container.querySelector(`[data-built-in="${key}"]`)!;
    expect(container.querySelector('[data-soon="shopify"]')).toBeNull();
    expect(card('shopify').textContent).toContain('Available');
    expect(card('shopify').textContent).not.toContain('Soon');
    expect(card('shopify').querySelector('a')!.getAttribute('href')).toMatch(
      /^\/dashboard\/settings\/brands(\/[^/]+\?tab=tracking#conversions)?$/,
    );
    const teams = card('microsoft-teams').querySelector('a')!;
    expect(teams.textContent).toContain('Open the guide');
    expect(teams.getAttribute('href')).toBe(
      'https://github.com/ansvisor/ansvisor/tree/main/integrations/teams-relay',
    );
    expect(card('n8n').querySelector('a')!.getAttribute('href')).toMatch(/\/guides\/n8n$/);
  });

  it('names no Cloro anywhere: cards, panels, Built in or Coming soon', async () => {
    businessHub.readBusinessHubSetup.mockResolvedValue({
      enabled: true,
      actionHref: null,
      failed: false,
    });
    config.answer = { googleMerchantCenter: false };
    await render();
    expect(document.body.textContent).not.toMatch(/cloro/i);
    expect(document.body.innerHTML).not.toMatch(/cloro/i);
  });
});

describe('IntegrationsSection on the demo brand', () => {
  const demoBrand: Brand = {
    id: 'demo',
    organizationId: 'org1',
    name: 'Brewline Coffee',
    slug: 'brewline-coffee',
    shoppingModeEnabled: true,
    isActive: true,
    isDemo: true,
    domains: [{ id: 'd1', brandId: 'demo', domain: 'brewline.example', isPrimary: true }],
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
  };
  /** A panel's badges, by their words. */
  const badges = (element: Element) =>
    [...element.querySelectorAll('[class*="group/badge"]')].map((b) => b.textContent);

  beforeEach(() => {
    useBrandStore.setState({ brands: [demoBrand], activeBrandId: 'demo' });
  });

  it('shows Search Console and Analytics connected with sample data, read from nowhere', async () => {
    await render(false, true);
    for (const key of [
      'google-search-console',
      'google-analytics',
      'google-sheets',
      'google-docs',
      'notion',
    ]) {
      expect(badges(panel(key)!)).toEqual(['Connected', 'Sample data']);
      expect(stateOf(key)).toEqual({ state: 'connected', badge: 'Connected', meta: 'Sample data' });
    }
    expect(client.readIntegrationStatus).not.toHaveBeenCalled();
    expect(client.readGscProperties).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('Composio');
    // Each is mapped to the demo brand's sample property.
    const gsc = panel('google-search-console')!;
    await vi.waitFor(() => expect(gsc.textContent).toContain('1 of 1 brand mapped'));
    expect(gsc.textContent).toContain('Brewline Coffee');
    expect(gsc.textContent).toContain('sc-domain:brewline.example');
    expect(panel('google-analytics')!.textContent).toContain('Brewline Coffee · GA4 (100000000)');
  });

  it('opens the plan dialog from Disconnect, which ends nothing', async () => {
    await render(false, true);
    await act(async () => tile('google-analytics')!.click());
    const disconnect = [...panel('google-analytics')!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Disconnect',
    )!;
    await act(async () => disconnect.click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith(
      'Disconnecting an integration needs a plan',
    );
    expect(integrations.disconnectIntegration).not.toHaveBeenCalled();
  });

  it('shows the integrations still to come (Merchant Center) in Coming soon', async () => {
    await render(false, true);
    expect(tile('merchant-center')).toBeNull();
    expect(panel('merchant-center')).toBeNull();
    expect(container.querySelector('[data-soon="google-merchant-center"]')).not.toBeNull();
    expect(container.querySelector('[data-soon="shopify"]')).toBeNull();
    // Live now, with cards of their own.
    for (const key of ['wordpress', 'framer', 'wix']) expect(tile(key)).not.toBeNull();
    // I want this opens the plan dialog: the demo asks for nothing.
    const want = container.querySelector<HTMLButtonElement>('[data-soon="amazon"] button')!;
    await act(async () => want.click());
    expect(openUpgrade).toHaveBeenCalledWith('Asking for an integration needs a plan');
    expect(requests.setIntegrationRequest).not.toHaveBeenCalled();
  });
});

/** Picks a property for the nth brand row's picker. */
async function pick(row: number, label: string) {
  await act(async () => {
    document.querySelectorAll<HTMLElement>('[role="combobox"]')[row].click();
  });
  // A picker with a value keeps its list mounted: the one just opened is the last.
  const option = [
    ...[...document.querySelectorAll('[role="listbox"]')]
      .at(-1)!
      .querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((o) => o.textContent === label)!;
  await act(async () => {
    option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  });
  await act(async () => option.click());
}

/**
 * A connected Search Console on a read-only workspace (plan not active): no
 * brand is mapped to a property by itself, and picking one opens the upgrade
 * dialog instead of saving it. On an active plan both save. Its card counts
 * the brands mapped.
 */
describe('IntegrationsSection property mapping', () => {
  beforeEach(() => {
    client.readIntegrationStatus.mockImplementation(async (provider: string) => ({
      ok: true,
      value: provider === 'google-search-console' ? 'connected' : 'not_configured',
    }));
    client.readGscProperties.mockResolvedValue({
      ok: true,
      value: [
        { siteUrl: 'https://acme.com/', permissionLevel: 'siteOwner' },
        { siteUrl: 'https://other.example/', permissionLevel: 'siteOwner' },
      ],
    });
    // Acme matches one property by its domain; Beta matches none.
    integrations.getGscBrandMappings.mockResolvedValue([
      { brandId: 'b1', brandName: 'Acme', gscProperty: null, domains: ['acme.com'] },
      { brandId: 'b2', brandName: 'Beta', gscProperty: null, domains: ['beta.test'] },
    ]);
    integrations.setBrandGscProperty.mockResolvedValue(undefined);
  });

  it('maps nothing on a read-only workspace: no auto-match, and a pick opens the upgrade dialog', async () => {
    await render(true);
    await act(async () => tile('google-search-console')!.click());
    expect(document.querySelectorAll('[role="combobox"]')).toHaveLength(2);
    expect(integrations.setBrandGscProperty).not.toHaveBeenCalled();
    expect(stateOf('google-search-console').meta).toBe('0 of 2 brands mapped');

    await pick(1, 'https://other.example/');
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Choosing a property needs a plan');
    expect(integrations.setBrandGscProperty).not.toHaveBeenCalled();
  });

  it('maps a matching brand by itself and saves a pick on an active plan', async () => {
    await render(false);
    expect(integrations.setBrandGscProperty).toHaveBeenCalledExactlyOnceWith(
      'b1',
      'https://acme.com/',
    );
    expect(stateOf('google-search-console').meta).toBe('1 of 2 brands mapped');

    await act(async () => tile('google-search-console')!.click());
    await pick(1, 'https://other.example/');
    expect(integrations.setBrandGscProperty).toHaveBeenLastCalledWith(
      'b2',
      'https://other.example/',
    );
    expect(openUpgrade).not.toHaveBeenCalled();
    expect(stateOf('google-search-console').meta).toBe('2 of 2 brands mapped');
  });

  it('says the properties took too long, and reads them again on Try again', async () => {
    client.readGscProperties.mockResolvedValueOnce({ ok: false, reason: 'timeout' });
    await render(false);
    const gsc = panel('google-search-console')!;
    expect(gsc.textContent).toContain("Couldn't load Search Console properties.");
    expect(gsc.textContent).toContain(
      'Reading the properties took too long. Try again in a moment.',
    );
    const retry = [...gsc.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!;
    await act(async () => retry.click());
    expect(gsc.querySelectorAll('[role="combobox"]')).toHaveLength(2);
  });

  it('says how to give Google access when a box was left unticked, not Google’s JSON', async () => {
    client.readGscProperties.mockResolvedValueOnce({
      ok: false,
      error:
        '{ "error": { "code": 403, "message": "Request had insufficient authentication scopes.", "status": "PERMISSION_DENIED", "details": [ { "reason": "ACCESS_TOKEN_SCOPE_INSUFFICIENT" } ] } }',
    });
    await render(false);
    expect(document.querySelector('[data-load-failed]')?.textContent).toBe(
      "Google didn't give Ansvisor access to Search Console: a box on Google's screen was left unticked. Disconnect it above, then connect again and tick every box.",
    );
  });
});
