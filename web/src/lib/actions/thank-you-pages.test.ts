import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Thank-you pages' server actions (00616): read and written with the
 * person's own client, behind the subscription guard, a saved page counted
 * on the last 30 days (apply_thank_you_page).
 */

type Result = {
  data?: unknown;
  count?: number | null;
  error: { code?: string; message: string } | null;
};
let results: Record<string, Result>;
let rpcResults: Record<string, Result>;
let calls: [string, ...unknown[]][][];
let rpcCalls: [string, unknown][];
const order: string[] = [];

const assertWritable = vi.fn<(scope: { brandId?: string }) => Promise<void>>(async () => {
  order.push('guard');
});
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => {
    order.push('client');
    return {
      from: (table: string) => {
        const call: [string, ...unknown[]][] = [['from', table]];
        calls.push(call);
        let op = 'select';
        const chain: Record<string, unknown> = {};
        for (const method of [
          'select',
          'eq',
          'order',
          'limit',
          'insert',
          'update',
          'delete',
          'maybeSingle',
        ]) {
          chain[method] = (...args: unknown[]) => {
            call.push([method, ...args]);
            if (['insert', 'update', 'delete'].includes(method)) op = method;
            if (method === 'select' && (args[1] as { head?: boolean } | undefined)?.head) {
              op = 'count';
            }
            return chain;
          };
        }
        chain.then = (resolve: (value: unknown) => unknown) => resolve(results[op]);
        return chain;
      },
      rpc: async (name: string, args: unknown) => {
        rpcCalls.push([name, args]);
        return rpcResults[name];
      },
    };
  }),
}));

const { deleteThankYouPage, getThankYouPages, saveThankYouPage } =
  await import('./thank-you-pages');

const BRAND = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const PAGE = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const ROW = {
  id: PAGE,
  url_contains: '/thank-you',
  goal: 'order',
  value: '49.90',
  currency: 'EUR',
};

beforeEach(() => {
  calls = [];
  rpcCalls = [];
  order.length = 0;
  assertWritable.mockClear();
  results = {
    select: { data: [ROW], error: null },
    count: { count: 3, error: null },
    insert: { data: ROW, error: null },
    update: { data: [ROW], error: null },
    delete: { data: [{ id: PAGE }], error: null },
  };
  rpcResults = {
    thank_you_page_counts: { data: [{ rule_id: PAGE, conversions: 4 }], error: null },
    apply_thank_you_page: { data: 6, error: null },
  };
});

describe('getThankYouPages', () => {
  it('reads the brand’s pages with their last 30 days', async () => {
    expect(await getThankYouPages(BRAND)).toEqual([
      {
        id: PAGE,
        urlContains: '/thank-you',
        goal: 'order',
        value: 49.9,
        currency: 'EUR',
        conversions: 4,
      },
    ]);
    expect(calls[0]).toContainEqual(['eq', 'brand_id', BRAND]);
    expect(rpcCalls).toEqual([['thank_you_page_counts', { p_brand_id: BRAND, p_days: 30 }]]);
  });

  it('reads none before 00616, still shows pages without counts, and throws otherwise', async () => {
    expect(await getThankYouPages('not-a-brand')).toEqual([]);
    results.select = { error: { code: '42P01', message: 'missing' } };
    expect(await getThankYouPages(BRAND)).toEqual([]);

    results.select = { data: [ROW], error: null };
    rpcResults.thank_you_page_counts = { error: { message: 'boom' } };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await getThankYouPages(BRAND))[0].conversions).toBe(0);
    error.mockRestore();

    results.select = { error: { code: 'XX000', message: 'boom' } };
    await expect(getThankYouPages(BRAND)).rejects.toThrow('boom');
  });
});

describe('saveThankYouPage', () => {
  const input = {
    brandId: BRAND,
    urlContains: 'https://shop.example/thank-you#top',
    goal: 'order',
    value: '49,90',
    currency: 'eur',
  };

  it('guards first, adds the page cleaned, then counts the last 30 days', async () => {
    const result = await saveThankYouPage(input);
    expect(order[0]).toBe('guard');
    expect(assertWritable).toHaveBeenCalledWith({ brandId: BRAND });
    const insert = calls.find((c) => c.some(([m]) => m === 'insert'))!;
    expect(insert).toContainEqual([
      'insert',
      { brand_id: BRAND, url_contains: '/thank-you', goal: 'order', value: 49.9, currency: 'EUR' },
    ]);
    expect(rpcCalls).toEqual([['apply_thank_you_page', { p_brand_id: BRAND, p_rule_id: PAGE }]]);
    expect(result).toEqual({
      page: expect.objectContaining({ id: PAGE, conversions: 6 }),
      counted: true,
    });
  });

  it('changes a page of the brand by its id', async () => {
    await saveThankYouPage({ ...input, id: PAGE, value: '', currency: null });
    const update = calls.find((c) => c.some(([m]) => m === 'update'))!;
    expect(update).toContainEqual([
      'update',
      { url_contains: '/thank-you', goal: 'order', value: null, currency: null },
    ]);
    expect(update).toContainEqual(['eq', 'id', PAGE]);
    expect(update).toContainEqual(['eq', 'brand_id', BRAND]);
  });

  it('refuses what it can’t save, before writing', async () => {
    expect(await saveThankYouPage({ ...input, urlContains: '/' })).toEqual({ error: 'tooBroad' });
    expect(await saveThankYouPage({ ...input, goal: 'refund' })).toEqual({ error: 'goal' });
    expect(await saveThankYouPage({ ...input, currency: '' })).toEqual({ error: 'value' });
    expect(await saveThankYouPage({ ...input, id: 'nope' })).toEqual({ error: 'invalid' });
    expect(calls).toEqual([]);
    expect(assertWritable).toHaveBeenCalledTimes(4);

    results.count = { count: 20, error: null };
    expect(await saveThankYouPage(input)).toEqual({ error: 'limit' });
    expect(calls.some((c) => c.some(([m]) => m === 'insert'))).toBe(false);
  });

  it('turns the database’s refusals into their errors', async () => {
    results.insert = { error: { code: '23505', message: 'duplicate key' } };
    expect(await saveThankYouPage(input)).toEqual({ error: 'duplicate' });
    results.insert = {
      error: { code: '23514', message: 'a brand has at most 20 thank-you pages' },
    };
    expect(await saveThankYouPage(input)).toEqual({ error: 'limit' });
    results.insert = { error: { code: '42501', message: 'row-level security' } };
    expect(await saveThankYouPage(input)).toEqual({ error: 'forbidden' });
    results.update = { data: [], error: null };
    expect(await saveThankYouPage({ ...input, id: PAGE })).toEqual({ error: 'forbidden' });
    expect(rpcCalls).toEqual([]);
  });

  it('keeps a page saved when counting the past fails', async () => {
    rpcResults.apply_thank_you_page = { error: { message: 'timeout' } };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await saveThankYouPage(input)).toEqual({
      page: expect.objectContaining({ id: PAGE, conversions: 0 }),
      counted: false,
    });
    error.mockRestore();
  });
});

describe('deleteThankYouPage', () => {
  it('guards first and removes the brand’s page', async () => {
    expect(await deleteThankYouPage({ brandId: BRAND, id: PAGE })).toEqual({ ok: true });
    expect(order[0]).toBe('guard');
    expect(calls[0]).toEqual([
      ['from', 'brand_thank_you_pages'],
      ['delete'],
      ['eq', 'id', PAGE],
      ['eq', 'brand_id', BRAND],
      ['select', 'id'],
    ]);
  });

  it('says forbidden when nothing was removed, and invalid for a bad id', async () => {
    results.delete = { data: [], error: null };
    expect(await deleteThankYouPage({ brandId: BRAND, id: PAGE })).toEqual({
      error: 'forbidden',
    });
    expect(await deleteThankYouPage({ brandId: BRAND, id: 'x' })).toEqual({ error: 'invalid' });
  });
});
