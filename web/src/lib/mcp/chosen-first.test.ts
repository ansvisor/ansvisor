// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { McpAuthContext } from '@/lib/mcp-auth';

/** Chosen first (#3835) in the competitor comparison of the API, MCP and Chat. */

type Result = { data: unknown; error: { code?: string; message: string } | null };
const db = vi.hoisted(() => ({
  brand: null as unknown,
  chosen: { data: null, error: null } as Result,
  calls: [] as [string, Record<string, unknown>][],
}));

vi.mock('@/lib/supabase/admin', () => {
  const from = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const name of ['select', 'eq', 'order', 'limit', 'in']) chain[name] = () => chain;
    chain.maybeSingle = async () => ({ data: table === 'brands' ? db.brand : null, error: null });
    chain.then = (resolve: (r: Result) => void) => resolve({ data: [], error: null });
    return chain;
  };
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    db.calls.push([fn, args]);
    if (fn === 'insights_chosen_first_daily') return db.chosen;
    if (fn === 'competitor_aggregates')
      return {
        data: {
          brand_row_count: 60,
          brand_sum_visibility: 0,
          brand_total_mentions: 0,
          brand_total_citations: 0,
          brand_prompt_count: 2,
          brand_visible_prompts: 1,
          by_competitor: [
            {
              competitor_id: 'n',
              name: 'Northwind',
              sum_visibility: 0,
              row_count: 1,
              total_mentions: 1,
              total_citations: 0,
              visible_prompts: 1,
            },
          ],
        },
        error: null,
      };
    if (fn === 'share_of_voice_aggregates')
      return {
        data: { total_brand_mentions: 0, total_competitor_mentions: 0, by_platform: [] },
        error: null,
      };
    return { data: null, error: null };
  };
  return { supabaseAdmin: { from, rpc } };
});

const { getCompetitorComparisonFor } = await import('./data');

const auth: McpAuthContext = {
  userId: 'user-1',
  email: null,
  organizationId: 'org-1',
  apiKeyId: 'key-1',
  brandAccess: 'all',
  role: 'admin',
};
const payload = (answers: number) => ({
  complete: true,
  tracked: 2,
  prompts: 2,
  answers,
  placed: 9,
  engines: [
    { platform: 'chatgpt-web', model_used: 'chatgpt-web', answers: answers - 10, brand: 3 },
    { platform: 'perplexity-web', model_used: 'perplexity-web', answers: 10, brand: 0 },
  ],
  rivals: [{ competitor_id: 'n', platform: 'chatgpt-web', model_used: 'chatgpt-web', firsts: 6 }],
  behind_total: 1,
  behind: [],
});

beforeEach(() => {
  db.brand = { id: 'b1', name: 'Acme' };
  db.chosen = { data: payload(60), error: null };
  db.calls = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const read = async () =>
  (await getCompetitorComparisonFor(auth, {
    brandId: 'b1',
    dateFrom: '2026-11-01',
    dateTo: '2026-11-30T23:30:00Z',
    model: 'gpt-4o,gpt-5-mini',
  }))!.chosen_first;

describe('chosen_first', () => {
  it('gives each brand’s share of all Choose answers, and none on a thin platform', async () => {
    const chosen = (await read())!;
    expect(chosen).toMatchObject({
      answers: 60,
      prompts: 2,
      low_sample: false,
      brand: { first_answers: 3, rate_pct: 5 },
      competitors: [{ competitor_id: 'n', name: 'Northwind', first_answers: 6, rate_pct: 10 }],
      none_first_answers: 51,
      prompts_rival_first: 1,
    });
    expect(chosen.by_platform[0]).toMatchObject({
      answers: 50,
      low_sample: false,
      brand_rate_pct: 6,
      competitors: [{ competitor_id: 'n', rate_pct: 12 }],
    });
    expect(chosen.by_platform[1]).toMatchObject({
      answers: 10,
      low_sample: true,
      brand_rate_pct: null,
      competitors: [{ competitor_id: 'n', rate_pct: null }],
    });
  });

  it('reads the past window asked for, as whole UTC days', async () => {
    await read();
    expect(db.calls.find(([fn]) => fn === 'insights_chosen_first_daily')?.[1]).toMatchObject({
      p_brand_id: 'b1',
      p_intents: ['best-top', 'recommendation'],
      p_day_from: '2026-11-01',
      p_day_to: '2026-11-30',
      p_models: ['gpt-4o', 'gpt-5-mini'],
    });
  });

  it('under 20 answers gives the counts and no rate', async () => {
    db.chosen = { data: payload(19), error: null };
    const chosen = (await read())!;
    expect(chosen.low_sample).toBe(true);
    expect(chosen.brand).toEqual({ first_answers: 3, rate_pct: null });
    expect(chosen.competitors[0].rate_pct).toBeNull();
  });

  it('is null when it can’t be read, with the rest still answered', async () => {
    db.chosen = { data: null, error: { code: 'PGRST202', message: 'no function' } };
    expect(await read()).toBeNull();
    db.chosen = { data: null, error: { code: '57014', message: 'timeout' } };
    expect(await read()).toBeNull();
  });

  it('reads nothing of a brand that isn’t the organization’s', async () => {
    db.brand = null;
    expect(await getCompetitorComparisonFor(auth, { brandId: 'b9' })).toBeNull();
    expect(db.calls).toEqual([]);
  });
});
