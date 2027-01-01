// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import messages from '../../messages/en.json';
import {
  INTEGRATION_CATEGORIES,
  OTHER_INTEGRATION_KEY,
  OTHER_REQUESTS_PER_DAY,
  REQUEST_NOTE_MAX,
  REQUEST_NOTE_MIN,
  SOON_INTEGRATIONS,
  isSoonKey,
} from './integrations-soon';

/**
 * Settings › Integrations' Coming soon list: keys the database takes (00571),
 * each with its line in en.json and the GitHub issue it is built under, and
 * nothing the app already has or the owner keeps out of sight.
 */

const MIGRATION = readFileSync(
  join(__dirname, '../../../supabase/migrations/00571_integration_requests.sql'),
  'utf8',
);
/** What the app ships today: never Soon. */
const LIVE = [
  'google-search-console',
  'google-analytics',
  'google-sheets',
  'google-docs',
  'notion',
  'webflow',
  'wordpress',
  'framer',
  'wix',
  'indexnow',
  'slack',
  'hubspot',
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
  'looker-studio',
  'akamai',
  'aws-cloudfront',
  'google-cloud-cdn',
  'wordpress-plugin',
  'mcp',
  'dataforseo',
];

describe('SOON_INTEGRATIONS', () => {
  it('has unique keys of the shape the database checks, none of them "other"', () => {
    const keys = SOON_INTEGRATIONS.map((item) => item.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(key.length).toBeLessThanOrEqual(40);
      expect(key).not.toBe(OTHER_INTEGRATION_KEY);
      expect(isSoonKey(key)).toBe(true);
    }
    expect(isSoonKey(OTHER_INTEGRATION_KEY)).toBe(false);
    expect(isSoonKey('cloro')).toBe(false);
  });

  it('gives each one a group, a line in en.json and its GitHub issue (PostHog has none yet)', () => {
    const lines = messages.settings.integrationCards.soon.items as Record<string, string>;
    for (const item of SOON_INTEGRATIONS) {
      expect(INTEGRATION_CATEGORIES).toContain(item.category);
      expect(lines[item.key], item.key).toBeTruthy();
      if (item.key === 'posthog') expect(item.issue).toBeNull();
      else expect(item.issue, item.key).toBeGreaterThan(1000);
    }
    // No line left for an item that went.
    expect(Object.keys(lines).sort()).toEqual(SOON_INTEGRATIONS.map((item) => item.key).sort());
  });

  it('lists nothing the app already has; Merchant Center only where the server lacks it', () => {
    for (const item of SOON_INTEGRATIONS) expect(LIVE).not.toContain(item.key);
    expect(
      SOON_INTEGRATIONS.filter((item) => item.whereNotOffered).map((item) => item.key),
    ).toEqual(['google-merchant-center']);
  });

  it('never names Cloro', () => {
    expect(JSON.stringify(SOON_INTEGRATIONS)).not.toMatch(/cloro/i);
    expect(JSON.stringify(messages.settings.integrationCards)).not.toMatch(/cloro/i);
  });

  it('keeps the limits the database holds', () => {
    expect(MIGRATION).toMatch(new RegExp(`between ${REQUEST_NOTE_MIN} and ${REQUEST_NOTE_MAX}`));
    expect(MIGRATION).toMatch(new RegExp(`v_others >= ${OTHER_REQUESTS_PER_DAY}\\b`));
  });
});
