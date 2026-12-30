import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The prompts a workspace can track now in a day, on a plan without a limit
 * on its on-demand runs (00811): twice the plan's prompt locations, the
 * scheduled runs counted for as much as the plan at most.
 */

const db = vi.hoisted(() => ({
  org: null,
  asked: { data: [{ scheduled: 0, on_demand: 0 }], error: null },
  rpc: vi.fn(),
}));
const chain = new Proxy(
  {},
  {
    get: (_t, op) => {
      if (op === 'then') return (resolve) => resolve({ data: [], count: 0, error: null });
      if (op === 'single') return async () => ({ data: db.org, error: null });
      return () => chain;
    },
  },
);
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => chain,
    rpc: async (name, args) => {
      db.rpc(name, args);
      return db.asked;
    },
  },
}));

const { roomLeft, splitByRoom } = await import('./on-demand-ceiling.js');
const { enforceOnDemandTrackingQuota, TrackingQuotaError } = await import('./tracking-quota.js');

const enterprise = (maxPrompts) => ({
  plan: 'enterprise',
  subscription_status: 'active',
  plan_overrides: { maxPrompts },
});
const asked = (scheduled, onDemand) => {
  db.asked = { data: [{ scheduled, on_demand: onDemand }], error: null };
};

beforeEach(() => {
  vi.stubEnv('IS_CLOUD', 'true');
  db.rpc.mockReset();
  db.org = enterprise(2500);
  asked(0, 0);
});
afterEach(() => vi.unstubAllEnvs());

describe('roomLeft', () => {
  it('is twice the plan, less what the day’s runs asked', () => {
    expect(roomLeft(2500)).toBe(5000);
    // The daily run asked the full plan: one more plan's worth is left.
    expect(roomLeft(2500, { scheduled: 2500 })).toBe(2500);
    expect(roomLeft(2500, { scheduled: 2500, onDemand: 2400 })).toBe(100);
    expect(roomLeft(2500, { scheduled: 2500, onDemand: 9000 })).toBe(0);
  });

  it('counts a day of weekly prompts for no more than the plan', () => {
    expect(roomLeft(2500, { scheduled: 12500 })).toBe(2500);
  });
});

describe('splitByRoom', () => {
  const p = (id, regions) => ({ id, regions });

  it('keeps the order: the rest wait from the first that doesn’t fit', () => {
    const list = [p('a', ['TR']), p('b', ['TR', 'US']), p('c', null), p('d', [])];
    const ids = ({ now, later }) => [now.map((x) => x.id), later.map((x) => x.id)];
    expect(ids(splitByRoom(list, null))).toEqual([['a', 'b', 'c', 'd'], []]);
    expect(ids(splitByRoom(list, 5))).toEqual([['a', 'b', 'c', 'd'], []]);
    expect(ids(splitByRoom(list, 2))).toEqual([['a'], ['b', 'c', 'd']]);
    expect(ids(splitByRoom(list, 0))).toEqual([[], ['a', 'b', 'c', 'd']]);
  });
});

describe('enforceOnDemandTrackingQuota on Enterprise', () => {
  const run = () => enforceOnDemandTrackingQuota('b1', 'org-1');

  it('answers the room left, by the customer’s own limit', async () => {
    asked(2500, 1000);
    await expect(run()).resolves.toMatchObject({ room: 1500 });
    expect(db.rpc).toHaveBeenCalledWith('org_prompts_asked_today', { p_organization_id: 'org-1' });
  });

  it('refuses once the day is used up, with a code the page words', async () => {
    asked(2500, 2500);
    const refused = run();
    await expect(refused).rejects.toBeInstanceOf(TrackingQuotaError);
    await expect(refused).rejects.toMatchObject({
      statusCode: 429,
      body: { code: 'daily_ceiling' },
    });
  });

  it('goes on when today can’t be read', async () => {
    db.asked = { data: null, error: { message: 'down' } };
    await expect(run()).resolves.toMatchObject({ room: null });
  });

  it('has no such limit without a prompt limit, on Growth or self-hosted', async () => {
    db.org = enterprise(-1);
    await expect(run()).resolves.toMatchObject({ room: null });
    db.org = { plan: 'growth', subscription_status: 'active' };
    await expect(run()).resolves.toMatchObject({ room: null });
    vi.stubEnv('IS_CLOUD', 'false');
    await expect(run()).resolves.toMatchObject({ room: null });
    expect(db.rpc).not.toHaveBeenCalled();
  });
});
