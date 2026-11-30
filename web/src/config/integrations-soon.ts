/**
 * Settings › Integrations' Coming soon list: the integrations in the works,
 * each with the GitHub issue it is built under (ansvisor/ansvisor, label
 * `integrations`). People ask for one with I want this (integration_requests,
 * 00571); the requests set which comes first.
 *
 * Only what isn't in the app yet. When one ships, its line goes and its card
 * joins the live ones. Google Merchant Center ships, but only where the
 * server offers it (its Composio auth config): elsewhere on Ansvisor Cloud
 * it shows here (`whereNotOffered`).
 */

/** The filter tabs' groups an integration can be in. */
export const INTEGRATION_CATEGORIES = ['data', 'stores', 'cms', 'workflow', 'alerts'] as const;
export type IntegrationCategory = (typeof INTEGRATION_CATEGORIES)[number];

export interface SoonIntegration {
  /** Its request key (integration_requests.integration_key): lowercase, digits and dashes. */
  key: string;
  /** The product's own name, never translated. */
  name: string;
  category: IntegrationCategory;
  /** The GitHub issue it is built under; null for one asked for on ansvisor.com only. */
  issue: number | null;
  /** Listed only where the server doesn't offer it (Google Merchant Center). */
  whereNotOffered?: true;
}

/**
 * In the order the page lists them: stores, CMSs, data sources, workflow.
 * Each one's line is `settings.integrationCards.soon.items.<key>` in en.json.
 */
export const SOON_INTEGRATIONS: readonly SoonIntegration[] = [
  {
    key: 'google-merchant-center',
    name: 'Google Merchant Center',
    category: 'stores',
    issue: 1270,
    whereNotOffered: true,
  },
  // #1266 (install, catalog sync) and #1267 (orders) are this epic's parts.
  { key: 'shopify', name: 'Shopify', category: 'stores', issue: 1265 },
  { key: 'amazon', name: 'Amazon', category: 'stores', issue: 1271 },
  { key: 'ebay', name: 'eBay', category: 'stores', issue: 1272 },
  { key: 'walmart', name: 'Walmart', category: 'stores', issue: 1273 },
  { key: 'etsy', name: 'Etsy', category: 'stores', issue: 1274 },
  { key: 'trendyol', name: 'Trendyol', category: 'stores', issue: 1276 },
  { key: 'hepsiburada', name: 'Hepsiburada', category: 'stores', issue: 1276 },
  { key: 'ghost', name: 'Ghost', category: 'cms', issue: 2157 },
  { key: 'contentful', name: 'Contentful', category: 'cms', issue: 2158 },
  { key: 'strapi', name: 'Strapi', category: 'cms', issue: 2159 },
  { key: 'sanity', name: 'Sanity', category: 'cms', issue: 2160 },
  { key: 'drupal', name: 'Drupal', category: 'cms', issue: 2161 },
  { key: 'payload', name: 'Payload', category: 'cms', issue: 2162 },
  { key: 'directus', name: 'Directus', category: 'cms', issue: 2163 },
  { key: 'hubspot-pages', name: 'HubSpot pages', category: 'cms', issue: 2380 },
  { key: 'bing-webmaster-tools', name: 'Bing Webmaster Tools', category: 'cms', issue: 2381 },
  { key: 'posthog', name: 'PostHog', category: 'data', issue: null },
  { key: 'akamai', name: 'Akamai', category: 'data', issue: 2165 },
  { key: 'aws-cloudfront', name: 'AWS CloudFront', category: 'data', issue: 2166 },
  { key: 'google-cloud-cdn', name: 'Google Cloud CDN', category: 'data', issue: 2168 },
  { key: 'wordpress-plugin', name: 'WordPress plugin', category: 'data', issue: 2169 },
  { key: 'google-sheets', name: 'Google Sheets', category: 'workflow', issue: 2172 },
  { key: 'google-docs', name: 'Google Docs', category: 'workflow', issue: 2173 },
  { key: 'notion', name: 'Notion', category: 'workflow', issue: 2174 },
  { key: 'zapier', name: 'Zapier', category: 'workflow', issue: 2177 },
];

/** The key of a "Don't see yours?" request: the person's own words are its note. */
export const OTHER_INTEGRATION_KEY = 'other';

/** How long a "Don't see yours?" note may be, in characters, once trimmed. */
export const REQUEST_NOTE_MIN = 2;
export const REQUEST_NOTE_MAX = 200;

/** How many "Don't see yours?" requests one person may send in a day (00571 holds it too). */
export const OTHER_REQUESTS_PER_DAY = 5;

/** Whether a key is one of the Coming soon list's. */
export function isSoonKey(key: unknown): key is string {
  return typeof key === 'string' && SOON_INTEGRATIONS.some((item) => item.key === key);
}

/** Where a Soon integration's issue is, for a self-hosted install to follow it. */
export function soonIssueUrl(issue: number): string {
  return `https://github.com/ansvisor/ansvisor/issues/${issue}`;
}

/** A new issue on GitHub, for a self-hosted install's "Don't see yours?". */
export const NEW_INTEGRATION_ISSUE_URL =
  'https://github.com/ansvisor/ansvisor/issues/new?labels=integrations';
