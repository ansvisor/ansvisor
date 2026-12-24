// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS } from '@/config/plans';

/**
 * Today's "Open a new area" in a brand's first days (topic suggestions
 * mockup, 2026-12-11), on the server: the brand's open topic ideas, the
 * catalog's first, for an admin or a manager, on a plan with topic
 * suggestions, never the demo brand, until the workspace's 14th day or the
 * person's Not now.
 */

const db = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
}));

/** A query over one table's rows: the filters this file uses, then its rows or the first. */
function query(table: string) {
  let rows = [...(db.tables[table] ?? [])];
  let limit = Infinity;
  const q = {
    select: () => q,
    eq: (name: string, value: unknown) => {
      rows = rows.filter((row) => row[name] === value);
      return q;
    },
    order: (name: string, { ascending }: { ascending: boolean }) => {
      rows.sort((a, b) => String(a[name]).localeCompare(String(b[name])) * (ascending ? 1 : -1));
      return q;
    },
    limit: (n: number) => {
      limit = n;
      return q;
    },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: rows.slice(0, limit), error: null }).then(resolve, reject),
  };
  return q;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: db.user } }) },
    from: (table: string) => query(table),
  }),
}));
const fns = vi.hoisted(() => ({
  plan: null as unknown,
  hidden: {} as Record<string, string | null>,
}));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: async () => fns.plan }));
vi.mock('@/lib/actions/user-brand-state', () => ({
  readUserBrandState: async () => ({ navSeen: {}, focus: [], hidden: fns.hidden }),
}));

const { getTodayNewAreas } = await import('./today-new-areas');

const NOW = new Date('2026-12-11T09:00:00Z');
const idea = (name: string, source: string, status = 'new') => ({
  brand_id: 'b1',
  name,
  source,
  status,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  db.user = { id: 'u1' };
  db.tables = {
    profiles: [{ id: 'u1', role: 'manager' }],
    brands: [
      { id: 'b1', organization_id: 'o1', is_demo: false, created_at: '2026-12-08T10:00:00Z' },
    ],
    topic_suggestions: [
      idea('Organic cotton', 'llm'),
      idea('Raincoats', 'fanout'),
      idea('School uniforms', 'catalog'),
      idea('Kids swimwear', 'catalog'),
      idea('Pyjamas', 'llm', 'dismissed'),
    ],
  };
  fns.plan = PLANS.starter;
  fns.hidden = {};
});

afterEach(() => vi.useRealTimers());

describe('getTodayNewAreas', () => {
  it("names the brand's open ideas, the catalog's first", async () => {
    expect(await getTodayNewAreas('b1')).toEqual({
      total: 4,
      catalog: 2,
      names: ['School uniforms', 'Kids swimwear'],
    });
  });

  it('puts an idea from AI searches before the model research', async () => {
    db.tables.topic_suggestions = [idea('Organic cotton', 'llm'), idea('Raincoats', 'fanout')];
    expect(await getTodayNewAreas('b1')).toEqual({
      total: 2,
      catalog: 0,
      names: ['Raincoats', 'Organic cotton'],
    });
  });

  it('is nothing without open ideas', async () => {
    db.tables.topic_suggestions = [idea('Pyjamas', 'llm', 'added')];
    expect(await getTodayNewAreas('b1')).toBeNull();
  });

  it('stops on the 14th day, when "New area to track" takes over', async () => {
    db.tables.brands[0].created_at = '2026-11-27T09:00:00Z';
    expect(await getTodayNewAreas('b1')).toBeNull();
  });

  it('is not shown after Not now, until it runs out', async () => {
    fns.hidden = { 'new-areas': '2027-01-10T09:00:00Z' };
    expect(await getTodayNewAreas('b1')).toBeNull();
    fns.hidden = { 'new-areas': '2026-12-10T09:00:00Z' };
    expect(await getTodayNewAreas('b1')).not.toBeNull();
  });

  it('is for an admin or a manager, on a plan with topic suggestions, not the demo brand', async () => {
    db.tables.profiles[0].role = 'analyst';
    expect(await getTodayNewAreas('b1')).toBeNull();
    db.tables.profiles[0].role = 'admin';
    expect(await getTodayNewAreas('b1')).not.toBeNull();
    fns.plan = { ...PLANS.starter, limits: { ...PLANS.starter.limits, features: [] } };
    expect(await getTodayNewAreas('b1')).toBeNull();
    fns.plan = PLANS.starter;
    db.tables.brands[0].is_demo = true;
    expect(await getTodayNewAreas('b1')).toBeNull();
  });

  it('throws when no one is signed in', async () => {
    db.user = null;
    await expect(getTodayNewAreas('b1')).rejects.toThrow('Not authenticated');
  });
});
