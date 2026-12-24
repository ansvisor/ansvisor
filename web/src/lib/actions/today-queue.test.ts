import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Today's queue after the focus (development plan, item 02): the server's
 * ranking without the focus and what the focus leaves out, read as the
 * person, with the Inbox's pick and the count after the ranking's ten.
 */

const BRAND = '11111111-1111-4111-8111-111111111111';
const ME = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const db = vi.hoisted(() => ({
  actions: [] as Record<string, unknown>[],
  tasks: [] as { action_id: string; status: string }[],
  queries: [] as { table: string; calls: [string, unknown[]][] }[],
  error: null as { message: string } | null,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: ME } } }),
      getSession: async () => ({ data: { session: { access_token: 'token' } } }),
    },
    from: (table: string) => {
      const query = { table, calls: [] as [string, unknown[]][] };
      db.queries.push(query);
      const chain: Record<string, unknown> = {};
      for (const name of ['select', 'eq', 'is', 'in']) {
        chain[name] = (...args: unknown[]) => {
          query.calls.push([name, args]);
          return chain;
        };
      }
      chain.then = (resolve: (value: unknown) => void) => {
        const ids = (query.calls.find(([name]) => name === 'in')?.[1][1] ?? []) as string[];
        if (table === 'actions') {
          resolve({
            data: db.error ? null : db.actions.filter((row) => ids.includes(row.id as string)),
            error: db.error,
          });
        } else {
          resolve({ data: db.tasks.filter((row) => ids.includes(row.action_id)), error: null });
        }
      };
      return chain;
    },
  }),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'https://api.test' }));
const state = vi.hoisted(() => ({ hidden: {} as Record<string, string | null> }));
vi.mock('@/lib/actions/user-brand-state', () => ({
  readUserBrandState: async () => ({ navSeen: {}, focus: [], hidden: state.hidden }),
}));
vi.mock('@/lib/action-center/entity-counts', async (load) => ({
  ...(await load<typeof import('@/lib/action-center/entity-counts')>()),
  readEntityCounts: async () => new Map(),
}));

const { getTodayQueue } = await import('./today-queue');

const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  action_no: n,
  brand_no: n,
  category: 'recover',
  kind: 'recover_visibility',
  impact: 'high',
  status: 'new',
  payload: {},
  kpi_keys: [],
  assignee_id: null,
  due_date: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  priority_score: 90 - n,
  priority_level: 'high',
  priority_reason: null,
  priority_updated_at: null,
  ...over,
});

let fetched: string[] = [];
let order: unknown = null;
let ok = true;

beforeEach(() => {
  db.actions = [];
  db.tasks = [];
  db.queries = [];
  db.error = null;
  state.hidden = {};
  fetched = [];
  ok = true;
  order = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetched.push(url);
      return { ok, status: ok ? 200 : 502, json: async () => order };
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('getTodayQueue', () => {
  it('lists the ranking after the focus, without what the focus leaves out, as the person reads it', async () => {
    db.actions = [
      row(1),
      row(2, { kind: 'content_opportunity', category: 'growth' }),
      row(3, { assignee_id: '33333333-3333-4333-8333-333333333333' }),
      row(4, { status: 'on_hold' }),
      row(5),
      row(6),
    ];
    db.tasks = [
      { action_id: id(2), status: 'completed' },
      { action_id: id(2), status: 'todo' },
    ];
    state.hidden = { [`skip:${id(6)}`]: '2026-12-20T00:00:00Z' };
    order = {
      today: [
        { id: id(1), suggested: false },
        { id: id(2), suggested: true },
      ],
      next: [{ id: id(3) }, { id: id(4) }, { id: id(7) }, { id: id(5) }, { id: id(6) }],
      more: 3,
    };
    const read = await getTodayQueue(BRAND, [id(1)]);
    expect(fetched).toEqual([`https://api.test/api/action-center/today?brandId=${BRAND}`]);
    expect(read.upNext.map((item) => item.id)).toEqual([id(2), id(5)]);
    expect(read.upNext[0].action).toMatchObject({
      kind: 'content_opportunity',
      taskTotal: 2,
      taskCompleted: 1,
      priorityScore: 88,
    });
    expect(read.suggestedId).toBe(id(2));
    expect(read.more).toBe(3);
    // Read as the person, on the brand, not deleted.
    const actions = db.queries.find((query) => query.table === 'actions');
    expect(actions?.calls).toEqual(
      expect.arrayContaining([
        ['eq', ['brand_id', BRAND]],
        ['is', ['deleted_at', null]],
      ]),
    );
  });

  it('reads nothing for a brand id that is not one, or a ranking that is empty', async () => {
    expect(await getTodayQueue('not-a-brand', [])).toEqual({
      upNext: [],
      suggestedId: null,
      more: 0,
    });
    expect(fetched).toEqual([]);
    order = { today: [], next: [], more: 0 };
    expect(await getTodayQueue(BRAND, [])).toEqual({ upNext: [], suggestedId: null, more: 0 });
    expect(db.queries).toEqual([]);
  });

  it('throws on a failed read, so Today shows its focus on its own', async () => {
    ok = false;
    await expect(getTodayQueue(BRAND, [])).rejects.toThrow('Server error: 502');
    ok = true;
    order = { today: [{ id: id(1) }], next: [] };
    db.error = { message: 'denied' };
    await expect(getTodayQueue(BRAND, [])).rejects.toThrow('denied');
  });
});
