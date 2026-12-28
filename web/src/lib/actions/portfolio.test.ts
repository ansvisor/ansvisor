import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Portfolio's read (development plan, item 06): the person's organization's
 * brands, the demo brand left out, each with its week scores, lost prompts,
 * open actions, latest report and AI revenue (growth plan item 12), read as
 * the person.
 */

type Query = [string, ...unknown[]][];
let queries: Query[];
let rpcCalls: [string, Record<string, unknown>][];
let failBrand: string | null;
let failRevenue: boolean;

const BRANDS = [
  {
    id: 'b-sedir',
    name: 'Sedir Sigorta',
    logo_url: null,
    is_active: true,
    is_demo: false,
    client_group: 'Sedir Group',
    owner_id: 'u-ayse',
    brand_domains: [
      { domain: 'blog.sedir.example', is_primary: false },
      { domain: 'sedir.example', is_primary: true },
    ],
  },
  {
    id: 'b-demo',
    name: 'Brewline Coffee',
    logo_url: null,
    is_active: true,
    is_demo: true,
    brand_domains: [],
  },
  {
    id: 'b-orkide',
    name: 'Orkide Mobilya',
    logo_url: 'https://cdn.example/orkide.png',
    is_active: false,
    is_demo: false,
    brand_domains: [{ domain: 'orkide.example', is_primary: true }],
  },
];

// Each week's answers, oldest first: Sedir falls, Orkide has no answers before this week.
const WEEKS: Record<string, { answers: number; mention_answers: number }[]> = {
  'b-sedir': [
    { answers: 100, mention_answers: 60 },
    { answers: 100, mention_answers: 60 },
    { answers: 100, mention_answers: 60 },
    { answers: 100, mention_answers: 40 },
  ],
  'b-orkide': [
    { answers: 0, mention_answers: 0 },
    { answers: 0, mention_answers: 0 },
    { answers: 0, mention_answers: 0 },
    { answers: 50, mention_answers: 25 },
  ],
};

// Analytics' AI purchase revenue by window start: Sedir has Analytics and
// sales, Orkide has no Analytics data. The four weeks to 8 Dec start on
// 11 Nov; the four before, on 14 Oct.
const GA_BRANDS = ['b-sedir'];
const REVENUE: Record<string, Record<string, number>> = {
  'b-sedir': { '2026-11-11': 1250.504, '2026-10-14': 1000 },
};

/** A result the way supabase-js gives it: awaitable, or narrowed with .single(). */
const result = (value: unknown) => {
  const promise = Promise.resolve(value);
  return Object.assign(promise, { single: () => promise });
};

vi.mock('@/lib/supabase/scoped', () => ({
  dbClient: vi.fn(async () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcCalls.push([name, args]);
      const brandId = args.p_brand_id as string;
      if (brandId === failBrand) {
        return result({ data: null, error: { message: 'statement timeout' } });
      }
      if (name === 'visibility_lost_prompts') {
        return result({ data: { lost: brandId }, error: null });
      }
      if (name === 'ga_traffic_totals') {
        if (failRevenue) return result({ data: null, error: { message: 'statement timeout' } });
        return result({
          data: { ai_revenue: REVENUE[brandId]?.[args.p_since as string] ?? 0 },
          error: null,
        });
      }
      const week = rpcCalls.filter(([n, a]) => n === name && a.p_brand_id === brandId).length - 1;
      return result({
        data: { ...WEEKS[brandId][week], citation_answers: 0, position_factor: null },
        error: null,
      });
    },
    from: (table: string) => {
      const calls: Query = [['from', table]];
      queries.push(calls);
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in', 'is', 'order', 'limit']) {
        chain[method] = (...args: unknown[]) => (calls.push([method, ...args]), chain);
      }
      const brandId = () => calls.find(([m, column]) => m === 'eq' && column === 'brand_id')?.[2];
      chain.single = () => Promise.resolve({ data: { organization_id: 'org-1' }, error: null });
      chain.maybeSingle = () => Promise.resolve({ data: { ga_currency: 'TRY' }, error: null });
      chain.then = (resolve: (value: unknown) => void) => {
        if (table === 'brands') return resolve({ data: BRANDS, error: null });
        if (table === 'actions') {
          return resolve({ count: brandId() === 'b-sedir' ? 5 : 0, error: null });
        }
        if (table === 'ga_ai_traffic_stats') {
          return resolve({
            data: GA_BRANDS.includes(brandId() as string) ? [{ id: 'g-1' }] : [],
            error: null,
          });
        }
        return resolve({
          data: brandId() === 'b-sedir' ? [{ created_at: '2026-12-08T10:00:00Z' }] : [],
          error: null,
        });
      };
      return chain;
    },
  })),
}));

// Two cells of one prompt and one of another: two prompts lost.
vi.mock('@/lib/lost-prompts', async (load) => ({
  ...(await load<typeof import('@/lib/lost-prompts')>()),
  parseLostPrompts: (raw: { lost: string }) =>
    raw.lost === 'b-sedir'
      ? {
          complete: true,
          asOf: '2026-12-08',
          cells: [{ promptId: 'p1' }, { promptId: 'p1' }, { promptId: 'p2' }],
          lastWeekLost: 0,
          regained: 0,
        }
      : null,
}));

// setPortfolioDetails: the person's own client, role, plan check, and the members check.
let manager: boolean;
let brandAllowed: boolean;
let memberFound: boolean;
let written: { row: Record<string, unknown>; filters: [string, unknown][] }[];
let memberFilters: [string, unknown][];
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            single: async () => ({ data: { organization_id: 'org-1' }, error: null }),
          }),
        };
      }
      return {
        update: (row: Record<string, unknown>) => {
          const entry = { row, filters: [] as [string, unknown][] };
          written.push(entry);
          const chain = {
            eq: (column: string, value: unknown) => (entry.filters.push([column, value]), chain),
            select: async () => ({ data: [{ id: 'b-sedir' }], error: null }),
          };
          return chain;
        },
      };
    },
    rpc: async () => ({ data: brandAllowed, error: null }),
  }),
}));
vi.mock('@/lib/session-role', () => ({ isManager: async () => manager }));
const assertWritable = vi.hoisted(() => vi.fn());
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => {
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => (memberFilters.push([column, value]), chain),
        maybeSingle: async () => ({ data: memberFound ? { id: 'u-ayse' } : null, error: null }),
      };
      return chain;
    },
  },
}));

const { getPortfolio, setPortfolioDetails } = await import('./portfolio');

beforeEach(() => {
  queries = [];
  rpcCalls = [];
  failBrand = null;
  failRevenue = false;
  vi.useFakeTimers({ now: new Date('2026-12-08T12:00:00Z'), toFake: ['Date'] });
});

describe('getPortfolio', () => {
  it("reads the organization's brands, not the demo brand, each with its own figures", async () => {
    const brands = await getPortfolio();
    expect(queries[1]).toEqual(
      expect.arrayContaining([
        ['from', 'brands'],
        ['eq', 'organization_id', 'org-1'],
      ]),
    );
    expect(brands.map((b) => b.name)).toEqual(['Sedir Sigorta', 'Orkide Mobilya']);
    expect(brands[0]).toEqual({
      id: 'b-sedir',
      name: 'Sedir Sigorta',
      domain: 'sedir.example',
      logoUrl: null,
      isActive: true,
      clientGroup: 'Sedir Group',
      ownerId: 'u-ayse',
      visibility: 24,
      trend: [36, 36, 36, 24],
      change: -12,
      lostPrompts: 2,
      openActions: 5,
      lastReport: '2026-12-08T10:00:00Z',
      // To the cent.
      aiRevenue: { currency: 'TRY', current: 1250.5, previous: 1000 },
      failed: false,
    });
    expect(brands[1]).toMatchObject({
      isActive: false,
      // Never grouped or given an owner.
      clientGroup: null,
      ownerId: null,
      visibility: 30,
      trend: [null, null, null, 30],
      // No answers last week: nothing to compare with.
      change: null,
      lostPrompts: null,
      openActions: 0,
      lastReport: null,
      // No Analytics data: no revenue read at all.
      aiRevenue: null,
    });
    expect(
      rpcCalls.some(
        ([name, args]) => name === 'ga_traffic_totals' && args.p_brand_id === 'b-orkide',
      ),
    ).toBe(false);
  });

  it('reads AI revenue for the four weeks the line covers and the four before', async () => {
    await getPortfolio();
    expect(
      rpcCalls
        .filter(([name, args]) => name === 'ga_traffic_totals' && args.p_brand_id === 'b-sedir')
        .map(([, args]) => [args.p_since, args.p_until]),
    ).toEqual([
      ['2026-11-11', '2026-12-08'],
      ['2026-10-14', '2026-11-10'],
    ]);
  });

  it('shows no revenue for a brand whose Analytics records no purchases from AI', async () => {
    REVENUE['b-sedir'] = { '2026-11-11': 0, '2026-10-14': 0 };
    try {
      const [sedir] = await getPortfolio();
      expect(sedir.aiRevenue).toBeNull();
    } finally {
      REVENUE['b-sedir'] = { '2026-11-11': 1250.504, '2026-10-14': 1000 };
    }
  });

  it("keeps a brand's other figures when its revenue can't be read", async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    failRevenue = true;
    const [sedir] = await getPortfolio();
    expect(spy).toHaveBeenCalledWith(
      '[portfolio] AI revenue read failed',
      'b-sedir',
      expect.anything(),
    );
    spy.mockRestore();
    expect(sedir).toMatchObject({ failed: false, visibility: 24, aiRevenue: null });
  });

  it('reads each week as Visibility reads a 7-day range: the daily rollups', async () => {
    await getPortfolio();
    expect(
      rpcCalls
        .filter(
          ([name, args]) =>
            name === 'ai_visibility_aggregates_daily' && args.p_brand_id === 'b-sedir',
        )
        .map(([, args]) => [args.p_day_from, args.p_day_to]),
    ).toEqual([
      ['2026-11-11', '2026-11-17'],
      ['2026-11-18', '2026-11-24'],
      ['2026-11-25', '2026-12-01'],
      ['2026-12-02', '2026-12-08'],
    ]);
    expect(rpcCalls.some(([, args]) => args.p_brand_id === 'b-demo')).toBe(false);
    // Open actions: new, in progress or on hold, not deleted.
    const actions = queries.find((q) => q[0][1] === 'actions')!;
    expect(actions).toEqual(
      expect.arrayContaining([
        ['in', 'status', ['new', 'in_progress', 'on_hold']],
        ['is', 'deleted_at', null],
      ]),
    );
  });

  it("marks a brand whose figures can't be read, and still shows the others", async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    failBrand = 'b-sedir';
    const brands = await getPortfolio();
    spy.mockRestore();
    expect(brands[0]).toMatchObject({ id: 'b-sedir', failed: true, visibility: null });
    expect(brands[1]).toMatchObject({ id: 'b-orkide', failed: false, visibility: 30 });
  });
});

describe('setPortfolioDetails', () => {
  beforeEach(() => {
    manager = true;
    brandAllowed = true;
    memberFound = true;
    written = [];
    memberFilters = [];
    assertWritable.mockReset();
  });

  it("saves a brand's client group, tidied, and its owner, a member of the workspace", async () => {
    expect(
      await setPortfolioDetails('b-sedir', { clientGroup: '  Sedir   Group ', ownerId: 'u-ayse' }),
    ).toEqual({ ok: true, clientGroup: 'Sedir Group', ownerId: 'u-ayse' });
    expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b-sedir' });
    expect(memberFilters).toEqual([
      ['id', 'u-ayse'],
      ['organization_id', 'org-1'],
    ]);
    expect(written).toEqual([
      {
        row: { client_group: 'Sedir Group', owner_id: 'u-ayse' },
        filters: [
          ['id', 'b-sedir'],
          ['organization_id', 'org-1'],
        ],
      },
    ]);
  });

  it('clears both with empty values', async () => {
    expect(await setPortfolioDetails('b-sedir', { clientGroup: '  ', ownerId: null })).toEqual({
      ok: true,
      clientGroup: null,
      ownerId: null,
    });
    expect(memberFilters).toHaveLength(0);
    expect(written[0].row).toEqual({ client_group: null, owner_id: null });
  });

  it('refuses a client group too long, or an owner from outside the workspace', async () => {
    expect(
      await setPortfolioDetails('b-sedir', { clientGroup: 'x'.repeat(81), ownerId: null }),
    ).toEqual({ ok: false, failure: 'invalid' });
    memberFound = false;
    expect(
      await setPortfolioDetails('b-sedir', { clientGroup: null, ownerId: 'u-elsewhere' }),
    ).toEqual({ ok: false, failure: 'invalid' });
    expect(written).toHaveLength(0);
  });

  it('refuses someone who is not a manager, or a brand out of their reach', async () => {
    manager = false;
    expect(await setPortfolioDetails('b-sedir', { clientGroup: 'A', ownerId: null })).toEqual({
      ok: false,
      failure: 'notAllowed',
    });
    manager = true;
    brandAllowed = false;
    expect(await setPortfolioDetails('b-sedir', { clientGroup: 'A', ownerId: null })).toEqual({
      ok: false,
      failure: 'notAllowed',
    });
    expect(written).toHaveLength(0);
  });
});
