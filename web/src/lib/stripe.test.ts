import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Without STRIPE_SECRET_KEY (local, self-hosted), importing the Stripe module
 * must not throw: every Server Action bundled with an importer of it would
 * fail to load, Stripe or not.
 */
describe('stripe', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('loads without STRIPE_SECRET_KEY', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    await expect(import('./stripe')).resolves.toHaveProperty('priceIdFor');
  });

  it('creates the client on first use, with the key', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_123');
    const { stripe } = await import('./stripe');
    expect(typeof stripe.customers.retrieve).toBe('function');
    expect(stripe.customers).toBe(stripe.customers);
  });
});
