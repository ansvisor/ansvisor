import Stripe from 'stripe';

let client: Stripe | undefined;

/**
 * The Stripe client, created on first use. Created on import, it threw
 * ("Neither apiKey nor config.authenticator provided") wherever
 * STRIPE_SECRET_KEY is unset (local, self-hosted). That took down every
 * Server Action bundled with a module importing this one, such as Settings ›
 * Team's, though none of them touch Stripe.
 */
export const stripe = new Proxy({} as Stripe, {
  get(_target, property) {
    client ??= new Stripe(process.env.STRIPE_SECRET_KEY!);
    return Reflect.get(client, property, client);
  },
});

export const PRICE_IDS = {
  starter: {
    monthly: process.env.STRIPE_STARTER_MONTHLY_PRICE_ID!,
    annual: process.env.STRIPE_STARTER_ANNUAL_PRICE_ID,
  },
  growth: {
    monthly: process.env.STRIPE_GROWTH_MONTHLY_PRICE_ID!,
    annual: process.env.STRIPE_GROWTH_ANNUAL_PRICE_ID,
  },
} as const;

/** The Stripe price for a plan billed monthly or yearly; undefined when it isn't set up. */
export function priceIdFor(planId: string, interval: 'month' | 'year'): string | undefined {
  const prices = (PRICE_IDS as Record<string, { monthly?: string; annual?: string }>)[planId];
  return (interval === 'year' ? prices?.annual : prices?.monthly) || undefined;
}
