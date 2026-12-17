import { describe, expect, it, vi } from 'vitest';

/**
 * Runs per day (00638): every hour, the prompts on more than one run whose
 * run hour it is are queued, one job per brand.
 */

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('../config/plans.js', async (importOriginal) => {
  const actual = await importOriginal();
  // As on the cloud, where extra runs are started.
  return {
    ...actual,
    getPlan: (id) => actual.PLANS[id] ?? actual.PLANS.starter,
    isSubscriptionActive: (status) => status === 'active' || status === 'trialing',
  };
});

const { runExtraRuns, orgMaxRuns } = await import('./extra-runs.js');

const org = (over = {}) => ({
  id: 'o1',
  plan: 'growth',
  subscription_status: 'active',
  max_daily_runs: 4,
  ...over,
});
const utcBrand = { id: 'b1', organization_id: 'o1', tracking_time_zone: null };
const istanbul = { id: 'b2', organization_id: 'o1', tracking_time_zone: 'Europe/Istanbul' };

async function pass(now, prompts, orgs = [org()]) {
  const queue = vi.fn(async () => {});
  const stats = await runExtraRuns({
    now: new Date(now),
    queue,
    listPrompts: async () => prompts,
    loadOrgs: async () => new Map(orgs.map((o) => [o.id, o])),
  });
  return { queue, stats };
}

describe('extra runs a day', () => {
  it('queues each brand’s prompts whose run hour this is', async () => {
    // 14:00 UTC: a 2-run prompt without a zone (02:00, 14:00), a 4-run one
    // (02, 08, 14, 20); a 3-run one (02, 10, 18) waits.
    const { queue, stats } = await pass('2026-12-16T14:05:00Z', [
      { id: 'p2', daily_runs: 2, brand: utcBrand },
      { id: 'p4', daily_runs: 4, brand: utcBrand },
      { id: 'p3', daily_runs: 3, brand: utcBrand },
    ]);
    expect(queue).toHaveBeenCalledOnce();
    expect(queue).toHaveBeenCalledWith('b1', ['p2', 'p4']);
    expect(stats).toEqual({ prompts: 2, brands: 1, started: 1, failed: 0 });
  });

  it('follows the brand’s time zone: 15:00 in Istanbul is 12:00 UTC', async () => {
    const { queue } = await pass('2026-12-16T12:00:00Z', [
      { id: 'p2', daily_runs: 2, brand: istanbul },
    ]);
    expect(queue).toHaveBeenCalledWith('b2', ['p2']);
  });

  it('never runs a prompt more often than its workspace may', async () => {
    // Allowed 2: a 4-run prompt runs at 02:00 and 14:00 only, not at 08:00.
    const { queue } = await pass(
      '2026-12-16T08:00:00Z',
      [{ id: 'p4', daily_runs: 4, brand: utcBrand }],
      [org({ max_daily_runs: 2 })],
    );
    expect(queue).not.toHaveBeenCalled();
  });

  it('queues nothing for a workspace off the plan, or without a subscription', async () => {
    const prompts = [{ id: 'p2', daily_runs: 2, brand: utcBrand }];
    for (const o of [org({ plan: 'starter' }), org({ subscription_status: 'canceled' })]) {
      const { queue } = await pass('2026-12-16T14:00:00Z', prompts, [o]);
      expect(queue).not.toHaveBeenCalled();
    }
  });

  it('goes on to the next brand when one can’t be queued', async () => {
    const queue = vi.fn(async (brandId) => {
      if (brandId === 'b1') throw new Error('down');
    });
    const stats = await runExtraRuns({
      now: new Date('2026-12-16T14:00:00Z'),
      queue,
      listPrompts: async () => [
        { id: 'p1', daily_runs: 2, brand: utcBrand },
        { id: 'p2', daily_runs: 4, brand: { ...utcBrand, id: 'b3' } },
      ],
      loadOrgs: async () => new Map([['o1', org()]]),
    });
    expect(stats).toMatchObject({ started: 1, failed: 1 });
  });

  it('reads the allowance as the plan and subscription allow', () => {
    expect(orgMaxRuns(org())).toBe(4);
    expect(orgMaxRuns(org({ plan: 'enterprise', max_daily_runs: 3 }))).toBe(3);
    expect(orgMaxRuns(org({ plan: 'starter' }))).toBe(1);
    expect(orgMaxRuns(undefined)).toBe(1);
  });
});
