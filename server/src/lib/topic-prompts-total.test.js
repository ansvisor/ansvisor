import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * "By topic" on Prompt Suggestions, asked as one total: how it is shared
 * among the topics, the model calls that makes, and what comes back.
 */

const generateObject = vi.hoisted(() => vi.fn());
vi.mock('ai', () => ({ generateObject, NoObjectGeneratedError: class extends Error {} }));
const db = vi.hoisted(() => ({ topics: [], prompts: [] }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const builder = new Proxy(
        {},
        {
          get: (_target, method) =>
            method === 'then'
              ? (resolve) => resolve({ data: db[table], error: null })
              : () => builder,
        },
      );
      return builder;
    },
  },
}));
vi.mock('./ai-provider.js', () => ({ resolveModel: () => 'model' }));
vi.mock('./retry.js', () => ({ withRetry: (fn) => fn() }));

const { planCalls, shareTotal, topicTotalMax, totalCallSystem, writeTopicTotal } =
  await import('./topic-prompts-total.js');

const ids = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Topic ${i}` }));
const sum = (list) => list.reduce((a, b) => a + b, 0);

describe('topicTotalMax', () => {
  it('writes 50 at a time in a trial and on Starter, 100 on Growth, 250 on a large plan', () => {
    expect(topicTotalMax({ trial: true, limits: { maxPrompts: 250 } })).toBe(50);
    expect(topicTotalMax({ noCardTrial: true, limits: { maxPrompts: 250 } })).toBe(50);
    expect(topicTotalMax({ limits: { maxPrompts: 50 } })).toBe(50);
    expect(topicTotalMax({ limits: { maxPrompts: 250 } })).toBe(100);
    expect(topicTotalMax({ limits: { maxPrompts: -1 } })).toBe(250);
  });
});

describe('shareTotal', () => {
  it('shares evenly, the odd ones to the first topics', () => {
    expect(shareTotal(ids(3), 25).map((s) => s.count)).toEqual([9, 8, 8]);
    expect(shareTotal(ids(2), 50).map((s) => s.count)).toEqual([25, 25]);
  });

  it('gives one each to the first topics when there are more than prompts', () => {
    const shares = shareTotal(ids(40), 25);
    expect(shares).toHaveLength(25);
    expect(shares.every((s) => s.count === 1)).toBe(true);
  });
});

describe('planCalls', () => {
  it.each([
    [1, 250],
    [3, 25],
    [3, 100],
    [22, 250],
    [40, 25],
  ])('%i topics, %i prompts: every prompt asked once, in small calls', (topics, total) => {
    const calls = planCalls(shareTotal(ids(topics), total), 'balanced');
    expect(sum(calls.map((c) => c.count * c.topics.length))).toBe(total);
    for (const call of calls) {
      expect(call.count).toBeLessThanOrEqual(25);
      expect(call.count * call.topics.length).toBeLessThanOrEqual(50);
      expect(sum(Object.values(call.split))).toBe(call.count);
    }
    // The whole list stays balanced, even with one prompt a topic.
    const stages = ['learn', 'compare', 'choose'].map((s) =>
      sum(calls.map((c) => c.split[s] * c.topics.length)),
    );
    expect(Math.max(...stages) - Math.min(...stages)).toBeLessThanOrEqual(1);
  });

  it('has no split for one stage', () => {
    expect(planCalls(shareTotal(ids(2), 25), 'learn').every((c) => c.split === undefined)).toBe(
      true,
    );
  });
});

describe('totalCallSystem', () => {
  const brand = { name: 'Acme', language: 'en', site_type: 'saas' };
  const call = { count: 9, split: { learn: 3, compare: 3, choose: 3 }, part: 0, parts: 1 };
  const system = (over = {}) =>
    totalCallSystem({ brand, langName: 'English', stage: 'balanced', call, tracked: '', ...over });

  it('asks for the call’s number and stages, without years or the brand’s name', () => {
    expect(system()).toContain('Generate exactly 9 search prompts per topic');
    expect(system()).toContain('first 3 for LEARN, then 3 for COMPARE, then 3 for CHOOSE.');
    expect(system()).toContain('NO YEARS');
    expect(system()).toContain('Do NOT use the brand name "Acme"');
  });

  it('asks a store’s buying questions, but none at Learn', () => {
    const store = { ...brand, site_type: 'ecommerce' };
    expect(system({ brand: store })).toMatch(/buying|before buying/i);
    const small = { ...call, count: 2, split: { learn: 0, compare: 1, choose: 1 } };
    expect(system({ brand: store, call: small })).toContain('This brand is an online store');
    expect(system({ brand: store, stage: 'learn' })).not.toContain('online store');
  });
});

describe('writeTopicTotal', () => {
  const brand = { id: 'b1', name: 'Acme', language: 'en', site_type: 'saas' };
  const ask = (over = {}) =>
    writeTopicTotal({
      brand,
      orgId: 'o1',
      topicIds: ['t1', 't2'],
      total: 25,
      stage: 'learn',
      log: { warn: vi.fn() },
      ...over,
    });
  /** The model's answer: as many as asked, for each topic named. */
  const answer = async ({ system, prompt }) => {
    const count = Number(system.match(/Generate exactly (\d+)/)[1]);
    const names = [...prompt.matchAll(/^\d+\. (.+)$/gm)].map((m) => m[1]);
    return {
      object: {
        topicPrompts: names.map((topic) => ({
          topic: topic.toUpperCase(),
          prompts: Array.from({ length: count }, (_, i) => `${topic} question number${i}`),
        })),
      },
    };
  };

  beforeEach(() => {
    generateObject.mockReset().mockImplementation(answer);
    db.topics = [
      { id: 't1', name: 'Coffee' },
      { id: 't2', name: 'Tea' },
    ];
    db.prompts = [
      { text: 'where are good beans', topic_id: 't1' },
      { text: 'Tea question number0', topic_id: 't1' },
    ];
  });

  it('writes the total under each topic, more to the one tracking fewer, with no repeat', async () => {
    const groups = await ask();
    expect(groups.map((g) => [g.topicId, g.topic, g.prompts.length])).toEqual([
      ['t1', 'Coffee', 12],
      // 13, less the one already tracked.
      ['t2', 'Tea', 12],
    ]);
    expect(groups[1].prompts).not.toContain('Tea question number0');
    expect(groups.every((g) => g.stages.length === g.prompts.length)).toBe(true);
    expect(new Set(groups.flatMap((g) => g.stages))).toEqual(new Set(['learn']));
  });

  it('leaves out topics that aren’t the brand’s, and asks nothing with none left', async () => {
    const groups = await ask({ topicIds: ['t1', 'other'] });
    expect(groups.map((g) => g.topicId)).toEqual(['t1']);
    generateObject.mockClear();
    expect(await ask({ topicIds: ['other'] })).toEqual([]);
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('keeps what came when a call fails, and throws when all do', async () => {
    generateObject.mockImplementationOnce(async () => {
      throw new Error('busy');
    });
    const log = { warn: vi.fn() };
    expect((await ask({ log })).length).toBe(1);
    expect(log.warn).toHaveBeenCalledOnce();
    generateObject.mockRejectedValue(new Error('down'));
    await expect(ask()).rejects.toThrow('down');
  });
});
