import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * An action's proof (Proof Engine PR 3), read as the person: the drawer's
 * Proof card from the action's first ship event and its measurement, the
 * list's tags for the actions in view, and Today's count of changes still
 * being measured. Each scoped to the brand; a failed read hides only itself.
 */

type Call = [string, ...unknown[]];
let queries: { table: string; calls: Call[] }[];
let rows: Record<string, unknown[]>;
let failing: Set<string>;
let counts: Record<string, number>;

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      const query = { table, calls: [] as Call[] };
      queries.push(query);
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in', 'not', 'is', 'gte', 'order', 'limit', 'range']) {
        chain[method] = (...args: unknown[]) => {
          query.calls.push([method, ...args]);
          return chain;
        };
      }
      const result = () =>
        failing.has(table)
          ? { data: null, error: { message: `${table} is down` }, count: null }
          : { data: rows[table] ?? [], error: null, count: counts[table] ?? null };
      chain.then = (resolve: (value: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(result()).then(resolve, reject);
      chain.maybeSingle = async () => ({ data: rows[table]?.[0] ?? null, error: null });
      return chain;
    },
    rpc: async () => ({ data: [], error: null }),
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/action-center/assignees', () => ({ readAssignees: async () => new Map() }));
vi.mock('@/lib/actions/tracking', () => ({
  getTrackingWindow: async () => ({ lastRunAt: '2026-12-10T06:00:00Z' }),
}));
vi.mock('@/lib/actions/prompt', () => ({ getActivePromptCount: async () => 12 }));
vi.mock('@/lib/actions/action-center-counts', () => ({
  getOpenActionCounts: async () => ({ open: 3, onHold: 1, mine: 2 }),
}));

const { getActionDetail, getActionProofTags } = await import('./action-center');
const { getTodayOverview } = await import('./today');

const shipQueries = () => queries.filter((q) => q.table === 'ship_events');
const prompts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ type: 'prompt', id: `p${i}`, label: `P${i}` }));

beforeEach(() => {
  queries = [];
  failing = new Set();
  counts = {};
  rows = {
    ship_events: [
      {
        id: 's1',
        action_id: 'a1',
        title: 'Pricing page',
        kind: 'manual',
        source: 'action_center',
        shipped_at: '2026-12-01T12:00:00.000Z',
        shipped_by: 'u1',
        execution_mode: 'manual',
        url: null,
        actions: { action_no: 7, brand_no: null },
        impact_measurements: [
          {
            targets: prompts(6),
            outcome: 'improved',
            confidence: 'medium',
            checkpoint: 'd14',
            metrics: [{ metric: 'visibility', before: 18, after: 26, effect: 6.2 }],
          },
        ],
      },
    ],
  };
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('the drawer’s proof', () => {
  it('reads the action’s first ship event in its brand, with its measurement', async () => {
    const detail = await getActionDetail('b1', 'a1');
    expect(detail.proof?.row.outcome).toBe('improved');
    expect(detail.proof?.row.effect).toBe(6.2);
    expect(detail.proof?.row.targetPrompts).toBe(6);
    const calls = shipQueries()[0].calls;
    expect(calls).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(calls).toContainEqual(['eq', 'action_id', 'a1']);
    expect(calls).toContainEqual(['order', 'created_at', { ascending: true }]);
    expect(calls).toContainEqual(['limit', 1]);
  });

  it('is none for an action that shipped nothing, or when it can’t be read', async () => {
    rows.ship_events = [];
    expect((await getActionDetail('b1', 'a1')).proof).toBeNull();
    failing.add('ship_events');
    const detail = await getActionDetail('b1', 'a1');
    expect(detail.proof).toBeNull();
    // The rest of the drawer still opens.
    expect(detail.tasks).toEqual([]);
  });
});

describe('getActionProofTags', () => {
  it('tags each action by its first ship event, in the brand', async () => {
    rows.ship_events = [
      { action_id: 'a1', impact_measurements: [{ outcome: 'pending' }] },
      // A later one on the same action isn't the one the ledger keeps.
      { action_id: 'a1', impact_measurements: [{ outcome: 'improved', confidence: 'high' }] },
      {
        action_id: 'a2',
        impact_measurements: [
          { outcome: 'improved', confidence: 'high', metrics: [{ effect: 4.5 }] },
        ],
      },
      { action_id: 'a3', impact_measurements: [{ outcome: 'declined', confidence: 'high' }] },
    ];
    expect(await getActionProofTags('b1', ['a1', 'a2', 'a3', 'a2'])).toEqual({
      a1: { kind: 'measuring' },
      a2: { kind: 'proven', effect: 4.5 },
    });
    const calls = shipQueries()[0].calls;
    expect(calls).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(calls).toContainEqual(['in', 'action_id', ['a1', 'a2', 'a3']]);
  });

  it('reads nothing for no actions, and gives none when the read fails', async () => {
    expect(await getActionProofTags('b1', [])).toEqual({});
    expect(shipQueries()).toHaveLength(0);
    failing.add('ship_events');
    expect(await getActionProofTags('b1', ['a1'])).toEqual({});
  });
});

describe('Today’s changes being measured', () => {
  it('counts the brand’s ship events still Pending', async () => {
    counts.ship_events = 2;
    const read = await getTodayOverview('b1', 'UTC');
    expect(read.measuring).toBe(2);
    const calls = shipQueries()[0].calls;
    expect(calls).toContainEqual(['eq', 'brand_id', 'b1']);
    expect(calls).toContainEqual(['eq', 'impact_measurements.outcome', 'pending']);
  });

  it('is null when it can’t be read, the other counts kept', async () => {
    failing.add('ship_events');
    const read = await getTodayOverview('b1', 'UTC');
    expect(read.measuring).toBeNull();
    expect(read.trackedPrompts).toBe(12);
  });
});
