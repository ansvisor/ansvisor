import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpAuthContext } from '@/lib/mcp-auth';

/**
 * get_prompt_volumes: each prompt's Demand level as Tracked Prompts shows it,
 * never an estimated AI search count (owner, 2026-12-14); and its real demand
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
    in: async (_column: string, ids: string[]) =>
      demandFails
        ? { data: null, error: { message: 'statement timeout' } }
        : { data: demandRows.filter((r) => ids.includes(r.prompt_id as string)), error: null },
    order: () => chain,
    limit: async () => ({ data: rows, error: null }),
    range: async () => ({ data: rows, count: rows.length, error: null }),
    maybeSingle: async () => ({ data: table === 'brands' ? { id: 'b1' } : null, error: null }),
  };
  return chain;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: (table: string) => builder(table) },
}));

/** The levels as Tracked Prompts works them out (its own tests cover how). */
const readPromptDemandLevels = vi.fn();
vi.mock('@/lib/action-center/prompt-demand', () => ({
  readPromptDemandLevels: (...args: unknown[]) => readPromptDemandLevels(...args),
}));

const { getPromptVolumesFor } = await import('./data');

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
    readPromptDemandLevels.mockReset();
    readPromptDemandLevels.mockResolvedValue(new Map([['p1', 'high']]));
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
        demand: 'high',
        competition_index: 40,
        competition: 'MEDIUM',
        fetched_at: expect.any(String),
        measured_demand: null,
      },
      // Without data for a level yet.
      expect.objectContaining({ prompt_id: 'p2', demand: null }),
    ]);
    expect(readPromptDemandLevels).toHaveBeenCalledWith(expect.anything(), 'b1', ['p1', 'p2']);
    const text = JSON.stringify(volumes);
    for (const field of ['est_ai_volume', 'google_volume', 'volume_confidence', 'multiplier']) {
      expect(text).not.toContain(field);
    }
  });

  it('still answers when the levels read fails', async () => {
    rows = [row({})];
    readPromptDemandLevels.mockRejectedValue(new Error('statement timeout'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const [volume] = (await getPromptVolumesFor(auth, { brandId: 'b1' }))!;
    expect(volume).toMatchObject({ prompt_id: 'p1', demand: null, competition: 'MEDIUM' });
    error.mockRestore();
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
