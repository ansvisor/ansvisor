// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Sentiment by brand, the staff's actions (00622): staff only, a brand's
 * sentiment turned off or on with the admin client and one log row, the
 * brands with it off, and a search by name without demo brands. Supabase is
 * a stand-in.
 */

const BRAND = '33333333-3333-4333-8333-333333333333';
const ORG = '11111111-1111-4111-8111-111111111111';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  brands: [] as Record<string, unknown>[],
  updates: [] as { table: string; payload: Record<string, unknown> }[],
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
  ilike: [] as string[],
  revalidate: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: state.revalidate }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));

function from(table: string) {
  const filters: [string, unknown][] = [];
  let update: Row | null = null;
  let pattern: string | null = null;
  const rows = () =>
    state.brands.filter(
      (row) =>
        filters.every(([column, value]) => row[column] === value) &&
        (pattern === null ||
          String(row.name).toLowerCase().includes(pattern.replaceAll('%', '').toLowerCase())),
    );
  const run = () => {
    if (update) {
      state.updates.push({ table, payload: update });
      for (const row of rows()) Object.assign(row, update);
      return { data: null, error: null };
    }
    return { data: rows(), error: null };
  };
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => (filters.push([column, value]), builder),
    ilike: (_column: string, value: string) => {
      state.ilike.push(value);
      pattern = value;
      return builder;
    },
    order: () => builder,
    limit: () => builder,
    update: (payload: Row) => ((update = payload), builder),
    insert: async (payload: Row) => {
      state.inserts.push({ table, payload });
      return { error: null };
    },
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown) => resolve(run()),
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));

const { listSentimentOffBrands, searchSentimentBrands, setBrandSentiment } =
  await import('./staff-brand-sentiment');

const STAFF = { email: 'staff@ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };

const brand = (overrides: Row = {}): Row => ({
  id: BRAND,
  name: 'Example Brand',
  organization_id: ORG,
  sentiment_enabled: true,
  is_demo: false,
  organizations: { name: 'Example Workspace' },
  ...overrides,
});

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  state.user = STAFF;
  state.brands = [brand()];
  state.updates = [];
  state.inserts = [];
  state.ilike = [];
  state.revalidate.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('setBrandSentiment', () => {
  it('is not there for anyone but staff', async () => {
    state.user = { email: 'someone@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(setBrandSentiment(BRAND, false)).rejects.toThrow('Not found');
    expect(state.updates).toEqual([]);
  });

  it('turns a brand’s sentiment off with the admin client, and logs who did it', async () => {
    expect(await setBrandSentiment(BRAND, false)).toEqual({ ok: true });

    expect(state.updates).toEqual([{ table: 'brands', payload: { sentiment_enabled: false } }]);
    expect(state.inserts).toEqual([
      {
        table: 'staff_account_changes',
        payload: {
          organization_id: ORG,
          staff_email: 'staff@ansvisor.example',
          action: 'brand_sentiment_turned_off',
          details: {
            before: { brand_id: BRAND, brand_name: 'Example Brand', sentiment_enabled: true },
            after: { brand_id: BRAND, brand_name: 'Example Brand', sentiment_enabled: false },
          },
        },
      },
    ]);
    expect(state.revalidate).toHaveBeenCalledWith('/dashboard/admin/sentiment');
  });

  it('turns it back on, and writes nothing when it already is as asked', async () => {
    state.brands = [brand({ sentiment_enabled: false })];
    expect(await setBrandSentiment(BRAND, false)).toEqual({ ok: true });
    expect(state.updates).toEqual([]);

    expect(await setBrandSentiment(BRAND, true)).toEqual({ ok: true });
    expect(state.updates).toEqual([{ table: 'brands', payload: { sentiment_enabled: true } }]);
    expect(state.inserts[0].payload.action).toBe('brand_sentiment_turned_on');
  });

  it('refuses an id that is not one, and says when no brand has it', async () => {
    expect(await setBrandSentiment('not-an-id', false)).toEqual({ ok: false, reason: 'invalid' });
    state.brands = [];
    expect(await setBrandSentiment(BRAND, false)).toEqual({ ok: false, reason: 'not_found' });
    expect(state.updates).toEqual([]);
  });
});

describe('the brands the page lists', () => {
  it('lists the brands with sentiment off, with their workspace', async () => {
    state.brands = [brand(), brand({ id: 'b2', name: 'Off Brand', sentiment_enabled: false })];
    expect(await listSentimentOffBrands()).toEqual([
      {
        id: 'b2',
        name: 'Off Brand',
        organizationName: 'Example Workspace',
        sentimentEnabled: false,
      },
    ]);
  });

  it('searches by name in every workspace, without demo brands, its own % taken literally', async () => {
    state.brands = [brand(), brand({ id: 'demo', name: 'Example Demo', is_demo: true })];

    const found = await searchSentimentBrands('  exam ');
    expect(found.map((b) => b.id)).toEqual([BRAND]);
    expect(await searchSentimentBrands('e')).toEqual([]);
    await searchSentimentBrands('50%_off');
    expect(state.ilike).toEqual(['%exam%', '%50\\%\\_off%']);
  });
});
