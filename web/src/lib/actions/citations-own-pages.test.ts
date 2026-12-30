import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
let run: { started_at: string; completed_at: string } | null = null;

vi.mock('@/lib/supabase/server', () => {
  const runs = {
    select: () => runs,
    eq: () => runs,
    not: () => runs,
    order: () => runs,
    limit: async () => ({ data: run ? [run] : [] }),
  };
  return { createClient: async () => ({ rpc, from: () => runs }) };
});

const { getOwnCitedPages } = await import('./citations');

const BRAND = 'b1';
const empty = { answers: 0, pageCount: 0, pages: [], pairCount: 0, promptCount: 0, pairs: [] };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-30T10:00:00Z'));
  rpc.mockReset().mockResolvedValue({ data: empty, error: null });
  run = null;
});
afterEach(() => vi.useRealTimers());

describe("Citations' Your pages read", () => {
  it('covers whole UTC days, as the other cards, under the filters', async () => {
    await getOwnCitedPages(BRAND, {
      datePreset: '30d',
      platforms: ['gpt-5,gpt-5-mini'],
      regions: ['us'],
      topicIds: ['t1'],
    });
    expect(rpc).toHaveBeenCalledWith('own_cited_pages', {
      p_brand_id: BRAND,
      p_from: '2026-12-01T00:00:00.000Z',
      p_until: '2026-12-31T00:00:00.000Z',
      p_models: ['gpt-5', 'gpt-5-mini'],
      p_regions: ['us'],
      p_topic_ids: ['t1'],
      p_prompt_ids: undefined,
    });
  });

  it("reads the latest run's days for 24h, and no bounds for all time", async () => {
    run = { started_at: '2026-12-28T23:50:00Z', completed_at: '2026-12-29T00:20:00Z' };
    await getOwnCitedPages(BRAND, { datePreset: '24h' });
    expect(rpc.mock.lastCall![1]).toMatchObject({
      p_from: '2026-12-28T00:00:00.000Z',
      p_until: '2026-12-30T00:00:00.000Z',
    });
    await getOwnCitedPages(BRAND, { datePreset: 'all' });
    expect(rpc.mock.lastCall![1]).toMatchObject({ p_from: undefined, p_until: undefined });
  });

  it('passes a single prompt on', async () => {
    await getOwnCitedPages(BRAND, { datePreset: '7d', promptIds: ['p1'] });
    expect(rpc.mock.lastCall![1]).toMatchObject({
      p_from: '2026-12-23T10:00:00.000Z',
      p_prompt_ids: ['p1'],
    });
  });

  it('is null before the function is there, and throws any other error', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'none' } });
    expect(await getOwnCitedPages(BRAND, { datePreset: '7d' })).toBeNull();
    rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } });
    await expect(getOwnCitedPages(BRAND, { datePreset: '7d' })).rejects.toThrow('timeout');
  });
});
