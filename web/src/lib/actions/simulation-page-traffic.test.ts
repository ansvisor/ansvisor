import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  brand: null as object | null,
  rows: {} as Record<string, object[]>,
}));
const asked = vi.hoisted(() => [] as { table: string; path?: string }[]);
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const ask: { table: string; path?: string } = { table };
      asked.push(ask);
      let range = [0, 999];
      const query = {
        select: () => query,
        eq: () => query,
        gt: () => query,
        gte: () => query,
        lte: () => query,
        order: () => query,
        limit: () => query,
        ilike: (_: string, path: string) => ((ask.path = path), query),
        range: (a: number, b: number) => ((range = [a, b]), query),
        maybeSingle: async () => ({ data: db.brand, error: null }),
        then: (done: (r: object) => void) =>
          done({
            data: (db.rows[ask.path ?? table] ?? []).slice(range[0], range[1] + 1),
            error: null,
          }),
      };
      return query;
    },
  }),
}));
const { getPageTraffic } = await import('./simulation-page-traffic');

const row = { sessions: 10, transactions: 1, purchase_revenue: '20.5', key_events: 2 };
beforeEach(() => {
  asked.length = 0;
  db.brand = { ga_property_id: '1', ga_currency: 'EUR' };
  db.rows = {};
});

it('has nothing to say without a property', async () => {
  db.brand = { ga_property_id: null };
  expect(await getPageTraffic('b', 'https://a.example/x')).toBeNull();
  expect(asked.map((a) => a.table)).toEqual(['brands']);
});

it('adds up the page however Analytics writes its path, past a thousand rows', async () => {
  db.rows = { '/su\\_bot': Array(1200).fill(row), '/su\\_bot/': [row], ga_page_stats: [{ id: 1 }] };
  expect(await getPageTraffic('b', 'https://a.example/Su_Bot/?utm=1')).toEqual({
    visits: 12_010,
    sales: 1201,
    revenue: 1201 * 20.5,
    keyEvents: 2402,
    sells: true,
    currency: 'EUR',
  });
});

it('looks for a path with letters beyond ASCII both ways, and the home page as itself', async () => {
  await getPageTraffic('b', 'https://a.example/kışlık');
  const paths = () => asked.filter((a) => a.path).map((a) => a.path);
  expect(paths()).toEqual([
    '/kışlık',
    '/kışlık/',
    '/k\\%c4\\%b1\\%c5\\%9fl\\%c4\\%b1k',
    '/k\\%c4\\%b1\\%c5\\%9fl\\%c4\\%b1k/',
  ]);
  asked.length = 0;
  expect(await getPageTraffic('b', 'https://a.example')).toMatchObject({ sells: false, visits: 0 });
  expect(paths()).toEqual(['/']);
});
