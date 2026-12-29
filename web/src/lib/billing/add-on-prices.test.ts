// @vitest-environment node
import type Stripe from 'stripe';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from '@/lib/chat/testing/fake-supabase';

/**
 * A Growth add-on's Stripe price is found by its lookup key, checked against
 * its catalog row and kept on it (00546). Stripe is mocked.
 */

vi.mock('@/lib/supabase/admin', async () => ({
  supabaseAdmin: (await import('@/lib/chat/testing/fake-supabase')).createFakeSupabase(),
}));

const { supabaseAdmin } = await import('@/lib/supabase/admin');
const db = supabaseAdmin as unknown as FakeSupabase;
const { priceMismatch, resolveAddOnPrice } = await import('./add-on-prices');

const ROW = {
  id: 'tracking_100_month',
  kind: 'tracking' as const,
  price_cents: 7500,
  currency: 'usd',
  billing: 'monthly' as const,
  stripe_lookup_key: 'addon_tracking_100_month',
  stripe_price_id: null,
};

const price = (over: Partial<Stripe.Price> = {}) =>
  ({
    id: 'price_live_t100',
    active: true,
    unit_amount: 7500,
    currency: 'usd',
    recurring: { interval: 'month' },
    metadata: { addon: 'tracking', units: '100' },
    ...over,
  }) as unknown as Stripe.Price;

const list = vi.fn();
const create = vi.fn();
const stripe = { prices: { list, create } } as unknown as Stripe;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db.failures = {};
  db.tables = { add_on_products: [{ ...ROW }] };
});

describe('priceMismatch', () => {
  it('passes a price that fits its row, and names what doesn’t', () => {
    expect(priceMismatch(ROW, price())).toBeNull();
    expect(priceMismatch(ROW, price({ unit_amount: 7000 }))).toMatch(/amount/);
    expect(priceMismatch(ROW, price({ currency: 'eur' }))).toMatch(/currency/);
    expect(
      priceMismatch(ROW, price({ recurring: { interval: 'year' } as Stripe.Price.Recurring })),
    ).toMatch(/interval/);
    expect(priceMismatch(ROW, price({ metadata: { addon: 'brand' } }))).toMatch(/addon/);
    expect(priceMismatch(ROW, price({ active: false }))).toBe('inactive');
  });

  it('wants no interval on a one-time row', () => {
    const topUp = { ...ROW, kind: 'ai_topup' as const, billing: 'one_time' as const };
    expect(priceMismatch(topUp, price({ recurring: null, metadata: {} }))).toBeNull();
  });
});

describe('resolveAddOnPrice', () => {
  it('finds the price by its lookup key, and keeps it on the row', async () => {
    list.mockResolvedValue({ data: [price()] });
    await expect(resolveAddOnPrice(stripe, ROW)).resolves.toBe('price_live_t100');
    expect(list).toHaveBeenCalledWith({
      lookup_keys: ['addon_tracking_100_month'],
      active: true,
      limit: 1,
    });
    expect(db.tables.add_on_products[0].stripe_price_id).toBe('price_live_t100');
  });

  it('uses the row’s own price without asking Stripe', async () => {
    await expect(
      resolveAddOnPrice(stripe, { ...ROW, stripe_price_id: 'price_staff' }),
    ).resolves.toBe('price_staff');
    expect(list).not.toHaveBeenCalled();
  });

  it('sells nothing on a missing or mismatched price', async () => {
    list.mockResolvedValue({ data: [] });
    await expect(resolveAddOnPrice(stripe, ROW)).resolves.toBeNull();
    list.mockResolvedValue({ data: [price({ unit_amount: 1 })] });
    await expect(resolveAddOnPrice(stripe, ROW)).resolves.toBeNull();
    await expect(
      resolveAddOnPrice(stripe, { ...ROW, stripe_lookup_key: null }),
    ).resolves.toBeNull();
    expect(db.tables.add_on_products[0].stripe_price_id).toBeNull();
    // Only a raised price (…_v2) is opened by the app.
    expect(create).not.toHaveBeenCalled();
  });

  describe('a slots price of 00771', () => {
    const SLOTS = {
      ...ROW,
      id: 'slots_claude_web_month',
      kind: 'slots' as const,
      price_cents: 8000,
      stripe_lookup_key: 'addon_slots_claude_web_month_v2',
    };
    const metadata = { addon: 'slots', platform: 'claude_web', units: '100' };
    const old = price({ id: 'price_old', unit_amount: 6000, product: 'prod_slots', metadata });
    const fresh = price({ id: 'price_new', unit_amount: 8000, metadata });
    const byKey = (prices: Record<string, Stripe.Price>) =>
      list.mockImplementation(async ({ lookup_keys: [key] }: { lookup_keys: string[] }) => ({
        data: prices[key] ? [prices[key]] : [],
      }));

    it('is opened beside the one it follows, once', async () => {
      byKey({ addon_slots_claude_web_month: old });
      create.mockResolvedValue(fresh);
      await expect(resolveAddOnPrice(stripe, SLOTS)).resolves.toBe('price_new');
      expect(create).toHaveBeenCalledExactlyOnceWith({
        product: 'prod_slots',
        currency: 'usd',
        unit_amount: 8000,
        recurring: { interval: 'month' },
        lookup_key: 'addon_slots_claude_web_month_v2',
        metadata,
      });
    });

    it('is the open one when there is one, or another cart opened it first', async () => {
      byKey({ addon_slots_claude_web_month_v2: fresh });
      await expect(resolveAddOnPrice(stripe, SLOTS)).resolves.toBe('price_new');
      expect(create).not.toHaveBeenCalled();

      byKey({ addon_slots_claude_web_month: old });
      create.mockImplementation(async () => {
        byKey({ addon_slots_claude_web_month: old, addon_slots_claude_web_month_v2: fresh });
        throw new Error('lookup key taken');
      });
      await expect(resolveAddOnPrice(stripe, SLOTS)).resolves.toBe('price_new');
    });

    it('is one payment for a content pack (00773)', async () => {
      const pack = {
        ...ROW,
        id: 'ai_topup_5x',
        kind: 'ai_topup' as const,
        price_cents: 5900,
        billing: 'one_time' as const,
        stripe_lookup_key: 'addon_ai_topup_5x_v2',
      };
      const meta = { addon: 'ai_topup', units: '5' };
      const one = { recurring: null, metadata: meta, product: 'prod_pack' };
      byKey({ addon_ai_topup_5x: price({ id: 'price_39', unit_amount: 3900, ...one }) });
      create.mockResolvedValue(price({ id: 'price_59', unit_amount: 5900, ...one }));
      await expect(resolveAddOnPrice(stripe, pack)).resolves.toBe('price_59');
      expect(create).toHaveBeenCalledExactlyOnceWith({
        product: 'prod_pack',
        currency: 'usd',
        unit_amount: 5900,
        lookup_key: 'addon_ai_topup_5x_v2',
        metadata: meta,
      });
    });

    it('isn’t made without an older price to follow', async () => {
      byKey({});
      await expect(resolveAddOnPrice(stripe, SLOTS)).resolves.toBeNull();
      expect(create).not.toHaveBeenCalled();
    });
  });
});
