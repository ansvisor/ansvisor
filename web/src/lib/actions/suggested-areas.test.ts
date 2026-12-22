import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Board's Content and Prompts cards (unified work, PR 4): read as the
 * person, the waiting rows only, each linking to its own area.
 */

const calls: { table: string; method: string; args: unknown[] }[] = [];
const results = vi.hoisted(() => ({ byTable: {} as Record<string, unknown> }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in', 'gt', 'order', 'limit']) {
        chain[method] = (...args: unknown[]) => {
          calls.push({ table, method, args });
          return chain;
        };
      }
      chain.then = (resolve: (v: unknown) => void) => resolve(results.byTable[table]);
      return chain;
    },
  })),
}));
vi.mock('@/lib/actions/audits', () => ({ getAuditOpportunities: vi.fn() }));

const { getContentAreaCard, getPromptsAreaCard } = await import('./suggested-areas');

beforeEach(() => {
  calls.length = 0;
});

describe('getContentAreaCard', () => {
  it('reads the new and reviewed opportunities, best score first, linking each', async () => {
    results.byTable.content_opportunities = {
      data: [{ id: 'o1', title: 'Best running shoes', opportunity_score: 81.6 }],
      error: null,
      count: 7,
    };
    const card = await getContentAreaCard('b1');
    expect(calls).toContainEqual({
      table: 'content_opportunities',
      method: 'in',
      args: ['status', ['new', 'reviewed']],
    });
    expect(card).toEqual({
      count: 7,
      rows: [
        {
          id: 'o1',
          label: 'Best running shoes',
          priority: 82,
          href: '/dashboard/content?opportunity=o1',
        },
      ],
      href: '/dashboard/content',
    });
  });
});

describe('getPromptsAreaCard', () => {
  it('puts the tracked prompts marked To do before the new suggestions', async () => {
    results.byTable.prompts = { data: [{ id: 'p1', text: 'best crm' }], error: null, count: 1 };
    results.byTable.prompt_suggestions = {
      data: [{ id: 's1', suggested_text: 'crm for agencies' }],
      error: null,
      count: 5,
    };
    const card = await getPromptsAreaCard('b1');
    expect(card.count).toBe(6);
    expect(card.rows.map((row) => [row.label, row.kind])).toEqual([
      ['best crm', 'todo'],
      ['crm for agencies', 'suggestion'],
    ]);
    expect(card.href).toBe('/dashboard/prompts/tracked?layout=board');
    expect(calls).toContainEqual({ table: 'prompts', method: 'eq', args: ['work_status', 'todo'] });
  });

  it('opens Suggestions when no prompt is marked To do', async () => {
    results.byTable.prompts = { data: [], error: null, count: 0 };
    results.byTable.prompt_suggestions = { data: [], error: null, count: 0 };
    const card = await getPromptsAreaCard('b1');
    expect(card).toEqual({ count: 0, rows: [], href: '/dashboard/prompts/suggestions' });
  });
});
