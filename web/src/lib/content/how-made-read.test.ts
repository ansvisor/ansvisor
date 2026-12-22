// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftBrief } from './brief';

const ORG = '11111111-1111-1111-1111-111111111111';
const BRAND = '22222222-2222-2222-2222-222222222222';
const DRAFT = '33333333-3333-3333-3333-333333333333';

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
const readDraftRules = vi.fn();
vi.mock('./draft-rules-read', () => ({
  readDraftRules: (...a: unknown[]) => readDraftRules(...a),
}));
const readDraftBriefWith = vi.fn();
const readDraftSourcesWith = vi.fn();
vi.mock('./draft-reads', () => ({
  readDraftBriefWith: (...a: unknown[]) => readDraftBriefWith(...a),
  readDraftSourcesWith: (...a: unknown[]) => readDraftSourcesWith(...a),
}));

const { readHowMade } = await import('./how-made-read');

let tables: Record<string, unknown>;
let filters: Record<string, [string, unknown][]>;
const supabase = {
  from: (table: string) => {
    filters[table] = [];
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (col: string, v: unknown) => (filters[table].push([col, v]), chain),
      maybeSingle: async () => ({ data: tables[table] ?? null, error: null }),
    };
    return chain;
  },
} as never;

const brief = {
  goal: 'Help buyers pick',
  audience: 'Home brewers',
  outline: [{ heading: 'Why a kettle' }],
  keywords: ['kettle'],
  entities: { brand: 'Acme', products: ['Kettle One'], competitors: [] },
} as unknown as DraftBrief;

beforeEach(() => {
  filters = {};
  tables = {
    content_drafts: {
      id: DRAFT,
      brand_id: BRAND,
      title: 'Pour-over guide',
      method: 'create',
      source_url: null,
      opportunity_id: 'opp-1',
      score_before: 40,
      score_after: 77,
      created_at: '2026-11-25T09:00:00Z',
      updated_at: '2026-11-26T09:00:00Z',
      brands: {
        organization_id: ORG,
        content_rules: { voice: 'Warm', always: ['Name the price'], never: [], signatureTerms: [] },
      },
    },
    content_opportunities: {
      title: 'Pour-over guide',
      type: 'owned',
      impact: 'high',
      opportunity_score: 82,
      created_at: '2026-11-20T10:00:00Z',
    },
  };
  readDraftBriefWith.mockReset().mockResolvedValue({ brief });
  readDraftSourcesWith.mockReset().mockResolvedValue({
    data: {
      prompts: [
        {
          id: 'p1',
          text: 'best kettle',
          inDraft: true,
          citesPage: false,
          answers: 3,
          mentioned: 1,
        },
        {
          id: 'p2',
          text: 'left out prompt',
          inDraft: true,
          citesPage: false,
          answers: 1,
          mentioned: 0,
        },
      ],
      fanouts: [{ query: 'kettle temperature', platforms: ['perplexity-web'], searched: 4 }],
      citedPages: [
        {
          url: 'https://example.com/r',
          title: null,
          domain: 'example.com',
          citations: 2,
          answers: 2,
        },
      ],
      gscQueries: [],
      brandDomains: [],
      competitorDomains: [],
    },
    choices: [{ kind: 'prompt', ref: 'p2', included: false, added: false }],
  });
  readDraftRules.mockReset().mockResolvedValue({
    met: 1,
    total: 2,
    checked: [
      { rule: { key: 'length', on: true }, status: { state: 'ok' } },
      { rule: { key: 'faq', on: true }, status: { state: 'bad', code: 'missing' } },
      { rule: { key: 'aiTraces', on: true }, status: { state: 'info', code: 'aiCheck' } },
    ],
  });
});

describe('readHowMade', () => {
  it('reads what is stored for the draft, as the editor keeps it', async () => {
    const data = await readHowMade(supabase, DRAFT);
    expect(data).toMatchObject({
      method: 'create',
      opportunity: { title: 'Pour-over guide', type: 'owned', impact: 'high', score: 82 },
      prompts: ['best kettle'],
      fanouts: ['kettle temperature'],
      brief: { goal: 'Help buyers pick', outline: ['Why a kettle'], keywords: ['kettle'] },
      standards: { voice: 'Warm', always: ['Name the price'], never: [], signatureTerms: [] },
      rules: { met: 1, total: 2, passed: ['length'], open: ['faq'] },
      products: ['Kettle One'],
      sources: ['https://example.com/r'],
      quality: { before: 40, after: 77 },
    });
  });

  it("reads the opportunity only of the draft's own brand, and the rules only of its organization", async () => {
    await readHowMade(supabase, DRAFT);
    expect(filters.content_opportunities).toEqual([
      ['id', 'opp-1'],
      ['brand_id', BRAND],
    ]);
    expect(readDraftRules).toHaveBeenCalledWith({ organizationId: ORG, draftId: DRAFT });
  });

  it('is null for a draft the person cannot read, and reads nothing else', async () => {
    tables.content_drafts = null;
    expect(await readHowMade(supabase, DRAFT)).toBeNull();
    expect(readDraftRules).not.toHaveBeenCalled();
  });

  it('leaves a part out when it is empty or cannot be read', async () => {
    delete tables.content_opportunities;
    tables.content_drafts = {
      ...(tables.content_drafts as object),
      score_before: null,
      score_after: null,
      brands: { organization_id: ORG, content_rules: null },
    };
    readDraftRules.mockRejectedValue(new Error('down'));
    readDraftBriefWith.mockResolvedValue({ brief: null });
    const data = await readHowMade(supabase, DRAFT);
    expect(data).toMatchObject({
      opportunity: null,
      brief: null,
      standards: null,
      rules: null,
      quality: null,
      products: [],
    });
  });
});
