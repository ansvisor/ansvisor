import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Topics suggestions as the web reads them (topic plan item 4,
 * 2026-12-11): each source with its evidence in its own shape only, the
 * measured ones first however the rows come back.
 */

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
  })),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api' }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { getTopicSuggestions, refreshTopicSuggestions } = await import('./topic-suggestions');

const fetchMock = vi.fn();
const row = (id: string, source: string, source_data: unknown = null) => ({
  id,
  brand_id: 'b1',
  name: id,
  reason: null,
  source,
  source_data,
  status: 'new',
  generated_at: '2026-12-11T00:00:00Z',
});
const answer = (rows: unknown[]) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ suggestions: rows })));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getTopicSuggestions', () => {
  it('gives each source its evidence, the measured ones first', async () => {
    answer([
      row('idea', 'llm'),
      row('page', 'ga', { page: '/guides/latte-art', title: 'Latte art', sessions: 320 }),
      row('search', 'gsc', { query: 'cold brew ratio', impressions: 1240 }),
      row('tents', 'catalog', { category: 'Tents', categoryId: 'c1', products: 9, inStock: 7 }),
    ]);

    const read = await getTopicSuggestions('b1');
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.suggestions.map((s) => [s.id, s.source, s.sourceData])).toEqual([
      ['tents', 'catalog', { category: 'Tents', categoryId: 'c1', products: 9, inStock: 7 }],
      ['search', 'gsc', { query: 'cold brew ratio', impressions: 1240 }],
      ['page', 'ga', { page: '/guides/latte-art', title: 'Latte art', sessions: 320 }],
      ['idea', 'llm', null],
    ]);
  });

  it('keeps no evidence in another shape, and reads an unknown source as an idea', async () => {
    answer([
      row('search', 'gsc', { query: 'cold brew ratio', impressions: '1240' }),
      row('page', 'ga', { page: '/guides', sessions: 12, title: 7 }),
      row('old', 'gsc'),
      row('later', 'something-new', { query: 'x', impressions: 1 }),
    ]);

    const read = await getTopicSuggestions('b1');
    if (!read.ok) throw new Error('not read');
    expect(read.suggestions.map((s) => [s.id, s.source, s.sourceData])).toEqual([
      ['search', 'gsc', null],
      ['old', 'gsc', null],
      ['page', 'ga', { page: '/guides', sessions: 12 }],
      ['later', 'llm', null],
    ]);
  });
});

describe('refreshTopicSuggestions', () => {
  it('reads the new batch the same way', async () => {
    answer([row('idea', 'llm'), row('search', 'gsc', { query: 'cold brew', impressions: 90 })]);

    const fresh = await refreshTopicSuggestions('b1');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api/api/topics/suggestions/b1/refresh',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(fresh.map((s) => s.source)).toEqual(['gsc', 'llm']);
  });
});
