import { describe, expect, it } from 'vitest';
import { DEMO_INTEGRATIONS, demoIntegration } from './integrations';

describe('the demo brand’s integrations', () => {
  it('shows the live ones connected and the ones to come as soon', () => {
    expect(demoIntegration('google-search-console')).toBe('connected');
    expect(demoIntegration('google-analytics')).toBe('connected');
    expect(demoIntegration('webflow')).toBe('connected');
    // Slack (#2139): posting to a sample channel.
    expect(demoIntegration('slack')).toBe('connected');
    expect(demoIntegration('google-merchant-center')).toBe('soon');
    // Live with a card of their own, shown as on any brand.
    expect(demoIntegration('wordpress')).toBeNull();
    expect(demoIntegration('framer')).toBeNull();
    expect(demoIntegration('wix')).toBeNull();
    expect(demoIntegration('hubspot')).toBeNull();
    expect(demoIntegration('shopify')).toBeNull();
  });

  it('lists each integration once', () => {
    const ids = DEMO_INTEGRATIONS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
