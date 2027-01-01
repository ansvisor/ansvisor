import { INTEGRATION_CATEGORIES, type IntegrationCategory } from '@/config/integrations-soon';

/**
 * Settings › Integrations' addresses: `?integration=<key>` opens that
 * integration's panel in the drawer, and the older anchors (#webflow,
 * #product-catalog), which Chat's Connections, AI Traffic, Ads and the tour
 * link to, open it too. `?filter=` keeps the filter tab picked.
 */

export const INTEGRATION_PARAM = 'integration';
export const FILTER_PARAM = 'filter';

/** An integration's panel, open: where a page sends someone to finish setting it up. */
export function integrationPanelPath(key: string): string {
  return `/dashboard/settings/integrations?${INTEGRATION_PARAM}=${encodeURIComponent(key)}`;
}

/**
 * Where a sign-in started in an integration's panel comes back to: that panel, open, so
 * the step after it (the property, the channel) is on screen. The sign-in's window may
 * land there too, or this tab when the window was blocked.
 */
export function integrationReturnUrl(key: string): string {
  return `${window.location.origin}${integrationPanelPath(key)}`;
}

/** The filter tabs, in their order. */
export const INTEGRATION_FILTERS = [
  'all',
  'connected',
  'builtin',
  'data',
  'stores',
  'cms',
  'workflow',
  'reporting',
  'alerts',
  'security',
  'builders',
  'soon',
] as const satisfies readonly (string | IntegrationCategory)[];
export type IntegrationFilter = (typeof INTEGRATION_FILTERS)[number];

/** The filter an address names, or All. */
export function filterFromAddress(url: URL): IntegrationFilter {
  const named = url.searchParams.get(FILTER_PARAM);
  return INTEGRATION_FILTERS.find((filter) => filter === named) ?? 'all';
}

/** Whether a filter is one of the integration groups (Data, Stores…). */
export function isCategoryFilter(filter: IntegrationFilter): filter is IntegrationCategory {
  return (INTEGRATION_CATEGORIES as readonly string[]).includes(filter);
}

/** The integration an address names: `?integration=`, else its anchor; null for none. */
export function integrationFromAddress(url: URL): string | null {
  const named = url.searchParams.get(INTEGRATION_PARAM)?.trim();
  if (named) return named;
  let hash = url.hash.replace(/^#/, '');
  try {
    hash = decodeURIComponent(hash);
  } catch {
    // A malformed escape: the anchor as it is.
  }
  return hash.trim() || null;
}

/** Other names for a panel: Chat's tool keys, and the names a link may use. */
const ALIASES: Readonly<Record<string, string>> = {
  'google-merchant-center': 'merchant-center',
  'product-feed': 'product-catalog',
  catalog: 'product-catalog',
};

/**
 * Stores a link names that open the product catalog when they have no card
 * of their own here (the API doesn't offer them): their sign-in form is in it.
 */
const CATALOG_STORES = new Set([
  'woocommerce',
  'bigcommerce',
  'squarespace',
  'opencart',
  'prestashop',
  'magento',
  'shopware',
  'commercetools',
  'trendyol',
  'hepsiburada',
  'n11',
]);

/**
 * The panel to open for an address's integration: its card's key once the
 * card is on the page; a store without a card opens the product catalog once
 * the stores have been read. Null while it may still come (Merchant Center
 * waits for the server's config), or for a name no panel has.
 */
export function resolveIntegrationRequest(
  requested: string,
  live: ReadonlySet<string>,
  storesRead: boolean,
): string | null {
  const key = ALIASES[requested] ?? requested;
  if (live.has(key)) return key;
  if (storesRead && CATALOG_STORES.has(key) && live.has('product-catalog')) {
    return 'product-catalog';
  }
  return null;
}

/**
 * The address with the panel (or none) and the filter in it, and no anchor:
 * a reload opens the same panel, and a closed one stays closed.
 */
export function addressWith(
  href: string,
  { integration, filter }: { integration?: string | null; filter?: IntegrationFilter },
): string {
  const url = new URL(href);
  if (integration !== undefined) {
    if (integration) url.searchParams.set(INTEGRATION_PARAM, integration);
    else url.searchParams.delete(INTEGRATION_PARAM);
    url.hash = '';
  }
  if (filter !== undefined) {
    if (filter === 'all') url.searchParams.delete(FILTER_PARAM);
    else url.searchParams.set(FILTER_PARAM, filter);
  }
  return url.toString();
}
