// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rpc: [] as [string, Record<string, unknown>][],
  inserted: [] as Record<string, unknown>[],
}));
const reads = vi.hoisted(() => ({
  getInsightsSummary: vi.fn(),
  getShareOfVoiceData: vi.fn(),
  getCompetitorComparison: vi.fn(),
  getVisibilityRateTrend: vi.fn(),
  getVisibilityRateKpi: vi.fn(),
  getTrackedPromptsKpi: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'u1' } } } }),
    },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        insert: (row: Record<string, unknown>) => (db.inserted.push(row), chain),
        single: async () => ({ data: { id: 'r1', name: 'Acme' }, error: null }),
      };
      return chain;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.rpc.push([name, args]);
      return { data: { answers: 10, mention_answers: 5 }, error: null };
    },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('./tracking', async (original) => ({ ...(await original<object>()), ...reads }));

const { createReport } = await import('./reports');

beforeEach(() => {
  db.rpc = [];
  db.inserted = [];
  for (const read of Object.values(reads)) read.mockReset().mockResolvedValue(null);
  reads.getVisibilityRateKpi.mockResolvedValue({ visiblePrompts: 3 });
  reads.getTrackedPromptsKpi.mockResolvedValue({ activeInPeriod: 6 });
  reads.getVisibilityRateTrend.mockResolvedValue({
    entities: [{ key: 'you', isOwnBrand: true }],
    points: [{ date: '2026-12-28', values: { you: 22.6 } }],
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ success: true, summary: 'Steady.' })),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('createReport', () => {
  it('reads its figures by whole days, from the daily rollups', async () => {
    await createReport('b1', {
      // Up to now, as a report asked for inside a day.
      dateFrom: '2026-12-22T00:59:00.000Z',
      dateTo: '2026-12-28T00:59:00.000Z',
      template: 'weekly_visibility',
      sections: ['kpis', 'trend', 'shareOfVoice', 'competitors'],
    });
    const days = { dayFrom: '2026-12-22', dayTo: '2026-12-28' };
    for (const read of Object.values(reads)) {
      expect(read).toHaveBeenCalledWith('b1', expect.objectContaining({ days }));
    }
    expect(db.rpc).toEqual([
      [
        'ai_visibility_aggregates_daily',
        { p_brand_id: 'b1', p_day_from: '2026-12-22', p_day_to: '2026-12-28' },
      ],
    ]);
    // Saved with the days it covers, and with its trend.
    expect(db.inserted).toHaveLength(1);
    expect(db.inserted[0]).toMatchObject({
      date_from: '2026-12-22T00:00:00.000Z',
      date_to: '2026-12-28T23:59:59.999Z',
      payload: { visibilityTrend: [{ date: '2026-12-28', score: 22.6, competitors: null }] },
    });
    expect(db.inserted[0].payload).not.toHaveProperty('missingSections');
  });
});
