import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The first results' read: the brand's answers of its first days, under
 * row-level security, kept to the brand and capped; shopping answers left out.
 */

let rows: unknown[];
let prompts: unknown[];
let calls: [string, ...unknown[]][];

vi.mock('@/lib/supabase/scoped', () => ({
  dbClient: vi.fn(async () => ({
    from: (table: string) => {
      calls = [...calls, ['from', table]];
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'neq', 'gte', 'not', 'in', 'order']) {
        chain[method] = (...args: unknown[]) => (calls.push([method, ...args]), chain);
      }
      chain.limit = (...args: unknown[]) => {
        calls.push(['limit', ...args]);
        return Promise.resolve({ data: table === 'prompts' ? prompts : rows, error: null });
      };
      return chain;
    },
  })),
}));

import { getFirstAnswers, getFirstResults } from './first-results';

beforeEach(() => {
  calls = [];
  prompts = [];
  rows = [];
});

describe('getFirstResults', () => {
  it("reads the brand's recent answers and names who leads each prompt", async () => {
    rows = [
      {
        prompt_id: 'p1',
        mention_count: 0,
        mention_position: null,
        competitor_mentions: [
          { competitor_id: 'c1', name: 'Profound', mention_count: 2, mention_position: 1 },
          { bad: true },
        ],
      },
      {
        prompt_id: 'p2',
        mention_count: 1,
        mention_position: 2,
        competitor_mentions: null,
      },
    ];
    const result = await getFirstResults('brand-1');
    expect(result).toEqual({
      answers: 2,
      answersWithBrand: 1,
      leaders: { p1: { name: 'Profound', position: 1 } },
      topRival: { name: 'Profound', promptIds: ['p1'] },
    });
    expect(calls).toContainEqual(['from', 'prompt_results']);
    expect(calls).toContainEqual(['eq', 'brand_id', 'brand-1']);
    expect(calls).toContainEqual(['neq', 'platform', 'chatgpt-shopping']);
    expect(calls.find(([m]) => m === 'limit')).toEqual(['limit', 2000]);
  });
});

describe('getFirstAnswers', () => {
  it("counts the answers to the brand's first prompts only", async () => {
    prompts = [{ id: 'p1' }, { id: 'p2' }];
    rows = [{ prompt_id: 'p1', created_at: new Date().toISOString() }];
    expect(await getFirstAnswers('b1')).toEqual({ prompts: 2, answered: 1, ready: false });
    expect(calls).toContainEqual(['eq', 'prompt_sets.brand_id', 'b1']);
    expect(calls).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(calls).toContainEqual(['in', 'prompt_id', ['p1', 'p2']]);
  });

  it('reads no answers with nothing tracked', async () => {
    expect(await getFirstAnswers('b1')).toEqual({ prompts: 0, answered: 0, ready: false });
    expect(calls).not.toContainEqual(['from', 'prompt_results']);
  });
});
