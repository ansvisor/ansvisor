import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The board report (growth plan item 17): its AI revenue from Google
 * Analytics, and its lists cut to one page before the summary is written and
 * the report is saved. Other reports keep their full lists.
 */

type Call = [string, ...unknown[]];

let hasAnalytics = true;
const revenueBySince: Record<string, { ai_revenue: number; ai_sessions: number }> = {};
const inserted: Record<string, unknown>[] = [];
const rpcCalls: [string, Record<string, unknown>][] = [];

const VISITS = [
  ...Array.from({ length: 5 }, () => ({ source_platform: 'chatgpt', url: '/pricing' })),
  ...Array.from({ length: 4 }, () => ({ source_platform: 'perplexity', url: '/guide' })),
  ...Array.from({ length: 3 }, () => ({ source_platform: 'gemini', url: '/blog/a' })),
  ...Array.from({ length: 2 }, () => ({ source_platform: 'claude', url: '/blog/b' })),
];

function answer(table: string, calls: Call[]) {
  if (table === 'ai_traffic_logs') {
    const select = calls.find(([m]) => m === 'select');
    if ((select?.[2] as { head?: boolean } | undefined)?.head) {
      return { data: null, count: VISITS.length, error: null };
    }
    // One page of visits: fewer than a full page ends the scan.
    const from = calls.find(([m]) => m === 'range')?.[1] as number | undefined;
    return { data: from ? [] : VISITS, error: null };
  }
  if (table === 'ga_ai_traffic_stats') {
    return { data: hasAnalytics ? [{ id: 'g-1' }] : [], error: null };
  }
  if (table === 'brands')
    return {
      data: { id: 'b1', name: 'Acme', shopping_mode_enabled: false, ga_currency: 'EUR' },
      error: null,
    };
  if (table === 'reports') return { data: { id: 'report-1' }, error: null };
  return { data: [], error: null };
}

function query(table: string) {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of [
    'select',
    'eq',
    'is',
    'in',
    'gte',
    'lte',
    'lt',
    'order',
    'range',
    'limit',
  ]) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    };
  }
  builder.insert = (row: Record<string, unknown>) => {
    inserted.push(row);
    return builder;
  };
  builder.single = async () => answer(table, calls);
  builder.maybeSingle = async () => answer(table, calls);
  builder.then = (resolve: (a: unknown) => unknown) => resolve(answer(table, calls));
  return builder;
}

const client = {
  from: (table: string) => query(table),
  rpc: (name: string, args: Record<string, unknown>) => {
    rpcCalls.push([name, args]);
    const result = Promise.resolve({
      data: revenueBySince[args.p_since as string] ?? { ai_revenue: 0, ai_sessions: 0 },
      error: null,
    });
    return Object.assign(result, { single: () => result });
  },
  auth: {
    getSession: async () => ({ data: { session: { access_token: 'tok', user: { id: 'u1' } } } }),
  },
};
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));

const { createReport } = await import('./reports');

let summaryBodies: Record<string, unknown>[];

beforeEach(() => {
  inserted.length = 0;
  rpcCalls.length = 0;
  hasAnalytics = true;
  for (const key of Object.keys(revenueBySince)) delete revenueBySince[key];
  // 1–30 Nov, and the 30 days before.
  revenueBySince['2026-11-01'] = { ai_revenue: 12480.404, ai_sessions: 3120 };
  revenueBySince['2026-10-02'] = { ai_revenue: 9984, ai_sessions: 2900 };
  summaryBodies = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: { body: string }) => {
      summaryBodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ summary: 'Up.' }), { status: 200 });
    }),
  );
});

const PERIOD = { dateFrom: '2026-11-01T00:00:00.000Z', dateTo: '2026-11-30T23:59:59.999Z' };

async function make(template: 'board_report' | 'executive_summary') {
  await createReport('b1', { ...PERIOD, template, sections: ['aiTraffic', 'aiRevenue'] });
  return inserted[0] as {
    template: string;
    title: string;
    payload: {
      aiTraffic: { platformBreakdown: { platform: string }[]; topPages: unknown[] };
      aiRevenue?: Record<string, number | string | null>;
    };
  };
}

describe('the board report (growth plan item 17)', () => {
  it('saves what AI visits bought in the period and the 30 days before, to the cent', async () => {
    const row = await make('board_report');
    expect(row.template).toBe('board_report');
    expect(row.title).toBe('Board Report');
    expect(row.payload.aiRevenue).toEqual({
      currency: 'EUR',
      revenue: 12480.4,
      revenuePrev: 9984,
      sessions: 3120,
    });
    expect(
      rpcCalls
        .filter(([name]) => name === 'ga_traffic_totals')
        .map(([, a]) => [a.p_since, a.p_until]),
    ).toEqual([
      ['2026-11-01', '2026-11-30'],
      ['2026-10-02', '2026-10-31'],
    ]);
  });

  it('keeps its lists to one page, and writes the summary from that same page', async () => {
    const row = await make('board_report');
    expect(row.payload.aiTraffic.platformBreakdown.map((p) => p.platform)).toEqual([
      'chatgpt',
      'perplexity',
      'gemini',
    ]);
    expect(row.payload.aiTraffic.topPages).toEqual([]);
    const sent = summaryBodies[0] as {
      template: string;
      snapshot: { aiTraffic: { topPages: unknown[] } };
    };
    expect(sent.template).toBe('board_report');
    expect(sent.snapshot.aiTraffic.topPages).toEqual([]);
  });

  it('leaves the other reports their full lists', async () => {
    const row = await make('executive_summary');
    expect(row.payload.aiTraffic.platformBreakdown).toHaveLength(4);
    expect(row.payload.aiTraffic.topPages).toHaveLength(4);
    expect(row.payload.aiRevenue).toMatchObject({ revenue: 12480.4 });
  });

  it('leaves AI revenue out without Analytics data, reading nothing more', async () => {
    hasAnalytics = false;
    const row = await make('board_report');
    expect(row.payload.aiRevenue).toBeUndefined();
    expect(rpcCalls.some(([name]) => name === 'ga_traffic_totals')).toBe(false);
  });

  it('leaves AI revenue out when Analytics records no purchases from AI', async () => {
    revenueBySince['2026-11-01'] = { ai_revenue: 0, ai_sessions: 800 };
    revenueBySince['2026-10-02'] = { ai_revenue: 0, ai_sessions: 700 };
    const row = await make('board_report');
    expect(row.payload.aiRevenue).toBeUndefined();
  });
});
