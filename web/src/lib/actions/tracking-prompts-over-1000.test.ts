import { describe, expect, it, vi } from 'vitest';

/**
 * getBrandPrompts for a brand with more than 1,000 active prompts.
 *
 * It read them in one PostgREST select, which answers at most 1,000 rows, so
 * the prompt picker and Run All's confirm only ever saw the first 1,000 of a
 * brand that tracks more. The fake client here answers like PostgREST: 1,000
 * rows a request, the rest only when the caller pages with `range`.
 */

const MAX_ROWS = 1000;
const PROMPT_COUNT = 1500;

const prompts = Array.from({ length: PROMPT_COUNT }, (_, i) => ({
  id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
  text: `prompt ${i}`,
  category: 'branded',
  platforms: ['chatgpt'],
  models: null,
  regions: null,
  prompt_set_id: 'set-1',
  is_active: true,
  // A bulk import gives every row one created_at: the tiebreak is what keeps
  // a page from repeating or skipping rows.
  created_at: '2026-12-16T00:00:00.000Z',
}));

/** The ranges the read asked for, in order. */
const ranges: { from: number; to: number }[] = [];

function builder(table: string) {
  const filters: Record<string, unknown> = {};
  let range: { from: number; to: number } | null = null;
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      filters[column] = value;
      return chain;
    },
    in: (column: string, values: unknown[]) => {
      filters[column] = values;
      return chain;
    },
    order: () => chain,
    range: (from: number, to: number) => {
      if (table === 'prompts') ranges.push({ from, to });
      range = { from, to };
      return chain;
    },
    then: (resolve: (value: unknown) => unknown) => {
      if (table === 'prompt_sets') return resolve({ data: [{ id: 'set-1' }], error: null });
      if (table !== 'prompts') return resolve({ data: [], error: null });
      const setIds = (filters.prompt_set_id as string[] | undefined) ?? [];
      const rows = prompts.filter((p) => setIds.includes(p.prompt_set_id));
      // PostgREST answers max_rows a request: `range` says which, else the first.
      const from = range ? range.from : 0;
      const to = Math.min(range ? range.to : MAX_ROWS - 1, from + MAX_ROWS - 1);
      return resolve({ data: rows.slice(from, to + 1), error: null });
    },
  };
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => builder(table),
    rpc: async () => ({ data: null, error: null }),
    auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
  }),
}));

vi.mock('@/lib/actions/topic', () => ({
  getTopicById: vi.fn(async () => null),
}));

describe('getBrandPrompts for a brand with more than 1,000 active prompts', () => {
  it('returns every prompt, reading past the first 1,000', async () => {
    const { getBrandPrompts } = await import('./tracking');

    const rows = await getBrandPrompts('b1');

    expect(rows).toHaveLength(PROMPT_COUNT);
    expect(rows[PROMPT_COUNT - 1].id).toBe(prompts[PROMPT_COUNT - 1].id);
    expect(ranges.length).toBeGreaterThan(1);
    expect(ranges[0]).toEqual({ from: 0, to: MAX_ROWS - 1 });
  });
});
