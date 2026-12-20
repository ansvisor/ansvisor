import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));

const { NO_TOPIC, needAvailability } = await import('./opportunity-availability.js');

const clusters = [
  { id: 'c1', topic_id: 't1', prompt_ids: ['p1', 'p2'] },
  { id: 'c2', topic_id: 't1', prompt_ids: ['p3'] },
  { id: 'c3', topic_id: 't1', prompt_ids: ['p4'] },
  { id: 'c4', topic_id: 't2', prompt_ids: ['p5'] },
  { id: 'c5', topic_id: null, prompt_ids: ['p6'] },
  { id: 'c6', topic_id: 't2', prompt_ids: ['p7'] },
];
const opportunities = [
  { id: 'o1', status: 'new', cluster_id: 'c1', related_cluster_ids: ['c4'] },
  { id: 'o2', status: 'dismissed', cluster_id: 'c2', related_cluster_ids: [] },
];
const promptMetrics = new Map(
  ['p1', 'p3', 'p4', 'p5', 'p6'].map((id) => [id, { cells: 10, visibility: 50 }]),
);

describe('needAvailability', () => {
  const result = needAvailability({ clusters, opportunities, promptMetrics });

  it('counts the needs with answers and no opportunity, per topic and in all', () => {
    expect(result).toMatchObject({ needs: 6, open: 2, covered: 3, noAnswers: 1, angles: 0 });
    expect(result.topics).toEqual({
      t1: { open: 1, covered: 2, noAnswers: 0, angles: 0, stages: {} },
      t2: { open: 0, covered: 1, noAnswers: 1, angles: 0, stages: {} },
      [NO_TOPIC]: { open: 1, covered: 0, noAnswers: 0, angles: 0, stages: {} },
    });
  });

  it("names the open opportunity each covered prompt's need has, merged ones too", () => {
    expect(result.promptOpportunity).toEqual({ p1: 'o1', p2: 'o1', p5: 'o1' });
  });

  it("doesn't offer a dismissed opportunity for a prompt", () => {
    expect(result.promptOpportunity.p3).toBeUndefined();
  });

  it('counts the covered needs New may write another angle on', () => {
    const now = Date.parse('2026-11-03T12:00:00Z');
    const old = new Date(now - 40 * 86_400_000).toISOString();
    const result = needAvailability({
      clusters,
      // o2 is dismissed (not "doesn't matter"); c2's brand is seen in 5% of answers.
      opportunities: opportunities.map((o) => ({ ...o, created_at: old })),
      promptMetrics: new Map([...promptMetrics, ['p3', { cells: 20, visibility: 5 }]]),
      now,
    });
    expect(result.angles).toBe(1);
    expect(result.topics.t1.angles).toBe(1);
  });

  it('rounds a need’s visibility as the generator does, so 19.96% counts no angle', () => {
    const now = Date.parse('2026-11-03T12:00:00Z');
    const old = new Date(now - 40 * 86_400_000).toISOString();
    const angles = (visibility) =>
      needAvailability({
        clusters,
        opportunities: opportunities.map((o) => ({ ...o, created_at: old })),
        promptMetrics: new Map([...promptMetrics, ['p3', { cells: 20, visibility }]]),
        now,
      }).angles;
    expect(angles(19.96)).toBe(0);
    expect(angles(19.94)).toBe(1);
  });

  it('reads an empty brand as nothing to write for', () => {
    expect(needAvailability({ clusters: [], opportunities: [], promptMetrics: new Map() })).toEqual(
      {
        needs: 0,
        open: 0,
        covered: 0,
        noAnswers: 0,
        angles: 0,
        stages: {},
        topics: {},
        promptOpportunity: {},
      },
    );
  });

  it("splits the counts by the stage of each need's question, in all and per topic", () => {
    const intents = new Map([
      // c1: two comparisons; c2 and c3: how-tos; c4: a best-of; c5: none.
      ['p1', 'comparison'],
      ['p2', 'vs-review'],
      ['p3', 'how-to'],
      ['p4', 'what-is'],
      ['p5', 'best-top'],
      ['p7', 'recommendation'],
    ]);
    const staged = needAvailability({ clusters, opportunities, promptMetrics, intents });
    expect(staged.stages).toEqual({
      compare: { open: 0, covered: 1, noAnswers: 0, angles: 0 },
      learn: { open: 1, covered: 1, noAnswers: 0, angles: 0 },
      choose: { open: 0, covered: 1, noAnswers: 1, angles: 0 },
    });
    expect(staged.topics.t1.stages.learn).toEqual({ open: 1, covered: 1, noAnswers: 0, angles: 0 });
    // A need at no stage counts in all, never in a stage.
    expect(staged.topics[NO_TOPIC]).toMatchObject({ open: 1, stages: {} });
    expect(staged.open).toBe(2);
  });
});
