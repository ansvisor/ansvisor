import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * AC-003: the Affected tab's Demand, as Tracked Prompts ranks it. The keyword
 * searches come from prompt_volumes, a server-only table, and only for the
 * prompts of the brand the caller can see. Search Console doesn't move it
 * (owner, 2026-12-14).
 */

let brandPrompts: { id: string; is_active: boolean }[];
let volumes: Record<string, number>;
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
              .filter((id) => id in volumes)
              .map((id) => ({
                prompt_id: id,
                keywords: [`${id} keyword`],
                google_volumes: { [`${id} keyword`]: volumes[id] },
              })),
            error: null,
          }),
      };
      return chain;
    },
  },
}));

const { getPromptDemand } = await import('./action-center');

beforeEach(() => {
  brandPrompts = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'].map((id) => ({
    id,
    is_active: true,
  }));
  volumes = { p1: 600, p2: 500, p3: 400, p4: 300, p5: 200, p6: 100 };
  volumeReads = [];
});

describe('getPromptDemand', () => {
  it("ranks the brand's prompts as Tracked Prompts does, and gives the ones asked for", async () => {
    const demand = await getPromptDemand('b1', ['p1', 'p4', 'p6', 'other-brand']);

    // Fifths of the brand's prompts by their keywords' searches.
    expect(demand).toEqual({
      p1: {
        bars: 5,
        level: 'high',
        total: 600,
        keywords: [{ keyword: 'p1 keyword', searches: 600 }],
      },
      p4: {
        bars: 3,
        level: 'medium',
        total: 300,
        keywords: [{ keyword: 'p4 keyword', searches: 300 }],
      },
      p6: {
        bars: 1,
        level: 'low',
        total: 100,
        keywords: [{ keyword: 'p6 keyword', searches: 100 }],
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
