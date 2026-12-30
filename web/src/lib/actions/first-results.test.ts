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
      for (const method of ['select', 'eq', 'neq', 'gte', 'lte', 'not', 'in', 'order']) {
        chain[method] = (...args: unknown[]) => (calls.push([method, ...args]), chain);
      }
      chain.limit = (...args: unknown[]) => {
        calls.push(['limit', ...args]);
        return Promise.resolve({ data: table === 'prompts' ? prompts : rows, error: null });
      };
      chain.range = (from: number, to: number) => {
        calls.push(['range', from, to]);
        return Promise.resolve({
          data: (table === 'prompts' ? prompts : rows).slice(from, to + 1),
          error: null,
          count: (table === 'prompts' ? prompts : rows).length,
        });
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
    prompts = ['p1', 'p2'].map((id) => ({
      id,
      platforms: ['chatgpt', 'gemini'],
      regions: ['US'],
    }));
    rows = [
      {
        prompt_id: 'p1',
        platform: 'chatgpt',
        region: 'US',
        mention_count: 0,
        mention_position: null,
        competitor_mentions: [
          { competitor_id: 'c1', name: 'Profound', mention_count: 2, mention_position: 1 },
          { bad: true },
        ],
      },
      {
        prompt_id: 'p2',
        platform: 'gemini',
        region: 'US',
        mention_count: 1,
        mention_position: 2,
        competitor_mentions: null,
      },
    ];
    const result = await getFirstResults('brand-1');
    expect(result).toEqual({
      due: { prompts: 2, platforms: 2, answers: 4 },
      answers: 2,
      answersWithBrand: 1,
      leaders: { p1: { name: 'Profound', position: 1 } },
      rivals: [{ id: 'c1', name: 'Profound', promptIds: ['p1'] }],
      topRival: { id: 'c1', name: 'Profound', promptIds: ['p1'] },
    });
    expect(calls).toContainEqual(['from', 'prompt_results']);
    expect(calls).toContainEqual(['eq', 'brand_id', 'brand-1']);
    expect(calls).toContainEqual(['neq', 'platform', 'chatgpt-shopping']);
    expect(calls.filter(([m]) => m === 'range')).toEqual([
      ['range', 0, 999],
      ['range', 0, 999],
    ]);
    expect(calls).toContainEqual(['eq', 'prompt_sets.brand_id', 'brand-1']);
    expect(calls).toContainEqual(['eq', 'is_active', true]);
  });

  it('counts every answer past the read’s 1,000 rows', async () => {
    const platforms = ['chatgpt', 'gemini', 'google-ai-mode'];
    prompts = Array.from({ length: 1250 }, (_, i) => ({ id: `p${i}`, platforms, regions: ['US'] }));
    rows = Array.from({ length: 2550 }, (_, i) => ({
      prompt_id: `p${i % 850}`,
      platform: platforms[Math.floor(i / 850)],
      region: 'US',
      mention_count: i < 600 ? 1 : 0,
      mention_position: null,
      competitor_mentions: null,
    }));
    expect(await getFirstResults('brand-1')).toMatchObject({
      due: { prompts: 1250, platforms: 3, answers: 3750 },
      answers: 2550,
      answersWithBrand: 600,
    });
    expect(calls.filter(([m]) => m === 'range')).toEqual([
      // The prompts' and the answers' first pages, then the rest of both.
      ['range', 0, 999],
      ['range', 0, 999],
      ['range', 1000, 1999],
      ['range', 1000, 1999],
      ['range', 2000, 2999],
    ]);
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
