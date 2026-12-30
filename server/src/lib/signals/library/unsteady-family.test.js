import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The unsteady family raises topic_unsteady from unsteady_prompts (00803). */

let answers;
vi.mock('../../../config/supabase.js', () => {
  const rows = {
    topics: [
      { id: 't1', name: 'Subscriptions' },
      { id: 't2', name: 'Grinders' },
    ],
    prompt_sets: [{ id: 's1' }],
    prompts: ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => ({ id, text: `Prompt ${id}` })),
  };
  const query = (table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      order: () => chain,
      range: async () => ({ data: rows[table] ?? [], error: null }),
    };
    return chain;
  };
  return {
    supabaseAdmin: {
      from: query,
      rpc: async (name) => ({ data: answers[name] ?? null, error: null }),
    },
  };
});

const { unsteadyTopics } = await import('./detect.js');
const { resolve } = await import('../../../config/action-engine.js');
const t = resolve().library;

const cell = (prompt_id, platform = 'gemini', over = {}) => ({
  prompt_id,
  platform,
  answers: 30,
  named: 15,
  answers_7: 10,
  named_7: 4,
  ...over,
});
// Seen on every prompt this week and last: no topic kind of its own.
const stat = (prompt_id, topic_id, over = {}) => ({
  prompt_id,
  topic_id,
  cur_days: 7,
  prev_days: 7,
  cur_answers: 7,
  cur_mention_days: 3,
  prev_mention_days: 3,
  cur_citation_days: 0,
  prev_citation_days: 0,
  volume: 0,
  has_target_url: false,
  ...over,
});
const names = new Map([
  ['t1', 'Subscriptions'],
  ['t2', 'Grinders'],
]);
const texts = new Map(['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => [id, `Prompt ${id}`]));
const run = (cells, stats) => unsteadyTopics({ cells, stats, names, texts, t });

beforeEach(() => {
  answers = {};
});

describe('the unsteady family', () => {
  it('raises one signal per topic, with its prompts and both shares', () => {
    const found = run(
      [cell('p1'), cell('p1', 'chatgpt', { named_7: 0 }), cell('p2'), cell('p3')],
      [
        stat('p1', 't1', { volume: 10, prev_citation_days: 1 }),
        stat('p2', 't1', { volume: 90 }),
        stat('p3', 't1'),
        stat('p4', 't1'),
      ],
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      kind: 'topic_unsteady',
      dedupKey: 'topic_unsteady:t1',
      previousValue: 50,
      currentValue: 30,
      changeValue: null,
      payload: {
        entity: 'prompts',
        topicId: 't1',
        topicName: 'Subscriptions',
        prompts: 3,
        platforms: ['gemini', 'chatgpt'],
      },
    });
    // Google searches first; p1 has been cited, so a page exists for it.
    expect(found[0].payload.targets.map((x) => [x.id, x.mapped])).toEqual([
      ['p2', false],
      ['p1', true],
      ['p3', false],
    ]);
  });

  it('needs a few prompts of one topic, and leaves out those with none', () => {
    const stats = [stat('p1', 't1'), stat('p2', 't1'), stat('p3', 't2'), stat('p4', null)];
    expect(run([cell('p1'), cell('p2'), cell('p3'), cell('p4')], stats)).toEqual([]);
  });

  it('leaves a topic to its own signal when it already has one', () => {
    const missing = { cur_mention_days: 0, prev_mention_days: 0 };
    const stats = [
      stat('p1', 't1'),
      stat('p2', 't1'),
      stat('p3', 't1'),
      stat('p4', 't1', missing),
      stat('p5', 't1', missing),
    ];
    // Seen on 3 of 5 prompts: 60% is no gap…
    expect(run([cell('p1'), cell('p2'), cell('p3')], stats)).toHaveLength(1);
    // …and 3 of 6 is.
    stats.push(stat('p6', 't1', missing));
    expect(run([cell('p1'), cell('p2'), cell('p3')], stats)).toEqual([]);
  });

  it('raises nothing when the read has none', () => {
    expect(run(null, [stat('p1', 't1')])).toEqual([]);
  });
});
