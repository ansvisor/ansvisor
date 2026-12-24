import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The conversions card's status (00615), read with the member's own client:
 * the brand's tag and test columns, its latest conversion and the last 30
 * days' count.
 */

type Result = { data?: unknown; count?: number | null; error: { message: string } | null };
let brandResult: Result;
let latestResult: Result;
let countResult: Result;
let queries: [string, ...unknown[]][][];

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      const calls: [string, ...unknown[]][] = [['from', table]];
      queries.push(calls);
      let head = false;
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'gte', 'order', 'limit', 'maybeSingle']) {
        chain[method] = (...args: unknown[]) => {
          calls.push([method, ...args]);
          if (method === 'select' && (args[1] as { head?: boolean } | undefined)?.head) head = true;
          return chain;
        };
      }
      chain.then = (resolve: (value: unknown) => unknown) =>
        resolve(table === 'brands' ? brandResult : head ? countResult : latestResult);
      return chain;
    },
  })),
}));

const { getConversionStatus } = await import('./conversion-status');

const NOW = new Date('2026-12-13T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  queries = [];
  brandResult = {
    data: {
      conversion_tag_seen_at: '2026-12-13T11:50:00Z',
      conversion_test_at: '2026-12-13T11:55:00Z',
      conversion_test_goal: 'signup',
      conversion_test_path: '/welcome',
    },
    error: null,
  };
  latestResult = {
    data: {
      occurred_at: '2026-12-12T09:00:00Z',
      goal: 'order',
      url: 'https://acme.example/checkout/thanks',
      first_source: 'perplexity.ai',
    },
    error: null,
  };
  countResult = { count: 7, error: null };
});

describe('getConversionStatus', () => {
  it('reads the tag, the latest test and conversion, and the 30 days’ count', async () => {
    expect(await getConversionStatus('b1')).toEqual({
      tagSeenAt: '2026-12-13T11:50:00Z',
      lastConversion: {
        at: '2026-12-12T09:00:00Z',
        goal: 'order',
        path: '/checkout/thanks',
        source: 'perplexity.ai',
      },
      conversionCount: 7,
      test: { at: '2026-12-13T11:55:00Z', goal: 'signup', path: '/welcome' },
    });
    expect(queries).toEqual([
      [
        ['from', 'brands'],
        [
          'select',
          'conversion_tag_seen_at, conversion_test_at, conversion_test_goal, conversion_test_path',
        ],
        ['eq', 'id', 'b1'],
        ['maybeSingle'],
      ],
      [
        ['from', 'ai_traffic_events'],
        ['select', 'occurred_at, goal, url, first_source'],
        ['eq', 'brand_id', 'b1'],
        ['eq', 'kind', 'conversion'],
        ['order', 'occurred_at', { ascending: false }],
        ['limit', 1],
        ['maybeSingle'],
      ],
      [
        ['from', 'ai_traffic_events'],
        ['select', 'id', { count: 'exact', head: true }],
        ['eq', 'brand_id', 'b1'],
        ['eq', 'kind', 'conversion'],
        ['gte', 'occurred_at', '2026-11-13T12:00:00.000Z'],
      ],
    ]);
  });

  it('reads nothing yet for a brand without conversions', async () => {
    latestResult = { data: null, error: null };
    countResult = { count: null, error: null };
    brandResult = {
      data: {
        conversion_tag_seen_at: null,
        conversion_test_at: null,
        conversion_test_goal: null,
        conversion_test_path: null,
      },
      error: null,
    };
    expect(await getConversionStatus('b1')).toEqual({
      tagSeenAt: null,
      lastConversion: null,
      conversionCount: 0,
      test: null,
    });
  });

  it('reads the tag and test as not seen while the brand’s columns can’t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    brandResult = {
      data: null,
      error: { message: 'column brands.conversion_tag_seen_at does not exist' },
    };
    const read = await getConversionStatus('b1');
    expect(read.tagSeenAt).toBeNull();
    expect(read.test).toBeNull();
    expect(read.conversionCount).toBe(7);
    expect(console.error).toHaveBeenCalled();
  });

  it('throws when the conversions can’t be read, so the card says it couldn’t check', async () => {
    latestResult = { data: null, error: { message: 'boom' } };
    await expect(getConversionStatus('b1')).rejects.toThrow('boom');
    latestResult = { data: null, error: null };
    countResult = { count: null, error: { message: 'count failed' } };
    await expect(getConversionStatus('b1')).rejects.toThrow('count failed');
  });
});
