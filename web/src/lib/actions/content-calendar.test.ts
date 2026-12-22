import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Content › Calendar (#3478): what it reads, kept to the brand, and moving a
 * draft or an opportunity to a day, guarded and kept to the brand.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const DRAFT = '44444444-4444-4444-4444-444444444444';
const OPP = '55555555-5555-5555-5555-555555555555';
const AUTHOR = '66666666-6666-6666-6666-666666666666';

/** Each query's filters, in order, as [table, op, column, value]. */
let queries: { table: string; filters: [string, string, unknown][] }[];
/** The rows a read answers with, picked by a test from the query's filters. */
let answer: (table: string, filters: [string, string, unknown][]) => unknown[];
let writes: { table: string; value: unknown }[];
let updated: unknown;

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      const query = { table, filters: [] as [string, string, unknown][] };
      queries.push(query);
      const push = (op: string) => (col: string, v: unknown) => (
        query.filters.push([op, col, v]),
        chain
      );
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: push('eq'),
        neq: push('neq'),
        in: push('in'),
        is: push('is'),
        gte: push('gte'),
        lte: push('lte'),
        lt: push('lt'),
        order: () => chain,
        limit: () => chain,
        update: (value: unknown) => (writes.push({ table, value }), chain),
        maybeSingle: async () => ({ data: updated, error: null }),
        then: (resolve: (r: unknown) => void) =>
          resolve({ data: answer(table, query.filters), error: null }),
      };
      return chain;
    },
  })),
}));

// The open statuses come from plan-read, whose other readers use the admin client.
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));

const assertWritable = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));

const { getContentCalendar, setDraftPlannedOn, setOpportunityPlannedOn } =
  await import('./content-calendar');

const has = (filters: [string, string, unknown][], op: string, col: string) =>
  filters.some(([o, c]) => o === op && c === col);

beforeEach(() => {
  queries = [];
  writes = [];
  updated = { id: 'x' };
  answer = () => [];
  assertWritable.mockClear();
});

describe('getContentCalendar', () => {
  it('reads every query for the brand only, and drafts that are not archived', async () => {
    await getContentCalendar(BRAND, '2026-12-21', '2027-01-17');
    const reads = queries.filter((q) => q.table !== 'content_authors');
    expect(reads).toHaveLength(5);
    for (const q of reads) expect(q.filters).toContainEqual(['eq', 'brand_id', BRAND]);
    for (const q of reads.filter((r) => r.table === 'content_drafts')) {
      expect(q.filters).toContainEqual(['is', 'archived_at', null]);
    }
  });

  it('turns rows into drafts, opportunities and what has no day, with the bylines named', async () => {
    answer = (table, filters) => {
      if (table === 'content_authors') return [{ id: AUTHOR, name: 'Mia Kent' }];
      if (table === 'content_drafts' && has(filters, 'gte', 'planned_on')) {
        return [
          {
            id: DRAFT,
            title: 'Grind size chart',
            status: 'in_review',
            author: 'user',
            author_id: AUTHOR,
            planned_on: '2026-12-29',
            published_at: null,
          },
        ];
      }
      if (table === 'content_drafts' && has(filters, 'gte', 'published_at')) {
        return [
          {
            id: 'p1',
            title: 'Fresh beans',
            status: 'published',
            author: 'agent',
            author_id: null,
            planned_on: null,
            published_at: '2026-12-21T10:00:00Z',
          },
        ];
      }
      if (table === 'content_opportunities' && has(filters, 'gte', 'planned_on')) {
        return [
          { id: OPP, title: 'Espresso beans', planned_on: '2027-01-01', opportunity_score: '72.5' },
        ];
      }
      if (table === 'content_opportunities') {
        return [{ id: 'o2', title: 'Cold brew', planned_on: null, opportunity_score: null }];
      }
      return [];
    };
    const read = await getContentCalendar(BRAND, '2026-12-21', '2027-01-17');
    expect(read.drafts).toEqual([
      {
        id: DRAFT,
        title: 'Grind size chart',
        status: 'in_review',
        agent: false,
        authorId: AUTHOR,
        authorName: 'Mia Kent',
        plannedOn: '2026-12-29',
        publishedAt: null,
      },
      expect.objectContaining({ id: 'p1', status: 'published', agent: true, authorId: null }),
    ]);
    expect(read.opportunities).toEqual([
      { id: OPP, title: 'Espresso beans', plannedOn: '2027-01-01', score: 72.5 },
    ]);
    expect(read.unscheduledOpportunities).toEqual([
      { id: 'o2', title: 'Cold brew', plannedOn: null, score: null },
    ]);
  });

  it('reads only open opportunities, and unscheduled drafts not yet published', async () => {
    await getContentCalendar(BRAND, '2026-12-21', '2027-01-17');
    for (const q of queries.filter((r) => r.table === 'content_opportunities')) {
      expect(q.filters).toContainEqual([
        'in',
        'status',
        ['new', 'reviewed', 'sent', 'in_progress'],
      ]);
    }
    const noDay = queries.find(
      (q) =>
        q.table === 'content_drafts' &&
        q.filters.some(([o, c]) => o === 'is' && c === 'planned_on'),
    );
    expect(noDay?.filters).toContainEqual(['neq', 'status', 'published']);
  });

  it('leaves out an opportunity that already has a draft: the draft shows instead', async () => {
    answer = (table, filters) => {
      if (table === 'content_opportunities' && has(filters, 'gte', 'planned_on')) {
        return [
          { id: OPP, title: 'Espresso beans', planned_on: '2027-01-01', opportunity_score: 70 },
          { id: 'o3', title: 'Moka pots', planned_on: '2027-01-02', opportunity_score: 60 },
        ];
      }
      if (table === 'content_drafts' && has(filters, 'in', 'opportunity_id')) {
        return [{ opportunity_id: OPP }];
      }
      return [];
    };
    const read = await getContentCalendar(BRAND, '2026-12-21', '2027-01-17');
    expect(read.opportunities.map((o) => o.id)).toEqual(['o3']);
    const written = queries.find((q) => has(q.filters, 'in', 'opportunity_id'))!;
    expect(written.filters).toEqual(
      expect.arrayContaining([
        ['eq', 'brand_id', BRAND],
        ['is', 'archived_at', null],
        ['in', 'opportunity_id', [OPP, 'o3']],
      ]),
    );
  });

  it('refuses a brand that is not an id, or a range that is too long or backwards', async () => {
    await expect(getContentCalendar('nope', '2026-12-21', '2027-01-17')).rejects.toThrow('invalid');
    await expect(getContentCalendar(BRAND, '2026-12-21', '2027-03-01')).rejects.toThrow('invalid');
    await expect(getContentCalendar(BRAND, '2027-01-17', '2026-12-21')).rejects.toThrow('invalid');
    expect(queries).toHaveLength(0);
  });
});

describe('setDraftPlannedOn', () => {
  it('checks the plan for the brand, then sets the day on the brand’s unpublished draft', async () => {
    await setDraftPlannedOn(BRAND, DRAFT, '2026-12-29');
    expect(assertWritable).toHaveBeenCalledWith({ brandId: BRAND });
    expect(writes).toEqual([{ table: 'content_drafts', value: { planned_on: '2026-12-29' } }]);
    expect(queries[0].filters).toEqual(
      expect.arrayContaining([
        ['eq', 'id', DRAFT],
        ['eq', 'brand_id', BRAND],
        ['is', 'archived_at', null],
        ['neq', 'status', 'published'],
      ]),
    );
  });

  it('takes the day off with null', async () => {
    await setDraftPlannedOn(BRAND, DRAFT, null);
    expect(writes).toEqual([{ table: 'content_drafts', value: { planned_on: null } }]);
  });

  it('says not_found when no row of the brand changed', async () => {
    updated = null;
    await expect(setDraftPlannedOn(BRAND, DRAFT, '2026-12-29')).rejects.toThrow('not_found');
  });

  it('refuses a day that is not a day, or an id that is not one, before writing', async () => {
    await expect(setDraftPlannedOn(BRAND, DRAFT, '2026-02-30')).rejects.toThrow('invalid');
    await expect(setDraftPlannedOn(BRAND, 'abc', '2026-12-29')).rejects.toThrow('invalid');
    expect(writes).toHaveLength(0);
  });
});

describe('setOpportunityPlannedOn', () => {
  it('checks the plan, then sets the day on the brand’s open opportunity', async () => {
    await setOpportunityPlannedOn(BRAND, OPP, '2027-01-04');
    expect(assertWritable).toHaveBeenCalledWith({ brandId: BRAND });
    expect(writes).toEqual([
      { table: 'content_opportunities', value: { planned_on: '2027-01-04' } },
    ]);
    expect(queries[0].filters).toEqual(
      expect.arrayContaining([
        ['eq', 'id', OPP],
        ['eq', 'brand_id', BRAND],
        ['in', 'status', ['new', 'reviewed', 'sent', 'in_progress']],
      ]),
    );
  });

  it('says not_found when the row rule lets nothing change', async () => {
    updated = null;
    await expect(setOpportunityPlannedOn(BRAND, OPP, null)).rejects.toThrow('not_found');
  });
});
