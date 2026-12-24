// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Integration requests (00571), the server side: every key checked against
 * the Coming soon list, every note cleaned and capped, the plan checked
 * first, and every read and write made as the signed-in person, on their
 * own organization, through their own client (RLS); never the admin client.
 */

const ME = 'user-1';
const ORG = 'org-1';
const BRAND = '11111111-1111-4111-8111-111111111111';

let signedIn = true;
let org: string | null = ORG;
let rows: { integration_key: string; created_at: string }[] = [];
let othersToday = 0;
let insertError: { code?: string; message: string } | null = null;
let deleteError: { message: string } | null = null;
/** Every query: its table, what it did, and its filters. */
let queries: { table: string; op: string; filters: [string, unknown][]; row?: unknown }[] = [];
const order: string[] = [];
const gate = vi.hoisted(() => ({ refuse: null as Error | null, calls: [] as unknown[] }));

vi.mock('@/lib/subscription-guard', () => ({
  assertWritable: async (options: unknown) => {
    order.push('assertWritable');
    gate.calls.push(options);
    if (gate.refuse) throw gate.refuse;
  },
}));
vi.mock('@/lib/supabase/admin', () => {
  throw new Error('integration requests never use the admin client');
});
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: ME } : null } }) },
    from: (table: string) => {
      order.push(`from:${table}`);
      const query = {
        table,
        op: 'select',
        filters: [] as [string, unknown][],
        row: undefined as unknown,
      };
      queries.push(query);
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          query.filters.push([column, value]);
          return chain;
        },
        gte: async (column: string, value: unknown) => {
          query.filters.push([column, value]);
          return { count: othersToday, error: null };
        },
        order: () => chain,
        limit: async () => ({ data: rows, error: null }),
        maybeSingle: async () => ({ data: org ? { organization_id: org } : null, error: null }),
        insert: async (row: unknown) => {
          query.op = 'insert';
          query.row = row;
          return { error: insertError };
        },
        delete: () => {
          query.op = 'delete';
          const del = {
            eq: (column: string, value: unknown) => {
              query.filters.push([column, value]);
              return del;
            },
            then: (resolve: (value: { error: typeof deleteError }) => void) =>
              resolve({ error: deleteError }),
          };
          return del;
        },
      };
      return chain;
    },
  }),
}));

const { readIntegrationRequests, sendIntegrationRequest, setIntegrationRequest } =
  await import('./integration-requests');

beforeEach(() => {
  signedIn = true;
  org = ORG;
  rows = [];
  othersToday = 0;
  insertError = null;
  deleteError = null;
  queries = [];
  order.length = 0;
  gate.refuse = null;
  gate.calls = [];
});

const writes = () => queries.filter((q) => q.op !== 'select' || q.table === 'integration_requests');
const scopedToMe = (query: { filters: [string, unknown][] }) => {
  expect(query.filters).toContainEqual(['user_id', ME]);
  expect(query.filters).toContainEqual(['organization_id', ORG]);
};

describe('setIntegrationRequest', () => {
  it('checks the plan first, then adds the request as the person, in their organization', async () => {
    expect(await setIntegrationRequest('shopify', true, BRAND)).toEqual({
      ok: true,
      requested: true,
    });
    expect(order[0]).toBe('assertWritable');
    expect(gate.calls).toEqual([{ brandId: BRAND }]);
    const [insert] = writes();
    expect(insert).toMatchObject({
      table: 'integration_requests',
      op: 'insert',
      row: { organization_id: ORG, brand_id: BRAND, user_id: ME, integration_key: 'shopify' },
    });
  });

  it('keeps one request when it was asked already (another tab)', async () => {
    insertError = { code: '23505', message: 'duplicate key' };
    expect(await setIntegrationRequest('strapi', true, null)).toEqual({
      ok: true,
      requested: true,
    });
    insertError = { code: '42501', message: 'denied' };
    expect(await setIntegrationRequest('strapi', true, null)).toEqual({
      ok: false,
      error: 'server',
    });
  });

  it("takes it back: deletes only the person's own row for that key, in their organization", async () => {
    expect(await setIntegrationRequest('zapier', false, BRAND)).toEqual({
      ok: true,
      requested: false,
    });
    const [del] = writes();
    expect(del.op).toBe('delete');
    scopedToMe(del);
    expect(del.filters).toContainEqual(['integration_key', 'zapier']);
  });

  it.each([
    ['a key the list has no card for', 'cloro', BRAND],
    ['a "Don\'t see yours?" key', 'other', BRAND],
    ["a key that isn't text", 42, BRAND],
    ["a brand id that isn't one", 'shopify', 'b1; drop table'],
  ])('refuses %s, before anything is checked or written', async (_, key, brandId) => {
    expect(await setIntegrationRequest(key as string, true, brandId)).toEqual({
      ok: false,
      error: 'invalid',
    });
    expect(order).toEqual([]);
  });

  it('writes nothing on a read-only workspace or the demo brand', async () => {
    gate.refuse = Object.assign(new Error('read-only'), { digest: 'subscription_inactive' });
    await expect(setIntegrationRequest('shopify', true, BRAND)).rejects.toThrow('read-only');
    expect(queries).toEqual([]);
  });

  it('says server when the organization is missing, and refuses no one signed in', async () => {
    org = null;
    expect(await setIntegrationRequest('shopify', true, null)).toEqual({
      ok: false,
      error: 'server',
    });
    signedIn = false;
    await expect(setIntegrationRequest('shopify', true, null)).rejects.toThrow('Unauthorized');
  });
});

describe('sendIntegrationRequest', () => {
  it('cleans the note and adds it as an "other" request, as the person', async () => {
    expect(await sendIntegrationRequest('  Shopware\n 6  ', BRAND)).toEqual({ ok: true });
    expect(order[0]).toBe('assertWritable');
    expect(gate.calls).toEqual([{ brandId: BRAND }]);
    const [count, insert] = writes();
    scopedToMe(count);
    expect(count.filters).toContainEqual(['integration_key', 'other']);
    expect(insert.row).toEqual({
      organization_id: ORG,
      brand_id: BRAND,
      user_id: ME,
      integration_key: 'other',
      note: 'Shopware 6',
    });
  });

  it('turns down a note too short or too long, before anything is checked', async () => {
    expect(await sendIntegrationRequest(' x ', null)).toEqual({ ok: false, error: 'short' });
    expect(await sendIntegrationRequest('a'.repeat(201), null)).toEqual({
      ok: false,
      error: 'long',
    });
    expect(order).toEqual([]);
  });

  it('stops at 5 a day, and when the database says the limit is reached', async () => {
    othersToday = 5;
    expect(await sendIntegrationRequest('Klaviyo', null)).toEqual({ ok: false, error: 'tooMany' });
    expect(queries.some((q) => q.op === 'insert')).toBe(false);

    othersToday = 4;
    insertError = { code: '54000', message: 'integration_requests: daily limit reached' };
    expect(await sendIntegrationRequest('Klaviyo', null)).toEqual({ ok: false, error: 'tooMany' });
  });
});

describe('readIntegrationRequests', () => {
  it("reads the person's own keys, in their organization, and their notes sent today", async () => {
    const now = Date.now();
    rows = [
      { integration_key: 'shopify', created_at: new Date(now - 1000).toISOString() },
      { integration_key: 'other', created_at: new Date(now - 2000).toISOString() },
      { integration_key: 'other', created_at: new Date(now - 2 * 86_400_000).toISOString() },
      // A key the list no longer has (it shipped): not shown.
      { integration_key: 'retired-tool', created_at: new Date(now).toISOString() },
    ];
    expect(await readIntegrationRequests()).toEqual({ ok: true, keys: ['shopify'], sentToday: 1 });
    const read = queries.find((q) => q.table === 'integration_requests')!;
    scopedToMe(read);
    // A read needs no plan.
    expect(order).not.toContain('assertWritable');
  });

  it('reads nothing without an organization', async () => {
    org = null;
    expect(await readIntegrationRequests()).toEqual({ ok: false });
  });
});
