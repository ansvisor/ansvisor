import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * AC-003: the Affected tab's Demand, as Tracked Prompts ranks it. The keyword
 * searches come from prompt_volumes, a server-only table, and only for the
 * prompts of the brand the caller can see. Search Console doesn't move it
 * (owner, 2026-12-14).
 */

let brandPrompts: { id: string; is_active: boolean }[];
let volumes: Record<string, number>;
/** Prompts analyzed without keywords: a prompt_volumes row, but no Demand. */
let bare: string[];
let volumeReads: string[][];

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        not: () => chain,
        in: () => chain,
        order: () => chain,
        range: () => chain,
        then: (resolve: (value: unknown) => unknown) =>
          resolve({ data: table === 'prompts' ? brandPrompts : [], error: null }),
      };
      return chain;
    },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => {
      let ids: string[] = [];
      const chain = {
        select: () => chain,
        in: (_column: string, values: string[]) => {
          ids = values;
          volumeReads.push(values);
          return chain;
        },
        then: (resolve: (value: unknown) => unknown) =>
          resolve({
            data: ids
              .filter((id) => id in volumes || bare.includes(id))
              .map((id) =>
                bare.includes(id)
                  ? { prompt_id: id, keywords: [], google_volumes: {} }
                  : {
                      prompt_id: id,
                      keywords: [`${id} keyword`],
                      google_volumes: { [`${id} keyword`]: volumes[id] },
                    },
              ),
            error: null,
          }),
      };
      return chain;
    },
  },
}));

const { getPromptDemand } = await import('./action-center');
const { readPromptDemandRanking } = await import('@/lib/action-center/prompt-demand');
const { createClient } = await import('@/lib/supabase/server');

beforeEach(() => {
  brandPrompts = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'].map((id) => ({
    id,
    is_active: true,
  }));
  volumes = { p1: 600, p2: 500, p3: 400, p4: 300, p5: 200, p6: 100 };
  bare = [];
  volumeReads = [];
});

describe('getPromptDemand', () => {
  it("ranks the brand's prompts as Tracked Prompts does, and gives the ones asked for", async () => {
    const demand = await getPromptDemand('b1', ['p1', 'p4', 'p6', 'other-brand']);

    // Fifths of the brand's prompts by their keywords' searches; analyses
    // from before 00626, so every keyword counts.
    const unsplit = { split: false, feeds: [], feedsTotal: 0, locationCode: null };
    expect(demand).toEqual({
      p1: {
        bars: 5,
        level: 'high',
        total: 600,
        keywords: [{ keyword: 'p1 keyword', searches: 600 }],
        ...unsplit,
      },
      p4: {
        bars: 3,
        level: 'medium',
        total: 300,
        keywords: [{ keyword: 'p4 keyword', searches: 300 }],
        ...unsplit,
      },
      p6: {
        bars: 1,
        level: 'low',
        total: 100,
        keywords: [{ keyword: 'p6 keyword', searches: 100 }],
        ...unsplit,
      },
    });
    // Volumes are read for the brand's prompts alone.
    expect(volumeReads.flat().sort()).toEqual(brandPrompts.map((p) => p.id).sort());
  });

  it('gives no Demand to a prompt without keywords', async () => {
    expect(await getPromptDemand('b1', ['p7'])).toEqual({});
  });

  it('reads nothing for prompts that are not the brand’s', async () => {
    expect(await getPromptDemand('b1', ['other-brand'])).toEqual({});
    expect(volumeReads).toEqual([]);
  });

  it('reads nothing for no prompts', async () => {
    await expect(getPromptDemand('b1', [])).resolves.toEqual({});
  });
});

describe('readPromptDemandRanking', () => {
  it("lists the brand's analyzed prompts by their keywords' searches in all, as the bars rank them", async () => {
    volumes = { p1: 400, p2: 600, p3: 600, p4: 0 };
    bare = ['p5'];
    const ranking = await readPromptDemandRanking(await createClient(), 'b1');
    // Most searched first, equal totals by id, keywords without searches
    // after, and an analysis without keywords last, with no Demand. p6 and
    // p7 have no analysis, so they aren't listed.
    expect(ranking.map((r) => [r.promptId, r.detail?.total ?? null])).toEqual([
      ['p2', 600],
      ['p3', 600],
      ['p1', 400],
      ['p4', 0],
      ['p5', null],
    ]);
    expect(ranking[0].detail?.level).toBe('high');
  });

  it('lists nothing for a brand without prompts', async () => {
    brandPrompts = [];
    expect(await readPromptDemandRanking(await createClient(), 'b1')).toEqual([]);
    expect(volumeReads).toEqual([]);
  });
});
