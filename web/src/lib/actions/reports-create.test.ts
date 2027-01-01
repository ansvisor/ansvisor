// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rpc: [] as [string, Record<string, unknown>][],
  inserted: [] as Record<string, unknown>[],
  topics: [] as Record<string, unknown>[],
  notes: [] as Record<string, unknown>[],
  org: undefined as string | undefined,
}));
const reads = vi.hoisted(() => ({
  getInsightsSummary: vi.fn(),
  getShareOfVoiceData: vi.fn(),
  getCompetitorComparison: vi.fn(),
  getVisibilityRateTrend: vi.fn(),
  getSamePromptComparison: vi.fn(),
  getVisibilityRateKpi: vi.fn(),
  getTrackedPromptsKpi: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'u1' } } } }),
    },
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        limit: async () => ({ data: table === 'brand_notes' ? db.notes : [], error: null }),
        insert: (row: Record<string, unknown>) => (db.inserted.push(row), chain),
        single: async () => ({
          data: { id: 'r1', name: 'Acme', organization_id: db.org },
          error: null,
        }),
      };
      return chain;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.rpc.push([name, args]);
      if (name === 'report_topic_performance') return { data: db.topics, error: null };
      return { data: { answers: 10, mention_answers: 5 }, error: null };
    },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('./tracking', async (original) => ({ ...(await original<object>()), ...reads }));

const readBrandGoal = vi.hoisted(() => vi.fn());
vi.mock('@/lib/visibility-goal-read', () => ({ readBrandGoal }));

const trialFilesClosed = vi.hoisted(() => vi.fn());
vi.mock('@/lib/account-trial-room', async (original) => ({
  ...(await original<object>()),
  trialFilesClosed,
}));

const { createReport } = await import('./reports');

const EMPTY = {
  answers: 0,
  mention_answers: 0,
  citation_answers: 0,
  position_factor: null,
  total_mentions: 0,
  total_citations: 0,
  positive_count: 0,
  mentioning_answers: 0,
  negative_count: 0,
  sum_position: null,
  position_count: 0,
  first_place_answers: 0,
  citation_links: 0,
  visible_prompts: 0,
  competitor_mentions: 0,
  by_competitor: [],
};

beforeEach(() => {
  db.rpc = [];
  db.inserted = [];
  db.topics = [];
  db.notes = [];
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
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createReport', () => {
  it('measures its changes on the prompts both periods share', async () => {
    const totals = (mentions: number, mentionAnswers: number) => ({
      answers: 100,
      mention_answers: mentionAnswers,
      citation_answers: 0,
      position_factor: 1,
      total_mentions: mentions,
      total_citations: 0,
      positive_count: 0,
      mentioning_answers: mentionAnswers,
      negative_count: 0,
      sum_position: null,
      position_count: 0,
      first_place_answers: 0,
      citation_links: 0,
      visible_prompts: 10,
      competitor_mentions: 100,
      by_competitor: [],
    });
    reads.getSamePromptComparison.mockResolvedValue({
      samePrompts: 640,
      newPrompts: 1851,
      droppedPrompts: 0,
      rankComplete: true,
      cur: totals(110, 50),
      prev: totals(100, 50),
    });
    reads.getInsightsSummary.mockResolvedValue({
      totalMentions: 3097,
      mentionsChange: -33,
      citationsChange: -43,
      prevMentions: 4600,
      prevCitations: 0,
    });
    await createReport('b1', {
      dateFrom: '2026-12-22',
      dateTo: '2026-12-28',
      sections: ['kpis', 'trend'],
    });
    const { payload } = db.inserted[0] as { payload: Record<string, unknown> };
    expect(payload).toMatchObject({
      insights: { totalMentions: 3097, mentionsChange: 10 },
      promptComparison: { samePrompts: 640, newPrompts: 1851, visibilityChange: 0 },
    });
    // The page keeps its trend; the summary isn't written from it.
    expect(payload).toHaveProperty('visibilityTrend');
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string).snapshot;
    expect(sent).not.toHaveProperty('visibilityTrend');
    expect(sent.insights).toMatchObject({ prevMentions: null, prevCitations: 0 });
  });

  it('prints the team’s notes when picked, without telling the summary of them', async () => {
    db.notes = [{ id: 'n1', day: '2026-12-24', title: 'New site', body: '' }];
    const input = { dateFrom: '2026-12-22', dateTo: '2026-12-28' };
    await createReport('b1', { ...input, sections: ['trend', 'notes'] });
    await createReport('b1', { ...input, sections: ['trend'] });
    const [withNotes, without] = db.inserted as { payload: Record<string, unknown> }[];
    expect(withNotes.payload.notes).toEqual([{ day: '2026-12-24', title: 'New site', body: '' }]);
    expect(without.payload).not.toHaveProperty('notes');
    expect(vi.mocked(fetch).mock.calls[0][1]!.body).not.toContain('New site');
  });

  it('compares every prompt, as before, when the shared ones cannot be read', async () => {
    reads.getSamePromptComparison.mockRejectedValue(new Error('timeout'));
    reads.getInsightsSummary.mockResolvedValue({ mentionsChange: -33 });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await createReport('b1', { dateFrom: '2026-12-22', dateTo: '2026-12-28', sections: ['kpis'] });
    const { payload } = db.inserted[0] as { payload: Record<string, unknown> };
    expect(payload).toMatchObject({ insights: { mentionsChange: -33 } });
    expect(payload).not.toHaveProperty('promptComparison');
    expect(payload).not.toHaveProperty('missingSections');
  });

  it("measures a topic's change on its own shared prompts", async () => {
    const row = { visible_runs: 5, sum_visibility: 0, pos_sum: 0, pos_n: 0, runs: 10 };
    db.topics = [
      {
        ...row,
        topic_id: 't1',
        topic_name: 'Tools',
        mention_answers: 1,
        citation_answers: 0,
        prev_runs: 10,
        prev_mention_answers: 9,
        prev_citation_answers: 0,
        prev_pos_n: 0,
        prev_pos_sum: 0,
      },
    ];
    const list = { samePrompts: 5, newPrompts: 5, droppedPrompts: 0 };
    reads.getSamePromptComparison.mockImplementation(
      async (_brand: string, opts: { topicId?: string }) => {
        if (opts.topicId) throw new Error('timeout');
        return { ...list, rankComplete: true, cur: EMPTY, prev: EMPTY };
      },
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await createReport('b1', {
      dateFrom: '2026-12-22',
      dateTo: '2026-12-28',
      sections: ['topicPerformance'],
    });
    expect(reads.getSamePromptComparison).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ topicId: 't1' }),
    );
    // Its shared prompts couldn't be read: no change rather than the new prompts' -48.
    expect(db.inserted[0]).toMatchObject({
      payload: { topicPerformance: [{ name: 'Tools', change: null }] },
    });
  });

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

  it('keeps the goal as it stood on the last day, and doesn’t write the summary from it', async () => {
    const goal = { metric: 'ai_visibility', target: 50, status: 'on_track' };
    readBrandGoal.mockResolvedValue({ goal, scoreTarget: 50 });
    const period = { dateFrom: '2026-12-22', dateTo: '2026-12-28' };
    await createReport('b1', { ...period, sections: ['kpis', 'goal'] });
    expect(readBrandGoal).toHaveBeenCalledWith('b1', '2026-12-28');
    expect((db.inserted[0] as { payload: object }).payload).toMatchObject({ goal });
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string).snapshot;
    expect(sent).not.toHaveProperty('goal');

    readBrandGoal.mockResolvedValue({ goal: null, scoreTarget: null });
    await createReport('b1', { ...period, sections: ['kpis', 'goal'] });
    expect((db.inserted[1] as { payload: object }).payload).not.toHaveProperty('goal');
  });
});

it('makes no report in a trial without downloads', async () => {
  db.org = 'org-1';
  trialFilesClosed.mockResolvedValueOnce(true);
  await expect(
    createReport('b1', { dateFrom: '2026-12-01', dateTo: '2026-12-07' }),
  ).rejects.toMatchObject({ digest: 'trial_closed' });
  expect(trialFilesClosed).toHaveBeenCalledWith('org-1');
  expect(db.inserted).toEqual([]);
  db.org = undefined;
});
