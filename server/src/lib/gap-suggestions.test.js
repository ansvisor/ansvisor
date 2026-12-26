import { readFileSync } from 'fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const resting = vi.fn();
vi.mock('../config/supabase.js', () => {
  const chain = { select: () => chain, eq: () => chain, gte: () => resting() };
  return { default: { rpc, from: () => chain } };
});
vi.mock('./logger.js', () => ({ logger: { error: vi.fn() } }));

const {
  composeGapCandidates,
  getGapSuggestionCandidates,
  isRelevantGapSuggestion,
  readGaps,
  risingTrend,
  withoutGapKey,
} = await import('./gap-suggestions.js');

const NOW = Date.parse('2026-12-27T12:00:00Z');
const row = (n, over = {}) => ({
  prompt_id: `p${n}`,
  prompt_text: `Prompt ${n}`,
  answers: 12,
  brand_answers: 0,
  rival_answers: 10,
  rivals: ['Rival One'],
  trends: null,
  trend_keyword: null,
  ...over,
});

beforeEach(() => {
  rpc.mockResolvedValue({ data: [row(1), row(2)], error: null });
  resting.mockResolvedValue({ data: [], error: null });
});

describe('risingTrend', () => {
  const trends = { trend: 'rising', change: 34, at: '2026-12-20T00:00:00Z' };

  it('gives the keyword and its change when Google Trends rose and was read lately', () => {
    expect(risingTrend(trends, 'daily running shoes', NOW)).toEqual({
      keyword: 'daily running shoes',
      change: 34,
    });
  });

  it('gives nothing when steady, never read, or read long ago', () => {
    expect(risingTrend({ ...trends, trend: 'steady' }, 'shoes', NOW)).toBeNull();
    expect(risingTrend(null, 'shoes', NOW)).toBeNull();
    expect(risingTrend(trends, null, NOW)).toBeNull();
    expect(risingTrend({ ...trends, at: '2026-10-01T00:00:00Z' }, 'shoes', NOW)).toBeNull();
  });

  it('keeps a rise from nothing without a percentage', () => {
    expect(risingTrend({ ...trends, change: null }, 'shoes', NOW)).toEqual({
      keyword: 'shoes',
      change: null,
    });
  });
});

describe('composeGapCandidates', () => {
  it('keys the gaps in order, without the ones written from lately', () => {
    const gaps = composeGapCandidates([row(1), row(2), row(3)], new Set(['p2']), { limit: 5 });
    expect(gaps.map((g) => [g.key, g.promptId])).toEqual([
      ['G1', 'p1'],
      ['G2', 'p3'],
    ]);
  });
});

describe('reading the gaps', () => {
  it('leaves out a gap a suggestion was written from in the last 30 days', async () => {
    resting.mockResolvedValue({ data: [{ source_data: { promptId: 'p1' } }], error: null });
    expect((await readGaps('b1')).map((g) => g.promptId)).toEqual(['p2']);
  });

  it('gives none, not an error, to a list that has other sources', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    expect(await getGapSuggestionCandidates('b1')).toEqual([]);
    await expect(readGaps('b1')).rejects.toThrow('down');
  });
});

describe('withoutGapKey', () => {
  it("takes the gap's own key out of a reason, and leaves every other word", () => {
    const gap = { key: 'G2' };
    expect(withoutGapKey('Tracks the long-term aspect of G2, where rivals lead.', gap)).toBe(
      'Tracks the long-term aspect of this gap, where rivals lead.',
    );
    expect(withoutGapKey('Closes gap G2 for G20 buyers', gap)).toBe(
      'Closes this gap for G20 buyers',
    );
    expect(withoutGapKey('Reviews on G2 matter', undefined)).toBe('Reviews on G2 matter');
  });
});

describe('isRelevantGapSuggestion', () => {
  it('keeps 0.6 and up, and one that was not rated', () => {
    expect([null, 1, 0.6, 0.5, 0].map(isRelevantGapSuggestion)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('00739', () => {
  const sql = readFileSync(
    new URL('../../../supabase/migrations/00739_gap_suggestions.sql', import.meta.url),
    'utf8',
  )
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ');

  it('keeps every source the check allowed and adds gap', () => {
    for (const source of [
      'llm',
      'heuristic',
      'gsc',
      'ga',
      'catalog',
      'business_hub',
      'chatgpt',
      'keyword_import',
      'fanout',
      'gap',
    ]) {
      expect(sql).toContain(`'${source}'`);
    }
    expect(sql).toContain('not valid;');
    expect(sql).not.toMatch(/\binsert into |\bupdate /);
  });

  it('is limited to the brand and to the API', () => {
    expect(sql).toContain('r.brand_id = p_brand_id');
    expect(sql).toContain('s.brand_id = p_brand_id');
    expect(sql).toMatch(
      /revoke all on function public\.gap_suggestion_candidates\([^)]*\) from public, anon, authenticated/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.gap_suggestion_candidates\([^)]*\) to service_role/,
    );
  });
});

describe('migration 00742', () => {
  const sql = readFileSync(
    new URL('../../../supabase/migrations/00742_gap_candidates_from_rollups.sql', import.meta.url),
    'utf8',
  );
  const body = sql.split('as $$')[1].split('$$;')[0];

  it("reads the daily rollups, never the answers, and only the brand's own", () => {
    expect(body).toContain('from insights_prompt_daily d');
    expect(body).toContain('from insights_competitor_prompt_daily r');
    expect(body).not.toContain('prompt_results');
    for (const alias of ['d', 'c', 'r', 's']) {
      expect(body).toContain(`${alias}.brand_id = p_brand_id`);
    }
  });

  it('stays with the API', () => {
    expect(sql).toMatch(/revoke all on function[^;]*from public, anon, authenticated;/);
    expect(sql).toMatch(/grant execute on function[^;]*to service_role;/);
  });
});
