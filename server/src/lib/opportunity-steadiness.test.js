import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Opportunities by how steadily AI names the brand (cluster_steadiness, 00804). */

let stored;
let updates;
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => {
      const eqs = {};
      let change = null;
      const chain = {
        select: () => chain,
        update: (values) => {
          change = values;
          return chain;
        },
        eq: (column, value) => {
          eqs[column] = value;
          return chain;
        },
        maybeSingle: async () => ({
          data: JSON.parse(JSON.stringify(stored[eqs.id] ?? null)),
          error: null,
        }),
        then: (resolve) => {
          const row = stored[eqs.id];
          if (row.updated_at !== eqs.updated_at) return resolve({ data: [], error: null });
          updates.push({ id: eqs.id, ...change });
          return resolve({ data: [{ id: eqs.id }], error: null });
        },
      };
      return chain;
    },
  },
}));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn() } }));

const {
  allSteady,
  listUnsteady,
  settleOpportunities,
  steadinessOf,
  unsteadyFigures,
  unsteadyLine,
} = await import('./opportunity-steadiness.js');

const days = (week, before) => [...Array(23).fill(before), ...Array(7).fill(week)];
/** c1 is named 2 of 4 a day, then 1 of 4; c2 always; c4 on 3 of 4; c3 has no row. */
const STEADINESS = new Map([
  ['c1', { cluster_id: 'c1', prompts: 2, answers: Array(30).fill(4), named: days(1, 2) }],
  ['c2', { cluster_id: 'c2', steady: true }],
  [
    'c4',
    {
      cluster_id: 'c4',
      prompts: 1,
      answers: [0, ...Array(29).fill(4)],
      named: [0, ...Array(29).fill(3)],
    },
  ],
]);

beforeEach(() => {
  stored = {};
  updates = [];
});

describe('unsteadyFigures', () => {
  it('gives the shares of the last 7 and 30 days, and each day', () => {
    const figures = unsteadyFigures(['c1'], STEADINESS);
    expect(figures.prompts).toBe(2);
    expect(figures.week).toBe(0.25);
    expect(figures.month).toBeCloseTo((23 * 2 + 7) / 120);
    expect(figures.days).toHaveLength(30);
    expect(figures.days[29]).toBe(0.25);
  });

  it('adds up merged clusters by their answers, and leaves a day without any empty', () => {
    expect(unsteadyFigures(['c1', 'c4', 'c2', 'c1'], STEADINESS)).toMatchObject({
      prompts: 3,
      week: 0.5,
    });
    expect(unsteadyFigures(['c4'], STEADINESS).days[0]).toBeNull();
  });

  it('is null for a group that is steady or neither', () => {
    expect(unsteadyFigures(['c2'], STEADINESS)).toBeNull();
    expect(unsteadyFigures(['c3'], STEADINESS)).toBeNull();
    expect(unsteadyFigures([], STEADINESS)).toBeNull();
  });
});

describe('steadinessOf', () => {
  it('labels open opportunities only', () => {
    expect(steadinessOf({ status: 'new', cluster_id: 'c1' }, STEADINESS)).toHaveProperty(
      'unsteady.week',
      0.25,
    );
    expect(steadinessOf({ status: 'done', cluster_id: 'c1' }, STEADINESS)).toEqual({});
    expect(steadinessOf({ status: 'dismissed', cluster_id: 'c1' }, STEADINESS)).toEqual({});
  });

  it('says steady on started work, when every one of its clusters is', () => {
    const row = { status: 'in_progress', cluster_id: 'c2', related_cluster_ids: [] };
    expect(steadinessOf(row, STEADINESS)).toEqual({ steady: true });
    expect(steadinessOf({ ...row, status: 'new' }, STEADINESS)).toEqual({});
    expect(steadinessOf({ ...row, related_cluster_ids: ['c3'] }, STEADINESS)).toEqual({});
    expect(allSteady([], STEADINESS)).toBe(false);
  });
});

describe('listUnsteady', () => {
  const build = (rows) => () => ({ range: async (a, b) => ({ data: rows.slice(a, b + 1) }) });

  it('keeps the order and reads past one page', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => ({
      id: `o${i}`,
      status: 'new',
      cluster_id: i === 0 || i === 1000 ? 'c1' : 'c3',
      intent: i === 0 ? 'best-top' : null,
    }));
    expect(await listUnsteady(build(rows), STEADINESS)).toEqual([
      { id: 'o0', status: 'new', stage: 'choose' },
      { id: 'o1000', status: 'new', stage: 'none' },
    ]);
  });

  it('reads nothing when no group is unsteady', async () => {
    const never = vi.fn();
    expect(await listUnsteady(never, new Map([['c2', { steady: true }]]))).toEqual([]);
    expect(never).not.toHaveBeenCalled();
  });
});

describe('settleOpportunities', () => {
  const opp = (id, over = {}) => ({ id, status: 'new', cluster_id: 'c2', ...over });
  const row = (over = {}) => ({ source: 'system', source_data: {}, updated_at: 't1', ...over });

  it('closes a new suggestion on a steady group, saying why', async () => {
    stored = { a: row({ source_data: { intent: 'x' } }) };
    const existing = [opp('a')];
    expect(await settleOpportunities('b1', existing, STEADINESS)).toEqual({
      closed: 1,
      returned: 0,
    });
    expect(updates[0]).toMatchObject({
      id: 'a',
      status: 'archived',
      source_data: { intent: 'x', settled: { at: expect.any(String) } },
    });
    expect(existing[0].status).toBe('archived');
  });

  it('leaves started, asked-for, briefed, sent and restored ones', async () => {
    stored = {
      asked: row({ source: 'prompt' }),
      briefed: row({ brief: {} }),
      sent: row({ source_data: { actions: { a: 'x' } } }),
    };
    await settleOpportunities(
      'b1',
      [
        opp('asked'),
        opp('briefed'),
        opp('sent'),
        opp('started', { status: 'reviewed' }),
        opp('restored', { settledAt: 't0' }),
        opp('other', { cluster_id: 'c3' }),
      ],
      STEADINESS,
    );
    expect(updates).toEqual([]);
  });

  it('brings one back once it is only sometimes again, and only one it closed', async () => {
    stored = { a: row({ source_data: { settled: { at: 't0' }, intent: 'x' } }) };
    const archived = { status: 'archived', settledAt: 't0' };
    const counts = await settleOpportunities(
      'b1',
      [
        opp('a', { ...archived, cluster_id: 'c1' }),
        opp('noAnswers', { ...archived, cluster_id: 'c3' }),
        opp('byHand', { status: 'archived', cluster_id: 'c1' }),
      ],
      STEADINESS,
    );
    expect(counts).toEqual({ closed: 0, returned: 1 });
    expect(updates).toEqual([
      { id: 'a', status: 'new', source_data: { intent: 'x' }, updated_at: expect.any(String) },
    ]);
  });
});

describe('unsteadyLine', () => {
  it('tells the model how close the brand is, and nothing otherwise', () => {
    expect(unsteadyLine(null)).toBe('');
    expect(unsteadyLine({ month: 0.444, prompts: 3 })).toContain("in 44% of the last 30 days'");
  });
});
