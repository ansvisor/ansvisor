import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpAuthContext } from '@/lib/mcp-auth';

/**
 * get_prompt_volumes: each prompt's Demand level as Tracked Prompts shows it,
 * never an estimated AI search count (owner, 2026-12-14), most searched
 * first in the order the Demand bars rank them; and its real demand
 * (PROMPT-014), where it was read.
 */

let rows: Record<string, unknown>[] = [];
/** prompt_demand's rows (00370). */
let demandRows: Record<string, unknown>[] = [];
let demandFails = false;

function builder(table: string) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: async (_column: string, ids: string[]) => {
      if (table === 'prompt_volumes') {
        return { data: rows.filter((r) => ids.includes(r.prompt_id as string)), error: null };
      }
      return demandFails
        ? { data: null, error: { message: 'statement timeout' } }
        : { data: demandRows.filter((r) => ids.includes(r.prompt_id as string)), error: null };
    },
    maybeSingle: async () => ({ data: table === 'brands' ? { id: 'b1' } : null, error: null }),
  };
  return chain;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: (table: string) => builder(table) },
}));

/** The order and levels as Tracked Prompts works them out (its own tests cover how). */
const readPromptDemandRanking = vi.fn();
vi.mock('@/lib/action-center/prompt-demand', () => ({
  readPromptDemandRanking: (...args: unknown[]) => readPromptDemandRanking(...args),
}));

const ranked = (
  promptId: string,
  level: 'high' | 'medium' | 'low' | null,
  total = 0,
  own: string[] | null = null,
) => ({
  promptId,
  detail: level
    ? {
        bars: 3,
        level,
        total,
        keywords: (own ?? []).map((keyword) => ({ keyword, searches: 100 })),
        split: own !== null,
        feeds: [],
        feedsTotal: 0,
        locationCode: 2840,
      }
    : null,
});

const { getPromptVolumesFor, promptVolumesPageFor } = await import('./data');

const auth: McpAuthContext = {
  userId: 'user-1',
  email: null,
  organizationId: 'org-1',
  apiKeyId: 'key-1',
  brandAccess: 'all',
  role: 'admin',
};

const row = (over: Record<string, unknown>) => ({
  prompt_id: 'p1',
  intent: 'commercial',
  keywords: ['a', 'b', 'c'],
  google_volumes: { a: 1000, b: 1200, c: 1500 },
  total_google_volume: 1200,
  est_ai_volume: 540,
  ai_volume_multiplier: 0.45,
  competition_index: 40,
  competition: 'MEDIUM',
  fetched_at: new Date().toISOString(),
  prompts: { text: 'Best espresso grinder?' },
  ...over,
});

describe('getPromptVolumesFor', () => {
  beforeEach(() => {
    demandRows = [];
    demandFails = false;
    readPromptDemandRanking.mockReset();
    readPromptDemandRanking.mockResolvedValue([ranked('p1', 'high', 3700), ranked('p2', null)]);
  });

  it('gives each prompt its Demand level, for the brand, and no AI search counts', async () => {
    rows = [row({}), row({ prompt_id: 'p2' })];
    const volumes = (await getPromptVolumesFor(auth, { brandId: 'b1' }))!;
    expect(volumes).toEqual([
      {
        prompt_id: 'p1',
        prompt_text: 'Best espresso grinder?',
        intent: 'commercial',
        keywords: ['a', 'b', 'c'],
        prompt_keywords: null,
        demand: 'high',
        competition_index: 40,
        competition: 'MEDIUM',
        fetched_at: expect.any(String),
        measured_demand: null,
      },
      // Without data for a level yet.
      expect.objectContaining({ prompt_id: 'p2', demand: null }),
    ]);
    expect(readPromptDemandRanking).toHaveBeenCalledWith(expect.anything(), 'b1');
    const text = JSON.stringify(volumes);
    for (const field of ['est_ai_volume', 'google_volume', 'volume_confidence', 'multiplier']) {
      expect(text).not.toContain(field);
    }
  });

  // 00626: the keywords its level counts, once the brand's prompts have them.
  it("names the prompt's own keywords its level counts", async () => {
    rows = [row({})];
    readPromptDemandRanking.mockResolvedValue([ranked('p1', 'medium', 900, ['a', 'b'])]);
    const [volume] = (await getPromptVolumesFor(auth, { brandId: 'b1' }))!;
    expect(volume).toMatchObject({ keywords: ['a', 'b', 'c'], prompt_keywords: ['a', 'b'] });
  });

  it('lists the most searched first, as the Demand bars rank them, a page at a time', async () => {
    // p3's estimate is the highest, but p2's keywords are searched the most
    // in all: the order follows the total, so it agrees with the levels.
    rows = [
      row({ prompt_id: 'p1' }),
      row({ prompt_id: 'p2', est_ai_volume: 300 }),
      row({ prompt_id: 'p3', est_ai_volume: 900 }),
      row({ prompt_id: 'p4' }),
    ];
    readPromptDemandRanking.mockResolvedValue([
      ranked('p2', 'high', 9000),
      ranked('p3', 'medium', 4000),
      ranked('p1', 'low', 500),
      ranked('p4', null),
    ]);
    const first = (await promptVolumesPageFor(auth, { brandId: 'b1', limit: 2 }))!;
    expect(first.total).toBe(4);
    expect(first.rows.map((r) => [r.prompt_id, r.demand])).toEqual([
      ['p2', 'high'],
      ['p3', 'medium'],
    ]);
    const next = (await promptVolumesPageFor(auth, { brandId: 'b1', limit: 2, offset: 2 }))!;
    expect(next.rows.map((r) => [r.prompt_id, r.demand])).toEqual([
      ['p1', 'low'],
      ['p4', null],
    ]);
    const past = (await promptVolumesPageFor(auth, { brandId: 'b1', offset: 10 }))!;
    expect(past).toEqual({ rows: [], total: 4 });
  });

  it('fails when the ranking read fails, like any other read', async () => {
    rows = [row({})];
    readPromptDemandRanking.mockRejectedValue(new Error('statement timeout'));
    await expect(getPromptVolumesFor(auth, { brandId: 'b1' })).rejects.toThrow('statement timeout');
  });

  it("adds each prompt's real demand where it was read, null where it wasn't", async () => {
    rows = [row({}), row({ prompt_id: 'p2' })];
    demandRows = [
      {
        prompt_id: 'p1',
        level: 'high',
        signals: 2,
        keyword: 'espresso grinder',
        gsc: {
          impressions: 1800,
          clicks: 40,
          queries: 3,
          top: { query: 'best espresso grinder', impressions: 1200, clicks: 30 },
          at: '2026-10-27T02:00:00Z',
        },
        trends: { points: [10, 20], trend: 'rising', change: 35, at: '2026-10-25T02:00:00Z' },
        paa: null,
        youtube: null,
        updated_at: '2026-10-27T02:00:00Z',
      },
    ];
    const volumes = (await getPromptVolumesFor(auth, { brandId: 'b1' }))!;
    expect(volumes[0].measured_demand).toEqual({
      level: 'high',
      signals_read: 2,
      read_at: '2026-10-27T02:00:00Z',
      search_console: {
        impressions: 1800,
        clicks: 40,
        queries: 3,
        top_query: 'best espresso grinder',
      },
      google_trends: { trend: 'rising', change_percent: 35 },
      people_also_ask: null,
      youtube: null,
    });
    expect(volumes[1].measured_demand).toBeNull();
  });

  it('still answers the levels when the measured demand read fails', async () => {
    rows = [row({})];
    demandFails = true;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const [volume] = (await getPromptVolumesFor(auth, { brandId: 'b1' }))!;
    expect(volume.demand).toBe('high');
    expect(volume.measured_demand).toBeNull();
    error.mockRestore();
  });
});
