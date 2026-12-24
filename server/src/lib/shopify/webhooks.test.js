import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
process.env.CONNECTOR_CREDENTIALS_KEY ??= randomBytes(32).toString('base64');

const { fakeDb } = await import('../catalog/__fixtures__/fake-db.js');
const { readCredentials, saveCredentials } = await import('../catalog/credentials.js');
const { REMOVED_WORDS } = await import('./config.js');
const { handleWebhook } = await import('./webhooks.js');

/**
 * Shopify's webhooks (#1266): product changes ask for a read, the app's
 * removal takes the grant at once, shop/redact deletes the store's data,
 * and the customer topics have nothing to do. Each is safe twice.
 */

const SHOP = 'acme-outdoor.myshopify.com';
const NOW = new Date('2026-12-24T12:00:00Z');

async function connected() {
  const fake = fakeDb();
  fake.rows('catalog_sources').push({
    id: 's1',
    brand_id: 'b1',
    kind: 'shopify',
    account: SHOP,
    last_status: 'ok',
    sync_requested_at: null,
  });
  fake.rows('catalog_products').push({ id: 'p1', source_id: 's1', brand_id: 'b1' });
  await fake.db.from('shopify_installs').upsert({ shop: SHOP, source_id: 's1', secret: null });
  await saveCredentials('s1', { accessToken: 'shpat_x' }, { db: fake.db });
  return fake;
}

const run = (fake, topic, now = NOW) => handleWebhook({ topic, shop: SHOP }, { db: fake.db, now });

describe('handleWebhook', () => {
  it('asks for a read on a product change, keeping the first ask’s time', async () => {
    const fake = await connected();
    expect(await run(fake, 'products/update')).toEqual({ status: 200 });
    await run(fake, 'products/delete', new Date('2026-12-24T12:01:00Z'));
    expect(fake.rows('catalog_sources')[0].sync_requested_at).toBe(NOW.toISOString());
  });

  it('takes the grant at once when the app is removed, and says so on the source', async () => {
    const fake = await connected();
    await run(fake, 'app/uninstalled');
    await run(fake, 'app/uninstalled');
    expect(await readCredentials('s1', { db: fake.db })).toBeNull();
    expect(fake.rows('catalog_sources')[0]).toMatchObject({
      last_status: 'disconnected',
      last_error: REMOVED_WORDS,
    });
    expect(fake.rows('shopify_installs')[0].uninstalled_at).toBe(NOW.toISOString());
    // The products stay until the store asks for them to go.
    expect(fake.rows('catalog_products')).toHaveLength(1);
  });

  it('deletes the store’s source and install on shop/redact', async () => {
    const fake = await connected();
    await run(fake, 'shop/redact');
    await run(fake, 'shop/redact');
    expect(fake.rows('catalog_sources')).toHaveLength(0);
    expect(fake.rows('shopify_installs')).toHaveLength(0);
  });

  it('has nothing to send or delete for a store’s customers', async () => {
    const fake = await connected();
    expect(await run(fake, 'customers/data_request')).toEqual({ status: 200 });
    expect(await run(fake, 'customers/redact')).toEqual({ status: 200 });
    expect(fake.rows('catalog_sources')[0].last_status).toBe('ok');
  });

  it('answers 200 for a shop it doesn’t know', async () => {
    const fake = fakeDb();
    for (const topic of ['products/create', 'app/uninstalled', 'shop/redact']) {
      expect(await run(fake, topic)).toEqual({ status: 200 });
    }
  });
});
