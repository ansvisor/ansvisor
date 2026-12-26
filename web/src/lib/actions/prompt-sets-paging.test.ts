import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * getPromptSets reads a brand's prompts a page at a time: embedded in the
 * sets' read, PostgREST cut a set at 1000 prompts, and the table never showed
 * a large brand's newer prompts.
 */

const PAGE = 1000;
const total = 2500;
const prompts = Array.from({ length: total }, (_, i) => ({
  id: `p${String(i).padStart(5, '0')}`,
  prompt_set_id: i % 10 === 0 ? 'set-2' : 'set-1',
  text: `prompt ${i}`,
  platforms: ['chatgpt-web'],
  is_active: true,
  created_at: '2026-12-23T00:00:00Z',
}));
const ranges: [number, number][] = [];
/** What brand_prompts_columns (00716) answers. */
let columnsRead: { data: unknown; error: { code?: string; message: string } | null };

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/actions/volumes', () => ({ getPromptVolumes: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => ({ getPromptVisibilitySummaries: vi.fn() }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    rpc: async () => columnsRead,
    from: (table: string) => {
      if (table === 'prompt_sets') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [
                  { id: 'set-2', brand_id: 'b1', name: 'Second', created_at: '2026-12-02' },
                  { id: 'set-1', brand_id: 'b1', name: 'First', created_at: '2026-12-01' },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      const query = {
        select: () => query,
        in: () => query,
        order: () => query,
        range: async (from: number, to: number) => {
          ranges.push([from, to]);
          // PostgREST's max_rows: a request never returns more than a page.
          return { data: prompts.slice(from, Math.min(to + 1, from + PAGE)), error: null };
        },
      };
      return query;
    },
  })),
}));

const { getPromptSets } = await import('./prompt');

beforeEach(() => {
  ranges.length = 0;
  columnsRead = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
});

describe('getPromptSets', () => {
  it('reads every prompt at once, a value per column', async () => {
    columnsRead = {
      data: {
        id: ['p1', 'p2'],
        prompt_set_id: ['set-1', 'set-2'],
        text: ['one', 'two'],
        platforms: [['chatgpt-web'], []],
        regions: [['US'], []],
        models: [[], []],
        tags: [['a'], []],
        is_active: [true, false],
        created_at: ['2026-12-01', '2026-12-02'],
        waiting_since: [null, '2026-12-03'],
        daily_runs: [2, 1],
        tracking_frequency: ['daily', 'weekly'],
        weekly_day: [1, 3],
        target_urls: [3, 0],
        cited_urls: [1, 0],
      },
      error: null,
    };
    const [second, first] = await getPromptSets('b1');
    expect(ranges).toEqual([]);
    expect(first.prompts).toEqual([
      expect.objectContaining({
        id: 'p1',
        text: 'one',
        platforms: ['chatgpt-web'],
        tags: ['a'],
        isActive: true,
        dailyRuns: 2,
        targetUrlCount: 3,
        citedUrlCount: 1,
      }),
    ]);
    expect(second.prompts[0]).toMatchObject({
      id: 'p2',
      isActive: false,
      waitingSince: '2026-12-03',
      trackingFrequency: 'weekly',
      weeklyDay: 3,
      targetUrlCount: 0,
    });
  });

  it('fails when that read fails, rather than showing part of a brand', async () => {
    columnsRead = { data: null, error: { code: '57014', message: 'statement timeout' } };
    await expect(getPromptSets('b1')).rejects.toThrow('statement timeout');
  });

  it('reads a page at a time before 00716, every prompt past 1000 into its own set', async () => {
    const sets = await getPromptSets('b1');

    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(sets.map((s) => s.id)).toEqual(['set-2', 'set-1']);
    const [second, first] = sets;
    expect(second.prompts).toHaveLength(250);
    expect(first.prompts).toHaveLength(2250);
    expect(first.prompts.some((p) => p.id === 'p02499')).toBe(true);
  });
});
