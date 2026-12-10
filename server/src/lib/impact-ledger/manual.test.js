import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from './__fixtures__/fake-db.js';

// Action Center's scope readers and the access check read through the admin
// client: the test's in-memory database.
vi.mock('../../config/supabase.js', () => ({
  default: { from: (table) => globalThis.impactLedgerDb.from(table) },
}));
const assertBrandAccess = vi.hoisted(() => vi.fn());
vi.mock('../access.js', () => ({ assertBrandAccess }));

const { MAX_BACKDATE_DAYS, shipActionManually, shippedAtOf } = await import('./manual.js');

/**
 * A change a person made on their own site, marked live from Action Center
 * (Proof Engine PR 2): one ship event per action and its Pending
 * measurement on the action's targets.
 */

const ORG = '11111111-1111-1111-1111-111111111111';
const NOW = new Date('2026-12-10T15:30:00.000Z');
const ACTION = 'a1';

const prompt = (id, brand = 'b1') => ({
  id,
  text: `prompt ${id}`,
  prompt_sets: { brand_id: brand },
});

function world(overrides = {}) {
  return {
    actions: [
      {
        id: ACTION,
        brand_id: 'b1',
        title: 'Answer pricing questions on /pricing',
        kind: 'manual',
        deleted_at: null,
        payload: { promptIds: ['p1', 'p2', 'p3', 'other-brand'] },
      },
    ],
    prompts: [prompt('p1'), prompt('p2'), prompt('p3'), prompt('other-brand', 'b2')],
    ship_events: [],
    impact_measurements: [],
    action_events: [],
    ...overrides,
  };
}

let db;
const use = (seed) => {
  db = fakeDb(seed);
  globalThis.impactLedgerDb = db;
  return db;
};
const mark = (input = {}) =>
  shipActionManually({
    actionId: ACTION,
    userId: 'u1',
    day: '2026-12-08',
    changeType: 'content',
    now: NOW,
    db,
    ...input,
  });

beforeEach(() => {
  assertBrandAccess.mockReset();
  assertBrandAccess.mockResolvedValue({
    brand: { id: 'b1', organization_id: ORG, is_demo: false },
    orgId: ORG,
    role: 'member',
  });
});

describe('shippedAtOf', () => {
  it('keeps today as now, an earlier day as its midday UTC', () => {
    expect(shippedAtOf('2026-12-10', NOW)).toBe(NOW.toISOString());
    expect(shippedAtOf('2026-12-08', NOW)).toBe('2026-12-08T12:00:00.000Z');
    expect(shippedAtOf('2026-11-10', NOW)).toBe('2026-11-10T12:00:00.000Z');
  });

  it('takes a day picked a time zone ahead or behind UTC', () => {
    // Already the 11th east of UTC: today, as now.
    expect(shippedAtOf('2026-12-11', NOW)).toBe(NOW.toISOString());
    // Still a day behind west of UTC: its 30 days back reach the 9th.
    expect(shippedAtOf('2026-11-09', NOW)).toBe('2026-11-09T12:00:00.000Z');
  });

  it(`refuses a day in the future, more than ${MAX_BACKDATE_DAYS} days back, or not a day`, () => {
    expect(shippedAtOf('2026-12-12', NOW)).toBeNull();
    expect(shippedAtOf('2026-11-08', NOW)).toBeNull();
    expect(shippedAtOf('2026-02-30', NOW)).toBeNull();
    expect(shippedAtOf('8 Dec', NOW)).toBeNull();
    expect(shippedAtOf(null, NOW)).toBeNull();
  });
});

describe('shipActionManually', () => {
  it('writes a manual ship event and its Pending measurement on the action’s own prompts', async () => {
    use(world());
    const result = await mark({ url: ' https://acme.example/pricing ' });
    expect(result).toMatchObject({
      created: true,
      shippedAt: '2026-12-08T12:00:00.000Z',
      targetPrompts: 3,
    });
    expect(db.tables.ship_events).toHaveLength(1);
    expect(db.tables.ship_events[0]).toMatchObject({
      organization_id: ORG,
      brand_id: 'b1',
      kind: 'manual',
      source: 'action_center',
      change_type: 'content',
      execution_mode: 'manual',
      action_id: ACTION,
      shipped_by: 'u1',
      title: 'Answer pricing questions on /pricing',
      url: 'https://acme.example/pricing',
    });
    const [m] = db.tables.impact_measurements;
    expect(m.ship_event_id).toBe(result.id);
    // Day 7's check: the morning after day 7 ends.
    expect(m.next_check_at).toBe('2026-12-16T00:00:00.000Z');
    expect(m.targets.filter((t) => t.type === 'prompt').map((t) => t.id)).toEqual([
      'p1',
      'p2',
      'p3',
    ]);
    expect(m.targets).toContainEqual(expect.objectContaining({ type: 'url' }));
    expect(db.tables.action_events).toEqual([
      expect.objectContaining({
        action_id: ACTION,
        event: 'went_live',
        actor_id: 'u1',
        data: { shipped_at: '2026-12-08T12:00:00.000Z', change_type: 'content' },
      }),
    ]);
    expect(assertBrandAccess).toHaveBeenCalledWith('b1', 'u1');
  });

  it('keeps the ship event an action has already, and writes nothing', async () => {
    use(
      world({
        ship_events: [
          {
            id: 's0',
            action_id: ACTION,
            brand_id: 'b1',
            kind: 'cms_publish',
            shipped_at: '2026-12-01T09:00:00.000Z',
            created_at: '2026-12-01T09:00:00.000Z',
          },
        ],
        impact_measurements: [
          { id: 'm0', ship_event_id: 's0', targets: [{ type: 'prompt', id: 'p1' }] },
        ],
      }),
    );
    expect(await mark()).toEqual({
      id: 's0',
      created: false,
      shippedAt: '2026-12-01T09:00:00.000Z',
      targetPrompts: 1,
    });
    expect(db.tables.ship_events).toHaveLength(1);
    expect(db.tables.action_events).toEqual([]);
  });

  it('takes back a second click that raced the first: the earliest stays', async () => {
    use(world());
    const from = db.from.bind(db);
    // Another click's ship event lands between this one's read and its insert.
    db.from = (table) => {
      const chain = from(table);
      if (table !== 'ship_events') return chain;
      chain.insert = (payload) => {
        db.from = from;
        db.tables.ship_events.push({
          id: 's-first',
          ...payload,
          created_at: '2026-01-01T00:00:00Z',
        });
        return from(table).insert(payload);
      };
      return chain;
    };
    const result = await mark();
    expect(result).toMatchObject({ id: 's-first', created: false });
    expect(db.tables.ship_events.map((s) => s.id)).toEqual(['s-first']);
    expect(db.tables.action_events).toEqual([]);
  });

  it('refuses a bad day, kind of change or page, before reading anything', async () => {
    use(world());
    await expect(mark({ day: '2026-12-12' })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_day',
    });
    await expect(mark({ changeType: 'magic' })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_change_type',
    });
    await expect(mark({ url: 'acme.example/pricing' })).rejects.toMatchObject({
      status: 400,
      code: 'invalid_url',
    });
    expect(db.calls).toEqual([]);
  });

  it('answers a missing, deleted or unreachable action as not found, and a demo brand as refused', async () => {
    use(world({ actions: [] }));
    await expect(mark()).rejects.toMatchObject({ status: 404 });
    use(world({ actions: [{ ...world().actions[0], deleted_at: '2026-12-09T00:00:00Z' }] }));
    await expect(mark()).rejects.toMatchObject({ status: 404 });

    use(world());
    assertBrandAccess.mockRejectedValueOnce(
      Object.assign(new Error('Brand not found'), { status: 404 }),
    );
    await expect(mark()).rejects.toMatchObject({ status: 404 });
    assertBrandAccess.mockResolvedValueOnce({
      brand: { id: 'b1', organization_id: ORG, is_demo: true },
    });
    await expect(mark()).rejects.toMatchObject({ status: 409, code: 'demo' });
    expect(db.tables.ship_events).toEqual([]);
  });

  it('writes for the brand’s own organization, never one from the request', async () => {
    use(world());
    await mark({ organization_id: 'someone-else' });
    expect(db.tables.ship_events[0].organization_id).toBe(ORG);
  });
});
