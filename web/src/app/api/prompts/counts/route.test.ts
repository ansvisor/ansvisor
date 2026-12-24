import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * GET /api/prompts/counts: the counts beside the Prompts page's Suggestions
 * and Topics tabs, read as the Suggestions and Topics tabs list them, and only
 * for a brand the caller can see.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';

type Result = { data?: unknown; count?: number | null; error: { message: string } | null };

let user: { id: string } | null;
let results: Record<string, Result>;
// Each table's query: the filters it was given, in order.
let calls: Record<string, [string, ...unknown[]][]>;

/** A query builder that records its filters and answers with its table's result. */
function query(table: string) {
  calls[table] = [];
  const builder = {
    select: (...args: unknown[]) => (calls[table].push(['select', ...args]), builder),
    eq: (...args: unknown[]) => (calls[table].push(['eq', ...args]), builder),
    or: (...args: unknown[]) => (calls[table].push(['or', ...args]), builder),
    maybeSingle: async () => results[table],
    then: (resolve: (value: Result) => unknown) => resolve(results[table]),
  };
  return builder;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: query,
  }),
}));

const { GET } = await import('./route');

const get = (q: string) => GET(new Request(`http://localhost/api/prompts/counts${q}`));

beforeEach(() => {
  vi.clearAllMocks();
  user = { id: 'u1' };
  calls = {};
  results = {
    brands: { data: { id: BRAND }, error: null },
    prompt_suggestions: { count: 15, error: null },
    topics: { count: 17, error: null },
  };
});

describe('GET /api/prompts/counts', () => {
  it("returns the brand's open suggestions and active topics", async () => {
    const res = await get(`?brandId=${BRAND}`);

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ suggestions: 15, topics: 17 });
    expect(calls.topics).toEqual([
      ['select', 'id', { count: 'exact', head: true }],
      ['eq', 'brand_id', BRAND],
      ['eq', 'is_active', true],
    ]);
  });

  it('counts new suggestions, less a Business Hub one past its 30 days', async () => {
    await get(`?brandId=${BRAND}`);

    const [select, brand, status, or] = calls.prompt_suggestions;
    expect(select).toEqual(['select', 'id', { count: 'exact', head: true }]);
    expect(brand).toEqual(['eq', 'brand_id', BRAND]);
    expect(status).toEqual(['eq', 'status', 'new']);
    expect(or[1]).toMatch(/^source\.neq\.business_hub,expires_at\.gt\."\d{4}-\d{2}-\d{2}T[^"]+Z"$/);
  });

  it('reads 0 for a count the database leaves out', async () => {
    results.prompt_suggestions = { count: null, error: null };
    expect(await (await get(`?brandId=${BRAND}`)).json()).toEqual({ suggestions: 0, topics: 17 });
  });

  it('rejects a missing or malformed brand id', async () => {
    expect((await get('')).status).toBe(400);
    expect((await get('?brandId=nope')).status).toBe(400);
  });

  it('refuses a signed-out caller', async () => {
    user = null;
    expect((await get(`?brandId=${BRAND}`)).status).toBe(401);
  });

  it("answers 404 for a brand the caller can't see", async () => {
    results.brands = { data: null, error: null };
    expect((await get(`?brandId=${BRAND}`)).status).toBe(404);
  });

  it('answers 500 when a read fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    results.topics = { count: null, error: { message: 'boom' } };
    expect((await get(`?brandId=${BRAND}`)).status).toBe(500);
    error.mockRestore();
  });
});
