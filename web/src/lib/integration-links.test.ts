// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  addressWith,
  filterFromAddress,
  integrationFromAddress,
  resolveIntegrationRequest,
} from './integration-links';

// Chat's Connections reads the brand's connections with it: nothing is read here.
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
const { CONNECTION_TOOLS } = await import('@/lib/chat/connections');
const { HUBSPOT_SETTINGS_PATH } = await import('@/lib/traffic-sources');
const { TOUR_TARGETS } = await import('@/lib/chat/tour');

/**
 * Settings › Integrations' addresses: ?integration= and the older anchors
 * open a panel in the drawer; ?filter= keeps the filter tab.
 */

const PAGE = 'https://app.example/dashboard/settings/integrations';
/** The cards a page has with Merchant Center offered and both stores' connectors read. */
const LIVE = new Set([
  'google-search-console',
  'google-analytics',
  'merchant-center',
  'product-catalog',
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
  'webflow',
  'wordpress',
  'framer',
  'wix',
  'indexnow',
  'slack',
  'hubspot',
]);

describe('integrationFromAddress', () => {
  it('reads ?integration= first, else the anchor', () => {
    expect(integrationFromAddress(new URL(`${PAGE}?integration=slack#webflow`))).toBe('slack');
    expect(integrationFromAddress(new URL(`${PAGE}#webflow`))).toBe('webflow');
    expect(integrationFromAddress(new URL(PAGE))).toBeNull();
    expect(integrationFromAddress(new URL(`${PAGE}#%E0%A4%A`))).toBe('%E0%A4%A');
  });
});

describe('resolveIntegrationRequest', () => {
  it('opens a card that is on the page, by its key or another name for it', () => {
    expect(resolveIntegrationRequest('webflow', LIVE, false)).toBe('webflow');
    expect(resolveIntegrationRequest('google-merchant-center', LIVE, false)).toBe(
      'merchant-center',
    );
    expect(resolveIntegrationRequest('product-feed', LIVE, false)).toBe('product-catalog');
  });

  it('waits for a card still to come, and opens the catalog for a store with no card', () => {
    const noStores = new Set(
      [...LIVE].filter(
        (key) =>
          ![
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
          ].includes(key),
      ),
    );
    expect(resolveIntegrationRequest('woocommerce', noStores, false)).toBeNull();
    expect(resolveIntegrationRequest('woocommerce', noStores, true)).toBe('product-catalog');
    expect(resolveIntegrationRequest('woocommerce', LIVE, true)).toBe('woocommerce');
    expect(resolveIntegrationRequest('nothing-here', LIVE, true)).toBeNull();
  });

  it("reaches every live tool Chat's Connections, AI Traffic and the tour link to", () => {
    for (const tool of CONNECTION_TOOLS) {
      const href = tool.settingsHref;
      if (!href?.startsWith('/dashboard/settings/integrations')) continue;
      const asked = integrationFromAddress(new URL(`https://app.example${href}`));
      expect(asked, tool.key).not.toBeNull();
      expect(resolveIntegrationRequest(asked!, LIVE, true), tool.key).not.toBeNull();
    }
    const hubspot = integrationFromAddress(new URL(`https://app.example${HUBSPOT_SETTINGS_PATH}`));
    expect(resolveIntegrationRequest(hubspot!, LIVE, true)).toBe('hubspot');
    // The tour outlines Search Console's card by its anchor.
    expect(TOUR_TARGETS.connections).toBe('#google-search-console');
  });
});

describe('filterFromAddress and addressWith', () => {
  it('reads a known filter, else All', () => {
    expect(filterFromAddress(new URL(`${PAGE}?filter=cms`))).toBe('cms');
    expect(filterFromAddress(new URL(`${PAGE}?filter=nope`))).toBe('all');
  });

  it('writes the panel and the filter, dropping the anchor and keeping the rest', () => {
    expect(addressWith(`${PAGE}?tab=x#webflow`, { integration: 'webflow' })).toBe(
      `${PAGE}?tab=x&integration=webflow`,
    );
    expect(addressWith(`${PAGE}?integration=webflow&filter=cms`, { integration: null })).toBe(
      `${PAGE}?filter=cms`,
    );
    expect(addressWith(`${PAGE}?filter=cms`, { filter: 'all' })).toBe(PAGE);
    expect(addressWith(PAGE, { filter: 'soon' })).toBe(`${PAGE}?filter=soon`);
  });
});
